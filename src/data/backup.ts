import {
  decryptBackupEnvelope,
  encryptBackupEnvelope,
  type EncryptedBackupEnvelope,
} from './sync/crypto';
import {
  clearAutoBackupHandleMeta,
  getAppMeta,
  getAutoBackupHandleMeta,
  loadAllData,
  mergeDatasetByUpdatedAt,
  saveAppMeta,
  saveAutoBackupHandleMeta,
  type PayrollDataset,
} from './repo/payrollRepo';

export interface BackupPayload {
  exportedAt: number;
  appVersion: string;
  data: PayrollDataset;
}

export type RestoreMode = 'merge' | 'replace';

export async function createEncryptedBackupJson(password: string): Promise<string> {
  const data = await loadAllData();
  const payload: BackupPayload = {
    exportedAt: Date.now(),
    appVersion: '1.0.0',
    data,
  };
  const envelope = await encryptBackupEnvelope(password, payload);
  return JSON.stringify(envelope, null, 2);
}

export function getBackupFilename(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `Elev8_Payroll_Backup_${yyyy}-${mm}-${dd}.elev8backup`;
}

export async function downloadOrShareBackup(
  password: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const json = await createEncryptedBackupJson(password);
  const filename = getBackupFilename();
  const file = new File([json], filename, { type: 'application/json' });

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (
    typeof nav.share === 'function' &&
    typeof nav.canShare === 'function' &&
    nav.canShare({ files: [file] })
  ) {
    try {
      await nav.share({
        title: 'Elev8 SLS Payroll Backup',
        files: [file],
      });
      await markBackupTimestamp();
      return 'shared';
    } catch (err) {
      // Do not force a duplicate download if the user explicitly cancelled Share (#35)
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard download if share is unsupported
    }
  }

  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  await markBackupTimestamp();
  return 'downloaded';
}

export async function restoreEncryptedBackupJson(
  rawText: string,
  password: string,
  mode: RestoreMode = 'merge',
): Promise<{ mergedCount: number; exportedAt: number }> {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(rawText) as EncryptedBackupEnvelope;
  } catch {
    throw new Error('Selected file is not a valid JSON backup');
  }

  const payload = await decryptBackupEnvelope<BackupPayload>(password, envelope);
  if (
    !payload ||
    typeof payload !== 'object' ||
    !payload.data ||
    typeof payload.data !== 'object'
  ) {
    throw new Error('Backup file is missing payroll data records');
  }

  const { mergedCount } = await mergeDatasetByUpdatedAt(payload.data, {
    notifyOrigin: 'local',
    enqueueForSync: true,
    forceReplace: mode === 'replace',
  });
  return { mergedCount, exportedAt: payload.exportedAt };
}

async function markBackupTimestamp(): Promise<void> {
  const appMeta = await getAppMeta();
  await saveAppMeta({ ...appMeta, lastBackupAt: Date.now() });
}

// File System Access API support for Windows Edge automatic folder backups (e.g. OneDrive)
export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermissionCapableDirHandle extends FileSystemDirectoryHandle {
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

let activeAutoBackupDirHandle: FileSystemDirectoryHandle | null = null;
let savedPendingReconnectHandle: FileSystemDirectoryHandle | null = null;

export function supportsDirectoryAutoBackup(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export function getActiveAutoBackupFolderName(): string | null {
  return activeAutoBackupDirHandle?.name ?? null;
}

export function getPendingReconnectFolderName(): string | null {
  return activeAutoBackupDirHandle ? null : (savedPendingReconnectHandle?.name ?? null);
}

/**
 * Restores a persisted OneDrive / folder handle from IndexedDB across browser restarts (#33).
 */
export async function hydrateAutoBackupHandle(): Promise<{
  connectedFolder: string | null;
  needsReconnectFolder: string | null;
}> {
  if (!supportsDirectoryAutoBackup()) {
    return { connectedFolder: null, needsReconnectFolder: null };
  }
  if (activeAutoBackupDirHandle) {
    return { connectedFolder: activeAutoBackupDirHandle.name, needsReconnectFolder: null };
  }
  try {
    const saved = await getAutoBackupHandleMeta();
    if (!saved?.handle) {
      return { connectedFolder: null, needsReconnectFolder: null };
    }
    const permHandle = saved.handle as PermissionCapableDirHandle;
    const perm = permHandle.queryPermission
      ? await permHandle.queryPermission({ mode: 'readwrite' })
      : 'prompt';
    if (perm === 'granted') {
      activeAutoBackupDirHandle = saved.handle;
      savedPendingReconnectHandle = null;
      return { connectedFolder: saved.handle.name, needsReconnectFolder: null };
    }
    savedPendingReconnectHandle = saved.handle;
    return { connectedFolder: null, needsReconnectFolder: saved.folderName || saved.handle.name };
  } catch {
    return { connectedFolder: null, needsReconnectFolder: null };
  }
}

export async function reconnectAutoBackupDirectory(): Promise<string> {
  const handle = savedPendingReconnectHandle ?? (await getAutoBackupHandleMeta())?.handle;
  if (!handle) {
    return pickAutoBackupDirectory();
  }
  const permHandle = handle as PermissionCapableDirHandle;
  const state = permHandle.requestPermission
    ? await permHandle.requestPermission({ mode: 'readwrite' })
    : 'denied';
  if (state !== 'granted') {
    throw new Error('Folder write permission was not granted.');
  }
  activeAutoBackupDirHandle = handle;
  savedPendingReconnectHandle = null;
  return handle.name;
}

export async function disconnectAutoBackupDirectory(): Promise<void> {
  activeAutoBackupDirHandle = null;
  savedPendingReconnectHandle = null;
  await clearAutoBackupHandleMeta();
  const appMeta = await getAppMeta();
  await saveAppMeta({ ...appMeta, autoBackupFolderName: undefined });
}

export async function pickAutoBackupDirectory(): Promise<string> {
  const win = window as DirectoryPickerWindow;
  if (!win.showDirectoryPicker) {
    throw new Error('Automatic folder backup is only supported in desktop Edge/Chrome');
  }
  const handle = await win.showDirectoryPicker({
    id: 'elev8-payroll-backup',
    mode: 'readwrite',
  });
  activeAutoBackupDirHandle = handle;
  savedPendingReconnectHandle = null;
  await saveAutoBackupHandleMeta(handle, handle.name);
  const appMeta = await getAppMeta();
  await saveAppMeta({ ...appMeta, autoBackupFolderName: handle.name });
  return handle.name;
}

export async function writeAutoBackupIfConnected(
  password: string,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!activeAutoBackupDirHandle) return { ok: false, skipped: true };
  try {
    const json = await createEncryptedBackupJson(password);
    // Keep a rolling previous copy before overwriting the latest auto-backup (#189)
    try {
      const existingHandle = await activeAutoBackupDirHandle.getFileHandle(
        'Elev8_Payroll_AutoBackup.elev8backup',
      );
      const existingFile = await existingHandle.getFile();
      const prevText = await existingFile.text();
      if (prevText.length > 0) {
        const prevHandle = await activeAutoBackupDirHandle.getFileHandle(
          'Elev8_Payroll_AutoBackup_prev.elev8backup',
          { create: true },
        );
        const prevWritable = await prevHandle.createWritable();
        await prevWritable.write(prevText);
        await prevWritable.close();
      }
    } catch {
      // No prior file yet — safe to skip rotation
    }

    const fileHandle = await activeAutoBackupDirHandle.getFileHandle(
      'Elev8_Payroll_AutoBackup.elev8backup',
      { create: true },
    );
    const writable = await fileHandle.createWritable();
    await writable.write(json);
    await writable.close();
    await markBackupTimestamp();
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Auto-backup folder write failed — reconnect folder in Settings → Backup.';
    return { ok: false, error: msg };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const persisted = await navigator.storage.persist();
    const appMeta = await getAppMeta();
    await saveAppMeta({ ...appMeta, storagePersisted: persisted });
    return persisted;
  } catch {
    return false;
  }
}

export async function checkStoragePersisted(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return false;
  }
  try {
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}
