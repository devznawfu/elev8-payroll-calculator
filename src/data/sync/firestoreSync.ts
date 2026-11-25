import type { SyncRecord } from '../../domain/types';
import { db, type FirebaseConfigData, type SyncTableName, type VaultMeta } from '../db';
import {
  enqueueAllLocalRecordsForSync,
  getSyncMeta,
  getVaultMeta,
  mergeDatasetByUpdatedAt,
  saveSyncMeta,
  saveVaultMeta,
  type PayrollDataset,
} from '../repo/payrollRepo';
import { decryptJson, encryptJson, unlockVault } from './crypto';

export type SyncStatusKind = 'disabled' | 'offline' | 'syncing' | 'synced' | 'error';

export interface SyncStatusState {
  kind: SyncStatusKind;
  lastSyncedAt?: number;
  errorMessage?: string;
}

interface RemoteEncryptedDoc {
  type: SyncTableName;
  updatedAt: number;
  deleted: boolean;
  iv: string;
  ciphertext: string;
}

const SYNC_TABLES: SyncTableName[] = [
  'employees',
  'clients',
  'holidays',
  'periods',
  'entries',
  'reimbursements',
  'customColumns',
  'customValues',
  'overrides',
  'settings',
];

let activeSyncPromise: Promise<SyncStatusState> | null = null;

async function getFirebaseModules(config: FirebaseConfigData) {
  const [{ initializeApp, getApps, deleteApp }, authMod, firestoreMod] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);

  let existing = getApps().find((a) => a.name === 'elev8-sync');
  if (
    existing &&
    (existing.options.apiKey !== config.apiKey ||
      existing.options.projectId !== config.projectId ||
      existing.options.appId !== config.appId)
  ) {
    await deleteApp(existing);
    existing = undefined;
  }
  const app = existing ?? initializeApp(config, 'elev8-sync');
  const auth = authMod.getAuth(app);
  const firestore = firestoreMod.getFirestore(app);
  return { app, auth, firestore, authMod, firestoreMod };
}

export function getEnvFirebaseConfig(): FirebaseConfigData | undefined {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID as string | undefined;
  if (!apiKey || !authDomain || !projectId || !appId) return undefined;
  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  };
}

export async function signInWithGoogleSync(
  config: FirebaseConfigData,
): Promise<{ uid: string; email: string | null } | { redirected: true }> {
  const { auth, authMod } = await getFirebaseModules(config);
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await authMod.signInWithPopup(auth, provider);
    const meta = await getSyncMeta();
    await saveSyncMeta({
      ...meta,
      enabled: true,
      email: cred.user.email ?? undefined,
      firebaseConfig: config,
    });
    return { uid: cred.user.uid, email: cred.user.email };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code ?? '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was cancelled.');
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      // Save config first so we can complete sign-in smoothly after redirect (iOS Safari PWA)
      const meta = await getSyncMeta();
      await saveSyncMeta({ ...meta, firebaseConfig: config });
      await authMod.signInWithRedirect(auth, provider);
      return { redirected: true };
    }
    throw err;
  }
}

export async function completePendingGoogleRedirect(): Promise<boolean> {
  const meta = await getSyncMeta();
  const config = meta.firebaseConfig ?? getEnvFirebaseConfig();
  if (!config) return false;
  try {
    const { auth, authMod } = await getFirebaseModules(config);
    const result = await authMod.getRedirectResult(auth);
    if (result?.user) {
      await saveSyncMeta({
        ...meta,
        enabled: true,
        email: result.user.email ?? undefined,
        firebaseConfig: config,
      });
      return true;
    }
  } catch {
    // ignore redirect check errors when offline or no redirect pending
  }
  return false;
}

export async function signInFirebaseSync(
  config: FirebaseConfigData,
  email: string,
  password: string,
  createAccount = false,
): Promise<string> {
  const { auth, authMod } = await getFirebaseModules(config);
  const cred = createAccount
    ? await authMod.createUserWithEmailAndPassword(auth, email, password)
    : await authMod.signInWithEmailAndPassword(auth, email, password);

  const meta = await getSyncMeta();
  await saveSyncMeta({
    ...meta,
    enabled: true,
    email,
    firebaseConfig: config,
  });

  return cred.user.uid;
}

export async function signOutFirebaseSync(): Promise<void> {
  const meta = await getSyncMeta();
  const config = meta.firebaseConfig ?? getEnvFirebaseConfig();
  if (config) {
    try {
      const { auth, authMod } = await getFirebaseModules(config);
      await authMod.signOut(auth);
    } catch {
      // ignore if offline
    }
  }
  await saveSyncMeta({
    ...meta,
    enabled: false,
    email: undefined,
    lastSyncedAt: undefined,
  });
}

async function readLocalRecord(table: SyncTableName, id: string): Promise<SyncRecord | undefined> {
  switch (table) {
    case 'employees':
      return db.employees.get(id);
    case 'clients':
      return db.clients.get(id);
    case 'holidays':
      return db.holidays.get(id);
    case 'periods':
      return db.periods.get(id as import('../../domain/types').PeriodId);
    case 'entries':
      return db.entries.get(id);
    case 'reimbursements':
      return db.reimbursements.get(id);
    case 'customColumns':
      return db.customColumns.get(id);
    case 'customValues':
      return db.customValues.get(id);
    case 'overrides':
      return db.overrides.get(id);
    case 'settings':
      return db.settings.get('app-settings');
  }
}

export interface EncryptedSyncOptions {
  sessionPassword?: string | null;
  onVaultAdopted?: (vault: VaultMeta, adoptedDek: CryptoKey) => void;
}

/**
 * Pushes all queued encrypted records to Firestore and pulls newer remote records.
 * Every record is AES-GCM encrypted with the local DEK before leaving the device.
 * On first sync, backfills all historical local months and safely adopts an existing
 * cloud vault DEK on secondary devices (e.g. iPhone joining laptop).
 */
export async function runEncryptedSync(
  dek: CryptoKey,
  options?: EncryptedSyncOptions,
): Promise<SyncStatusState> {
  // Coalesce concurrent sync invocations cleanly (#71)
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = executeEncryptedSync(dek, options).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

async function executeEncryptedSync(
  dek: CryptoKey,
  options?: EncryptedSyncOptions,
): Promise<SyncStatusState> {
  const syncMeta = await getSyncMeta();
  const config = syncMeta.firebaseConfig ?? getEnvFirebaseConfig();
  if (!syncMeta.enabled || !config) {
    return { kind: 'disabled' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { kind: 'offline', lastSyncedAt: syncMeta.lastSyncedAt };
  }

  try {
    const { auth, firestore, firestoreMod } = await getFirebaseModules(config);
    // Wait for Firebase Auth persistence hydration on cold reload (#2)
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    const uid = auth.currentUser?.uid;
    if (!uid) {
      return { kind: 'error', errorMessage: 'Sign in to Firebase Sync in Settings → Cloud Sync' };
    }

    // 1. Sync vault metadata (salt + wrapped DEK) safely across multiple devices.
    // Never overwrite an older existing cloud vault with a newly onboarded device's random DEK.
    let activeDek = dek;
    let adoptedRemoteVault = false;
    const localVault = await getVaultMeta();
    const vaultDocRef = firestoreMod.doc(firestore, 'users', uid, 'vault', 'main');
    const remoteVaultSnap = await firestoreMod.getDoc(vaultDocRef);

    if (remoteVaultSnap.exists()) {
      const remoteVault = { ...(remoteVaultSnap.data() as VaultMeta), key: 'vault' as const };
      const sameVaultLineage = localVault && remoteVault.createdAt === localVault.createdAt;

      if (sameVaultLineage) {
        if (remoteVault.updatedAt > localVault.updatedAt) {
          await saveVaultMeta(remoteVault);
        } else if (localVault.updatedAt > remoteVault.updatedAt) {
          await firestoreMod.setDoc(vaultDocRef, localVault);
        }
      } else {
        // Another device established the cloud vault first — adopt its DEK using the vault password
        const pw = options?.sessionPassword;
        if (!pw) {
          return {
            kind: 'error',
            lastSyncedAt: syncMeta.lastSyncedAt,
            errorMessage: 'Unlock with your original vault password to link this device.',
          };
        }
        try {
          const adopted = await unlockVault(remoteVault, pw);
          await saveVaultMeta(remoteVault);
          activeDek = adopted.dek;
          adoptedRemoteVault = true;
          options?.onVaultAdopted?.(remoteVault, adopted.dek);
        } catch {
          return {
            kind: 'error',
            lastSyncedAt: syncMeta.lastSyncedAt,
            errorMessage:
              'Cloud vault uses a different password — match your first device password in Settings → Security.',
          };
        }
      }
    } else if (localVault) {
      await firestoreMod.setDoc(vaultDocRef, localVault);
    }

    // Helper to pull & merge remote docs safely with per-doc error isolation (#73)
    const pullAndMergeRemote = async (): Promise<number> => {
      const recordsCol = firestoreMod.collection(firestore, 'users', uid, 'records');
      const snap = await firestoreMod.getDocs(recordsCol);
      const incoming: Partial<PayrollDataset> = {};
      let skippedCorrupt = 0;

      for (const docSnap of snap.docs) {
        const remote = docSnap.data() as RemoteEncryptedDoc;
        if (!SYNC_TABLES.includes(remote.type)) continue;
        try {
          const decrypted = await decryptJson<SyncRecord>(activeDek, {
            iv: remote.iv,
            ciphertext: remote.ciphertext,
          });
          if (remote.type === 'settings') {
            incoming.settings = decrypted as PayrollDataset['settings'];
          } else {
            const key = remote.type;
            const list = (incoming[key] as SyncRecord[] | undefined) ?? [];
            list.push(decrypted);
            (incoming as Record<string, unknown>)[key] = list;
          }
        } catch {
          skippedCorrupt += 1;
        }
      }

      // Use notifyOrigin: 'remote' so pulling never re-triggers sync (#66)
      await mergeDatasetByUpdatedAt(incoming, { notifyOrigin: 'remote' });
      return skippedCorrupt;
    };

    // On first sync (especially secondary device adopting a cloud vault), pull BEFORE pushing
    // and skip untouched starter defaults (updatedAt === 0) so a fresh iPhone never overwrites
    // the laptop's customized Pay Rules or clients (#67).
    let skippedCorrupt = 0;
    const isFirstSync = !syncMeta.lastSyncedAt;
    if (isFirstSync || adoptedRemoteVault) {
      skippedCorrupt = await pullAndMergeRemote();
      await enqueueAllLocalRecordsForSync(false);
    }

    // 2. Push queued local changes in Firestore writeBatches (chunks of 400) (#72)
    const queueItems = await db.syncQueue.toArray();
    const orphanKeys: string[] = [];
    const preparedWrites: {
      queueKey: string;
      docId: string;
      payload: RemoteEncryptedDoc;
    }[] = [];

    for (const item of queueItems) {
      const record = await readLocalRecord(item.table, item.recordId);
      if (!record) {
        orphanKeys.push(item.queueKey);
        continue;
      }
      const encrypted = await encryptJson(activeDek, record);
      preparedWrites.push({
        queueKey: item.queueKey,
        docId: `${item.table}__${item.recordId}`,
        payload: {
          type: item.table,
          updatedAt: record.updatedAt,
          deleted: record.deleted,
          iv: encrypted.iv,
          ciphertext: encrypted.ciphertext,
        },
      });
    }

    if (orphanKeys.length > 0) {
      await db.syncQueue.bulkDelete(orphanKeys);
    }

    const BATCH_LIMIT = 400;
    for (let i = 0; i < preparedWrites.length; i += BATCH_LIMIT) {
      const chunk = preparedWrites.slice(i, i + BATCH_LIMIT);
      const batch = firestoreMod.writeBatch(firestore);
      for (const entry of chunk) {
        const docRef = firestoreMod.doc(firestore, 'users', uid, 'records', entry.docId);
        batch.set(docRef, entry.payload);
      }
      await batch.commit();
      await db.syncQueue.bulkDelete(chunk.map((c) => c.queueKey));
    }

    // 3. Pull remote changes on subsequent syncs (if we didn't already pull above)
    if (!isFirstSync && !adoptedRemoteVault) {
      skippedCorrupt = await pullAndMergeRemote();
    }

    const now = Date.now();
    await saveSyncMeta({ ...syncMeta, lastSyncedAt: now });
    if (skippedCorrupt > 0) {
      return {
        kind: 'error',
        lastSyncedAt: now,
        errorMessage: `Synced, but ${skippedCorrupt} unreadable cloud record(s) were skipped.`,
      };
    }
    return { kind: 'synced', lastSyncedAt: now };
  } catch (err) {
    return {
      kind: 'error',
      lastSyncedAt: syncMeta.lastSyncedAt,
      errorMessage: err instanceof Error ? err.message : 'Sync failed',
    };
  }
}
