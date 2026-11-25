import { describe, expect, it } from 'vitest';
import {
  createVault,
  decryptBackupEnvelope,
  decryptJson,
  encryptBackupEnvelope,
  encryptJson,
  rewrapVaultPassword,
  unlockVault,
} from '../sync/crypto';

describe('WebCrypto vault & backup encryption', () => {
  it('creates a vault, unlocks with right password, rejects wrong password, and re-wraps DEK on password change', async () => {
    // Use lower iterations only in unit test for speed; default PBKDF2_ITERATIONS is 310,000
    const { vault, unlocked } = await createVault('initial-pass', 10_000);
    const cipher = await encryptJson(unlocked.dek, { employee: 'Alex Rivera', totalCents: 251443 });

    await expect(unlockVault(vault, 'wrong-pass')).rejects.toThrow();

    const reopened = await unlockVault(vault, 'initial-pass');
    const decrypted = await decryptJson<{ employee: string; totalCents: number }>(
      reopened.dek,
      cipher,
    );
    expect(decrypted).toEqual({ employee: 'Alex Rivera', totalCents: 251443 });

    // Re-wrap DEK with a new password and verify the SAME ciphertext still decrypts
    const { vault: updatedVault } = await rewrapVaultPassword(vault, 'initial-pass', 'new-pass');
    await expect(unlockVault(updatedVault, 'initial-pass')).rejects.toThrow();

    const afterChange = await unlockVault(updatedVault, 'new-pass');
    const stillDecrypted = await decryptJson<{ employee: string; totalCents: number }>(
      afterChange.dek,
      cipher,
    );
    expect(stillDecrypted).toEqual({ employee: 'Alex Rivera', totalCents: 251443 });
  });

  it('encrypts and decrypts backup envelopes', async () => {
    const env = await encryptBackupEnvelope('backup-pw', { total: 3007993 }, 10_000);
    expect(env.format).toBe('elev8-sls-payroll-backup');
    const plain = await decryptBackupEnvelope<{ total: number }>('backup-pw', env);
    expect(plain).toEqual({ total: 3007993 });
    await expect(decryptBackupEnvelope('bad-pw', env)).rejects.toThrow();
  });
});
