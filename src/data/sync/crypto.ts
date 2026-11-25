import type { VaultMeta } from '../db';

export const PBKDF2_ITERATIONS = 310_000;
const VERIFIER_PLAINTEXT = 'elev8-sls-payroll-vault-v1';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function deriveKek(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Encryption requires a secure HTTPS connection (or localhost). Open the https:// link to continue.',
    );
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface UnlockedVault {
  dek: CryptoKey;
  rawDekBytes: Uint8Array<ArrayBuffer>;
}

/**
 * Creates a new vault: generates a random 256-bit DEK and wraps it with a KEK
 * derived from `password` via PBKDF2 (>= 310k iterations, SHA-256).
 */
export async function createVault(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ vault: VaultMeta; unlocked: UnlockedVault }> {
  const salt = randomBytes(16);
  const rawDekBytes = randomBytes(32);
  const kek = await deriveKek(password, salt, iterations);

  const wrapIv = randomBytes(12);
  const wrappedDekBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: wrapIv },
    kek,
    rawDekBytes,
  );

  const dek = await crypto.subtle.importKey(
    'raw',
    rawDekBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const verifierIv = randomBytes(12);
  const verifierBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: verifierIv },
    dek,
    new TextEncoder().encode(VERIFIER_PLAINTEXT),
  );

  const now = Date.now();
  const vault: VaultMeta = {
    key: 'vault',
    saltBase64: toBase64(salt),
    wrappedDekIvBase64: toBase64(wrapIv),
    wrappedDekCiphertextBase64: toBase64(new Uint8Array(wrappedDekBuf)),
    verifierIvBase64: toBase64(verifierIv),
    verifierCiphertextBase64: toBase64(new Uint8Array(verifierBuf)),
    iterations,
    createdAt: now,
    updatedAt: now,
  };

  return { vault, unlocked: { dek, rawDekBytes } };
}

/**
 * Unlocks an existing vault using `password`. Throws if password is incorrect.
 */
export async function unlockVault(vault: VaultMeta, password: string): Promise<UnlockedVault> {
  const salt = fromBase64(vault.saltBase64);
  const kek = await deriveKek(password, salt, vault.iterations);

  const wrapIv = fromBase64(vault.wrappedDekIvBase64);
  const wrappedDek = fromBase64(vault.wrappedDekCiphertextBase64);

  let rawDekBuf: ArrayBuffer;
  try {
    rawDekBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: wrapIv }, kek, wrappedDek);
  } catch {
    throw new Error('Incorrect password');
  }

  const rawDekBytes = new Uint8Array(rawDekBuf);
  const dek = await crypto.subtle.importKey(
    'raw',
    rawDekBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const verifierIv = fromBase64(vault.verifierIvBase64);
  const verifierCipher = fromBase64(vault.verifierCiphertextBase64);
  const verifierPlainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: verifierIv },
    dek,
    verifierCipher,
  );
  const decoded = new TextDecoder().decode(verifierPlainBuf);
  if (decoded !== VERIFIER_PLAINTEXT) {
    throw new Error('Vault integrity verification failed');
  }

  return { dek, rawDekBytes };
}

/**
 * Re-wraps the existing DEK under a new password without re-encrypting stored records.
 */
export async function rewrapVaultPassword(
  vault: VaultMeta,
  currentPassword: string,
  newPassword: string,
): Promise<{ vault: VaultMeta; unlocked: UnlockedVault }> {
  const unlocked = await unlockVault(vault, currentPassword);
  const newSalt = randomBytes(16);
  const newKek = await deriveKek(newPassword, newSalt, PBKDF2_ITERATIONS);

  const newWrapIv = randomBytes(12);
  const wrappedDekBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: newWrapIv },
    newKek,
    unlocked.rawDekBytes,
  );

  const updatedVault: VaultMeta = {
    ...vault,
    saltBase64: toBase64(newSalt),
    wrappedDekIvBase64: toBase64(newWrapIv),
    wrappedDekCiphertextBase64: toBase64(new Uint8Array(wrappedDekBuf)),
    iterations: PBKDF2_ITERATIONS,
    updatedAt: Date.now(),
  };

  return { vault: updatedVault, unlocked };
}

export interface EncryptedBlob {
  iv: string;
  ciphertext: string;
}

export async function encryptJson(dek: CryptoKey, value: unknown): Promise<EncryptedBlob> {
  const iv = randomBytes(12);
  const plainBytes = new TextEncoder().encode(JSON.stringify(value));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, plainBytes);
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptJson<T>(dek: CryptoKey, blob: EncryptedBlob): Promise<T> {
  const iv = fromBase64(blob.iv);
  const cipher = fromBase64(blob.ciphertext);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, dek, cipher);
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}

export interface EncryptedBackupEnvelope {
  format: 'elev8-sls-payroll-backup';
  version: 1;
  createdAt: number;
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string;
  };
  iv: string;
  ciphertext: string;
}

export async function encryptBackupEnvelope(
  password: string,
  payload: unknown,
  iterations = PBKDF2_ITERATIONS,
): Promise<EncryptedBackupEnvelope> {
  const salt = randomBytes(16);
  const key = await deriveKek(password, salt, iterations);
  const blob = await encryptJson(key, payload);
  return {
    format: 'elev8-sls-payroll-backup',
    version: 1,
    createdAt: Date.now(),
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: toBase64(salt),
    },
    iv: blob.iv,
    ciphertext: blob.ciphertext,
  };
}

export async function decryptBackupEnvelope<T>(
  password: string,
  envelope: EncryptedBackupEnvelope,
): Promise<T> {
  if (envelope.format !== 'elev8-sls-payroll-backup' || envelope.version !== 1) {
    throw new Error('Unrecognized backup file format');
  }
  const salt = fromBase64(envelope.kdf.salt);
  const key = await deriveKek(password, salt, envelope.kdf.iterations);
  try {
    return await decryptJson<T>(key, { iv: envelope.iv, ciphertext: envelope.ciphertext });
  } catch {
    throw new Error('Could not decrypt backup — verify your password');
  }
}
