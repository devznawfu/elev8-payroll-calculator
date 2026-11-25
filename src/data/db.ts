import Dexie, { type EntityTable } from 'dexie';
import type {
  Client,
  CustomColumn,
  CustomValue,
  Employee,
  Entry,
  Holiday,
  Override,
  Period,
  Reimbursement,
  Settings,
} from '../domain/types';

export interface VaultMeta {
  key: 'vault';
  saltBase64: string;
  wrappedDekIvBase64: string;
  wrappedDekCiphertextBase64: string;
  verifierIvBase64: string;
  verifierCiphertextBase64: string;
  iterations: number;
  createdAt: number;
  updatedAt: number;
}

export interface FirebaseConfigData {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export interface SyncMeta {
  key: 'sync';
  enabled: boolean;
  email?: string;
  lastSyncedAt?: number;
  firebaseConfig?: FirebaseConfigData;
}

export interface AppMeta {
  key: 'app';
  onboarded: boolean;
  lastBackupAt?: number;
  autoBackupFolderName?: string;
  storagePersisted?: boolean;
}

export interface AutoBackupHandleMeta {
  key: 'autoBackupHandle';
  handle: FileSystemDirectoryHandle;
  folderName: string;
  updatedAt: number;
}

export type MetaRecord = VaultMeta | SyncMeta | AppMeta | AutoBackupHandleMeta;

export type SyncTableName =
  | 'employees'
  | 'clients'
  | 'holidays'
  | 'periods'
  | 'entries'
  | 'reimbursements'
  | 'customColumns'
  | 'customValues'
  | 'overrides'
  | 'settings';

export interface SyncQueueItem {
  queueKey: string; // `${table}:${id}`
  table: SyncTableName;
  recordId: string;
  updatedAt: number;
}

export class Elev8PayrollDB extends Dexie {
  employees!: EntityTable<Employee, 'id'>;
  clients!: EntityTable<Client, 'id'>;
  holidays!: EntityTable<Holiday, 'id'>;
  periods!: EntityTable<Period, 'id'>;
  entries!: EntityTable<Entry, 'id'>;
  reimbursements!: EntityTable<Reimbursement, 'id'>;
  customColumns!: EntityTable<CustomColumn, 'id'>;
  customValues!: EntityTable<CustomValue, 'id'>;
  overrides!: EntityTable<Override, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;
  syncQueue!: EntityTable<SyncQueueItem, 'queueKey'>;

  constructor(name = 'Elev8SLSPayrollDB') {
    super(name);
    this.version(1).stores({
      employees: 'id, active, updatedAt, deleted',
      clients: 'id, code, active, order, updatedAt, deleted',
      holidays: 'id, date, updatedAt, deleted',
      periods: 'id, start, updatedAt, deleted',
      entries: 'id, periodId, employeeId, [periodId+employeeId], date, kind, updatedAt, deleted',
      reimbursements: 'id, periodId, employeeId, [periodId+employeeId], updatedAt, deleted',
      customColumns: 'id, active, order, updatedAt, deleted',
      customValues: 'id, periodId, employeeId, columnId, [periodId+employeeId], updatedAt, deleted',
      overrides: 'id, periodId, employeeId, [periodId+employeeId], updatedAt, deleted',
      settings: 'id, updatedAt',
      meta: 'key',
      syncQueue: 'queueKey, table, updatedAt',
    });
  }
}

export const db = new Elev8PayrollDB();
