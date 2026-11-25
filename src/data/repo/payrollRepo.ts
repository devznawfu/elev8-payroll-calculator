import {
  DEFAULT_SETTINGS,
  type Client,
  type CustomColumn,
  type CustomValue,
  type Employee,
  type Entry,
  type Holiday,
  type Override,
  type Period,
  type PeriodId,
  type Reimbursement,
  type Settings,
  type SyncRecord,
} from '../../domain/types';
import { createPeriodRecord } from '../../domain/periods';
import {
  SEPT_2026_CLIENTS,
  SEPT_2026_EMPLOYEES,
  SEPT_2026_ENTRIES,
  SEPT_2026_HOLIDAYS,
  SEPT_2026_REIMBURSEMENTS,
} from '../../domain/__tests__/fixtures/sept-2026';
import {
  db,
  type AppMeta,
  type AutoBackupHandleMeta,
  type SyncMeta,
  type SyncTableName,
  type VaultMeta,
} from '../db';

export interface PayrollDataset {
  employees: Employee[];
  clients: Client[];
  holidays: Holiday[];
  periods: Period[];
  entries: Entry[];
  reimbursements: Reimbursement[];
  customColumns: CustomColumn[];
  customValues: CustomValue[];
  overrides: Override[];
  settings: Settings;
}

export type ChangeOrigin = 'local' | 'remote';
type ChangeListener = (origin: ChangeOrigin) => void;
const listeners = new Set<ChangeListener>();

// Cross-tab synchronization so two open tabs never hold stale state (#58)
let broadcastChannel: BroadcastChannel | null = null;
if (typeof BroadcastChannel !== 'undefined') {
  try {
    broadcastChannel = new BroadcastChannel('elev8-payroll-sync');
    broadcastChannel.onmessage = () => {
      for (const listener of listeners) {
        listener('remote');
      }
    };
  } catch {
    broadcastChannel = null;
  }
}

export function subscribeDataChanges(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyChange(origin: ChangeOrigin = 'local'): void {
  for (const listener of listeners) {
    listener(origin);
  }
  if (origin === 'local' && broadcastChannel) {
    try {
      broadcastChannel.postMessage({ ts: Date.now() });
    } catch {
      // ignore closed channel errors
    }
  }
}

async function enqueueSync(
  table: SyncTableName,
  recordId: string,
  updatedAt: number,
): Promise<void> {
  await db.syncQueue.put({
    queueKey: `${table}:${recordId}`,
    table,
    recordId,
    updatedAt,
  });
}

/**
 * Queues local records across all payroll tables for encrypted cloud sync.
 * Skips untouched starter defaults (updatedAt === 0) by default so a brand-new
 * secondary device never overwrites customized cloud settings or clients (#67).
 */
export async function enqueueAllLocalRecordsForSync(includeStarterDefaults = false): Promise<void> {
  const data = await loadAllData();
  const items: { queueKey: string; table: SyncTableName; recordId: string; updatedAt: number }[] =
    [];
  const pushList = (table: SyncTableName, records: readonly SyncRecord[]) => {
    for (const r of records) {
      if (!includeStarterDefaults && r.updatedAt === 0) continue;
      items.push({
        queueKey: `${table}:${r.id}`,
        table,
        recordId: r.id,
        updatedAt: r.updatedAt,
      });
    }
  };
  pushList('employees', data.employees);
  pushList('clients', data.clients);
  pushList('holidays', data.holidays);
  pushList('periods', data.periods);
  pushList('entries', data.entries);
  pushList('reimbursements', data.reimbursements);
  pushList('customColumns', data.customColumns);
  pushList('customValues', data.customValues);
  pushList('overrides', data.overrides);
  pushList('settings', [data.settings]);
  if (items.length > 0) {
    await db.syncQueue.bulkPut(items);
  }
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function loadAllData(): Promise<PayrollDataset> {
  const [
    employees,
    clients,
    holidays,
    periods,
    entries,
    reimbursements,
    customColumns,
    customValues,
    overrides,
    settingsList,
  ] = await Promise.all([
    db.employees.toArray(),
    db.clients.toArray(),
    db.holidays.toArray(),
    db.periods.toArray(),
    db.entries.toArray(),
    db.reimbursements.toArray(),
    db.customColumns.toArray(),
    db.customValues.toArray(),
    db.overrides.toArray(),
    db.settings.toArray(),
  ]);

  const settings = settingsList[0] ?? { ...DEFAULT_SETTINGS };
  return {
    employees,
    clients,
    holidays,
    periods,
    entries,
    reimbursements,
    customColumns,
    customValues,
    overrides,
    settings,
  };
}

export async function ensurePeriodExists(periodId: PeriodId): Promise<Period> {
  const existing = await db.periods.get(periodId);
  if (existing && !existing.deleted) return existing;
  const now = Date.now();
  const record = createPeriodRecord(periodId, now);
  await db.periods.put(record);
  await enqueueSync('periods', record.id, now);
  return record;
}

export async function saveEmployee(employee: Employee): Promise<void> {
  const now = Date.now();
  const rec: Employee = { ...employee, updatedAt: now };
  await db.employees.put(rec);
  await enqueueSync('employees', rec.id, now);
  notifyChange();
}

export async function saveClient(client: Client): Promise<void> {
  const now = Date.now();
  const rec: Client = { ...client, updatedAt: now };
  await db.clients.put(rec);
  await enqueueSync('clients', rec.id, now);
  notifyChange();
}

export async function saveClientsBatch(clients: Client[]): Promise<void> {
  const now = Date.now();
  const updated = clients.map((c) => ({ ...c, updatedAt: now }));
  await db.transaction('rw', db.clients, db.syncQueue, async () => {
    await db.clients.bulkPut(updated);
    await db.syncQueue.bulkPut(
      updated.map((c) => ({
        queueKey: `clients:${c.id}`,
        table: 'clients' as const,
        recordId: c.id,
        updatedAt: now,
      })),
    );
  });
  notifyChange();
}

export async function saveHoliday(holiday: Holiday): Promise<void> {
  const now = Date.now();
  const rec: Holiday = { ...holiday, updatedAt: now };
  await db.holidays.put(rec);
  await enqueueSync('holidays', rec.id, now);
  notifyChange();
}

export async function saveHolidaysBatch(holidays: Holiday[]): Promise<void> {
  if (holidays.length === 0) return;
  const now = Date.now();
  const updated = holidays.map((h) => ({ ...h, updatedAt: now }));
  await db.transaction('rw', db.holidays, db.syncQueue, async () => {
    await db.holidays.bulkPut(updated);
    await db.syncQueue.bulkPut(
      updated.map((h) => ({
        queueKey: `holidays:${h.id}`,
        table: 'holidays' as const,
        recordId: h.id,
        updatedAt: now,
      })),
    );
  });
  notifyChange();
}

export async function saveEmployeesBatch(employees: Employee[]): Promise<void> {
  if (employees.length === 0) return;
  const now = Date.now();
  const updated = employees.map((e) => ({ ...e, updatedAt: now }));
  await db.transaction('rw', db.employees, db.syncQueue, async () => {
    await db.employees.bulkPut(updated);
    await db.syncQueue.bulkPut(
      updated.map((e) => ({
        queueKey: `employees:${e.id}`,
        table: 'employees' as const,
        recordId: e.id,
        updatedAt: now,
      })),
    );
  });
  notifyChange();
}

export async function saveCustomColumnsBatch(cols: CustomColumn[]): Promise<void> {
  if (cols.length === 0) return;
  const now = Date.now();
  const updated = cols.map((c) => ({ ...c, updatedAt: now }));
  await db.transaction('rw', db.customColumns, db.syncQueue, async () => {
    await db.customColumns.bulkPut(updated);
    await db.syncQueue.bulkPut(
      updated.map((c) => ({
        queueKey: `customColumns:${c.id}`,
        table: 'customColumns' as const,
        recordId: c.id,
        updatedAt: now,
      })),
    );
  });
  notifyChange();
}

export async function resetLocalVaultCompletely(): Promise<void> {
  await db.delete();
  window.location.reload();
}

export async function softDeleteHoliday(id: string): Promise<void> {
  const existing = await db.holidays.get(id);
  if (!existing) return;
  const now = Date.now();
  await db.holidays.put({ ...existing, deleted: true, updatedAt: now });
  await enqueueSync('holidays', id, now);
  notifyChange();
}

export async function saveEntry(entry: Entry): Promise<void> {
  const now = Date.now();
  const rec: Entry = { ...entry, updatedAt: now };
  await ensurePeriodExists(entry.periodId);
  await db.entries.put(rec);
  await enqueueSync('entries', rec.id, now);
  notifyChange();
}

export async function saveEntriesBatch(entries: Entry[]): Promise<void> {
  if (entries.length === 0) return;
  const now = Date.now();
  const updated = entries.map((e) => ({ ...e, updatedAt: now }));
  const uniquePeriods = Array.from(new Set(entries.map((e) => e.periodId)));
  for (const pId of uniquePeriods) {
    await ensurePeriodExists(pId);
  }
  await db.transaction('rw', db.entries, db.syncQueue, async () => {
    await db.entries.bulkPut(updated);
    await db.syncQueue.bulkPut(
      updated.map((e) => ({
        queueKey: `entries:${e.id}`,
        table: 'entries' as const,
        recordId: e.id,
        updatedAt: now,
      })),
    );
  });
  notifyChange();
}

/**
 * Persists a full Day Entry save (entries, reimbursements, custom values, and staged overrides)
 * inside a single atomic IndexedDB transaction with one change notification (#96, #99).
 */
export async function saveDayEntryAtomic(params: {
  periodId: PeriodId;
  entries: Entry[];
  reimbursements: Reimbursement[];
  customValues: CustomValue[];
  overrides: Override[];
}): Promise<void> {
  const { periodId, entries, reimbursements, customValues, overrides } = params;
  if (
    entries.length === 0 &&
    reimbursements.length === 0 &&
    customValues.length === 0 &&
    overrides.length === 0
  ) {
    return;
  }
  const now = Date.now();
  const stampedEntries = entries.map((e) => ({ ...e, updatedAt: now }));
  const stampedReimbs = reimbursements.map((r) => ({ ...r, updatedAt: now }));
  const stampedCustom = customValues.map((c) => ({ ...c, updatedAt: now }));
  const stampedOverrides = overrides.map((o) => ({ ...o, updatedAt: now }));

  await db.transaction(
    'rw',
    [db.periods, db.entries, db.reimbursements, db.customValues, db.overrides, db.syncQueue],
    async () => {
      const queueItems: {
        queueKey: string;
        table: SyncTableName;
        recordId: string;
        updatedAt: number;
      }[] = [];

      const existingPeriod = await db.periods.get(periodId);
      if (!existingPeriod || existingPeriod.deleted) {
        const periodRec = createPeriodRecord(periodId, now);
        await db.periods.put(periodRec);
        queueItems.push({
          queueKey: `periods:${periodRec.id}`,
          table: 'periods',
          recordId: periodRec.id,
          updatedAt: now,
        });
      }

      if (stampedEntries.length > 0) {
        await db.entries.bulkPut(stampedEntries);
        for (const e of stampedEntries) {
          queueItems.push({
            queueKey: `entries:${e.id}`,
            table: 'entries',
            recordId: e.id,
            updatedAt: now,
          });
        }
      }
      if (stampedReimbs.length > 0) {
        await db.reimbursements.bulkPut(stampedReimbs);
        for (const r of stampedReimbs) {
          queueItems.push({
            queueKey: `reimbursements:${r.id}`,
            table: 'reimbursements',
            recordId: r.id,
            updatedAt: now,
          });
        }
      }
      if (stampedCustom.length > 0) {
        await db.customValues.bulkPut(stampedCustom);
        for (const c of stampedCustom) {
          queueItems.push({
            queueKey: `customValues:${c.id}`,
            table: 'customValues',
            recordId: c.id,
            updatedAt: now,
          });
        }
      }
      if (stampedOverrides.length > 0) {
        await db.overrides.bulkPut(stampedOverrides);
        for (const o of stampedOverrides) {
          queueItems.push({
            queueKey: `overrides:${o.id}`,
            table: 'overrides',
            recordId: o.id,
            updatedAt: now,
          });
        }
      }
      if (queueItems.length > 0) {
        await db.syncQueue.bulkPut(queueItems);
      }
    },
  );
  notifyChange('local');
}

export async function saveReimbursement(reimb: Reimbursement): Promise<void> {
  const now = Date.now();
  const rec: Reimbursement = { ...reimb, updatedAt: now };
  await ensurePeriodExists(reimb.periodId);
  await db.reimbursements.put(rec);
  await enqueueSync('reimbursements', rec.id, now);
  notifyChange();
}

export async function saveCustomColumn(col: CustomColumn): Promise<void> {
  const now = Date.now();
  const rec: CustomColumn = { ...col, updatedAt: now };
  await db.customColumns.put(rec);
  await enqueueSync('customColumns', rec.id, now);
  notifyChange();
}

export async function saveCustomValue(val: CustomValue): Promise<void> {
  const now = Date.now();
  const rec: CustomValue = { ...val, updatedAt: now };
  await ensurePeriodExists(val.periodId);
  await db.customValues.put(rec);
  await enqueueSync('customValues', rec.id, now);
  notifyChange();
}

export async function saveOverride(ov: Override): Promise<void> {
  const now = Date.now();
  const rec: Override = { ...ov, updatedAt: now };
  await ensurePeriodExists(ov.periodId);
  await db.overrides.put(rec);
  await enqueueSync('overrides', rec.id, now);
  notifyChange();
}

export async function saveSettings(settings: Settings): Promise<void> {
  const now = Date.now();
  const rec: Settings = { ...settings, id: 'app-settings', updatedAt: now, deleted: false };
  await db.settings.put(rec);
  await enqueueSync('settings', rec.id, now);
  notifyChange();
}

// Meta helpers
export async function getVaultMeta(): Promise<VaultMeta | undefined> {
  const rec = await db.meta.get('vault');
  return rec && rec.key === 'vault' ? rec : undefined;
}

export async function saveVaultMeta(vault: VaultMeta): Promise<void> {
  await db.meta.put(vault);
}

export async function getSyncMeta(): Promise<SyncMeta> {
  const rec = await db.meta.get('sync');
  if (rec && rec.key === 'sync') return rec;
  return { key: 'sync', enabled: false };
}

export async function saveSyncMeta(sync: SyncMeta): Promise<void> {
  await db.meta.put(sync);
}

export async function getAppMeta(): Promise<AppMeta> {
  const rec = await db.meta.get('app');
  if (rec && rec.key === 'app') return rec;
  return { key: 'app', onboarded: false };
}

export async function saveAppMeta(app: AppMeta): Promise<void> {
  await db.meta.put(app);
}

export async function getAutoBackupHandleMeta(): Promise<AutoBackupHandleMeta | undefined> {
  const rec = await db.meta.get('autoBackupHandle');
  return rec && rec.key === 'autoBackupHandle' ? rec : undefined;
}

export async function saveAutoBackupHandleMeta(
  handle: FileSystemDirectoryHandle,
  folderName: string,
): Promise<void> {
  const rec: AutoBackupHandleMeta = {
    key: 'autoBackupHandle',
    handle,
    folderName,
    updatedAt: Date.now(),
  };
  await db.meta.put(rec);
}

export async function clearAutoBackupHandleMeta(): Promise<void> {
  await db.meta.delete('autoBackupHandle');
}

/**
 * Seeds default starter clients (C1, C2, C3, C4) if database has no clients yet.
 * Uses updatedAt: 0 so untouched starter defaults NEVER overwrite real customized
 * records on a primary device when linking a second device (#67).
 */
export async function ensureStarterDefaults(): Promise<void> {
  const settings = await db.settings.get('app-settings');
  if (!settings) {
    await db.settings.put({ ...DEFAULT_SETTINGS, updatedAt: 0 });
  }
  const clientCount = await db.clients.count();
  if (clientCount === 0) {
    const starterClients: Client[] = [
      {
        id: 'client-c1',
        code: 'C1',
        name: 'Client C1',
        active: true,
        order: 0,
        updatedAt: 0,
        deleted: false,
      },
      {
        id: 'client-c2',
        code: 'C2',
        name: 'Client C2',
        active: true,
        order: 1,
        updatedAt: 0,
        deleted: false,
      },
      {
        id: 'client-c3',
        code: 'C3',
        name: 'Client C3',
        active: true,
        order: 2,
        updatedAt: 0,
        deleted: false,
      },
      {
        id: 'client-c4',
        code: 'C4',
        name: 'Client C4',
        active: true,
        order: 3,
        updatedAt: 0,
        deleted: false,
      },
    ];
    await db.clients.bulkPut(starterClients);
  }
}

/**
 * Loads the September 2026 reference dataset so the owner can verify totals immediately.
 */
export async function loadSept2026SampleData(): Promise<void> {
  const now = Date.now();
  await db.transaction(
    'rw',
    [
      db.employees,
      db.clients,
      db.holidays,
      db.periods,
      db.entries,
      db.reimbursements,
      db.settings,
      db.syncQueue,
    ],
    async () => {
      const emps = SEPT_2026_EMPLOYEES.map((e) => ({ ...e, updatedAt: now }));
      const clients = SEPT_2026_CLIENTS.map((c) => ({ ...c, updatedAt: now }));
      const holidays = SEPT_2026_HOLIDAYS.map((h) => ({ ...h, updatedAt: now }));
      const entries = SEPT_2026_ENTRIES.map((e) => ({ ...e, updatedAt: now }));
      const reimbs = SEPT_2026_REIMBURSEMENTS.map((r) => ({ ...r, updatedAt: now }));
      const periods = [createPeriodRecord('2026-09-A', now), createPeriodRecord('2026-09-B', now)];
      const sampleSettings = { ...DEFAULT_SETTINGS, updatedAt: now };

      await db.employees.bulkPut(emps);
      await db.clients.bulkPut(clients);
      await db.holidays.bulkPut(holidays);
      await db.periods.bulkPut(periods);
      await db.entries.bulkPut(entries);
      await db.reimbursements.bulkPut(reimbs);
      await db.settings.put(sampleSettings);

      const queueItems: {
        queueKey: string;
        table: SyncTableName;
        recordId: string;
        updatedAt: number;
      }[] = [];
      const pushQ = (table: SyncTableName, list: readonly SyncRecord[]) => {
        for (const r of list) {
          queueItems.push({ queueKey: `${table}:${r.id}`, table, recordId: r.id, updatedAt: now });
        }
      };
      pushQ('employees', emps);
      pushQ('clients', clients);
      pushQ('holidays', holidays);
      pushQ('periods', periods);
      pushQ('entries', entries);
      pushQ('reimbursements', reimbs);
      pushQ('settings', [sampleSettings]);
      await db.syncQueue.bulkPut(queueItems);
    },
  );
  notifyChange('local');
}

export interface MergeDatasetOptions {
  /** 'remote' skips re-triggering Cloud Sync / Auto-Backup (prevents infinite sync loop #66) */
  notifyOrigin?: ChangeOrigin;
  /** Enqueue merged/replaced records to syncQueue (for backup restores #34/#183) */
  enqueueForSync?: boolean;
  /** Roll back local tables to match backup snapshot, tombstoning newer records (#183) */
  forceReplace?: boolean;
}

/**
 * Last-write-wins merge by `updatedAt` (strictly `>`) for pulling remote sync records
 * or restoring backups, plus optional `forceReplace` rollback mode (#66, #78, #183).
 */
export async function mergeDatasetByUpdatedAt(
  incoming: Partial<PayrollDataset>,
  options: MergeDatasetOptions = {},
): Promise<{
  mergedCount: number;
}> {
  const { notifyOrigin = 'local', enqueueForSync = false, forceReplace = false } = options;
  let mergedCount = 0;
  const now = Date.now();
  const queueBatch: {
    queueKey: string;
    table: SyncTableName;
    recordId: string;
    updatedAt: number;
  }[] = [];

  async function mergeTable<T extends SyncRecord>(
    tableName: SyncTableName,
    table: import('dexie').EntityTable<T, 'id'>,
    records?: T[],
  ): Promise<void> {
    if (forceReplace) {
      const existingAll = await table.toArray();
      const incomingList = records ?? [];
      const incomingIds = new Set(incomingList.map((r) => r.id));

      // Tombstone records that didn't exist in the backup so Cloud Sync rolls them back too
      for (const oldRec of existingAll) {
        if (!incomingIds.has(oldRec.id) && !oldRec.deleted) {
          const tomb = { ...oldRec, deleted: true, updatedAt: now } as T;
          await table.put(tomb as never);
          if (enqueueForSync) {
            queueBatch.push({
              queueKey: `${tableName}:${tomb.id}`,
              table: tableName,
              recordId: tomb.id,
              updatedAt: now,
            });
          }
          mergedCount += 1;
        }
      }

      for (const rec of incomingList) {
        const stamped = { ...rec, updatedAt: Math.max(now, rec.updatedAt) } as T;
        await table.put(stamped as never);
        if (enqueueForSync) {
          queueBatch.push({
            queueKey: `${tableName}:${stamped.id}`,
            table: tableName,
            recordId: stamped.id,
            updatedAt: stamped.updatedAt,
          });
        }
        mergedCount += 1;
      }
      return;
    }

    if (!records) return;
    for (const rec of records) {
      const existing = await table.get(rec.id as never);
      if (!existing || rec.updatedAt > existing.updatedAt) {
        await table.put(rec as never);
        if (enqueueForSync) {
          queueBatch.push({
            queueKey: `${tableName}:${rec.id}`,
            table: tableName,
            recordId: rec.id,
            updatedAt: rec.updatedAt,
          });
        }
        mergedCount += 1;
      }
    }
  }

  await db.transaction(
    'rw',
    [
      db.employees,
      db.clients,
      db.holidays,
      db.periods,
      db.entries,
      db.reimbursements,
      db.customColumns,
      db.customValues,
      db.overrides,
      db.settings,
      db.syncQueue,
    ],
    async () => {
      await mergeTable('employees', db.employees, incoming.employees);
      await mergeTable('clients', db.clients, incoming.clients);
      await mergeTable('holidays', db.holidays, incoming.holidays);
      await mergeTable('periods', db.periods, incoming.periods);
      await mergeTable('entries', db.entries, incoming.entries);
      await mergeTable('reimbursements', db.reimbursements, incoming.reimbursements);
      await mergeTable('customColumns', db.customColumns, incoming.customColumns);
      await mergeTable('customValues', db.customValues, incoming.customValues);
      await mergeTable('overrides', db.overrides, incoming.overrides);
      if (incoming.settings) {
        await mergeTable('settings', db.settings, [incoming.settings]);
      }
      if (queueBatch.length > 0) {
        await db.syncQueue.bulkPut(queueBatch);
      }
    },
  );

  if (mergedCount > 0 || forceReplace) {
    notifyChange(notifyOrigin);
  }
  return { mergedCount };
}

/**
 * Clears payroll data safely. When Cloud Sync is enabled, soft-deletes all existing
 * records and enqueues tombstones so the next sync clears the cloud too instead of
 * resurrecting wiped records (#36, #190). Also re-seeds clean starter defaults.
 */
export async function clearPayrollTables(): Promise<void> {
  const syncMeta = await getSyncMeta();
  const now = Date.now();

  if (syncMeta.enabled) {
    const data = await loadAllData();
    const queueItems: {
      queueKey: string;
      table: SyncTableName;
      recordId: string;
      updatedAt: number;
    }[] = [];

    const tombstoneList = <T extends SyncRecord>(table: SyncTableName, list: T[]): T[] =>
      list.map((rec) => {
        queueItems.push({
          queueKey: `${table}:${rec.id}`,
          table,
          recordId: rec.id,
          updatedAt: now,
        });
        return { ...rec, deleted: true, updatedAt: now };
      });

    const resetSettings: Settings = { ...DEFAULT_SETTINGS, updatedAt: now, deleted: false };
    queueItems.push({
      queueKey: 'settings:app-settings',
      table: 'settings',
      recordId: 'app-settings',
      updatedAt: now,
    });

    await db.transaction(
      'rw',
      [
        db.employees,
        db.clients,
        db.holidays,
        db.periods,
        db.entries,
        db.reimbursements,
        db.customColumns,
        db.customValues,
        db.overrides,
        db.settings,
        db.syncQueue,
      ],
      async () => {
        await db.employees.bulkPut(tombstoneList('employees', data.employees));
        await db.clients.bulkPut(tombstoneList('clients', data.clients));
        await db.holidays.bulkPut(tombstoneList('holidays', data.holidays));
        await db.periods.bulkPut(tombstoneList('periods', data.periods));
        await db.entries.bulkPut(tombstoneList('entries', data.entries));
        await db.reimbursements.bulkPut(tombstoneList('reimbursements', data.reimbursements));
        await db.customColumns.bulkPut(tombstoneList('customColumns', data.customColumns));
        await db.customValues.bulkPut(tombstoneList('customValues', data.customValues));
        await db.overrides.bulkPut(tombstoneList('overrides', data.overrides));
        await db.settings.put(resetSettings);
        if (queueItems.length > 0) {
          await db.syncQueue.bulkPut(queueItems);
        }
      },
    );
    notifyChange('local');
    return;
  }

  await db.transaction(
    'rw',
    [
      db.employees,
      db.clients,
      db.holidays,
      db.periods,
      db.entries,
      db.reimbursements,
      db.customColumns,
      db.customValues,
      db.overrides,
      db.settings,
      db.syncQueue,
    ],
    async () => {
      await db.employees.clear();
      await db.clients.clear();
      await db.holidays.clear();
      await db.periods.clear();
      await db.entries.clear();
      await db.reimbursements.clear();
      await db.customColumns.clear();
      await db.customValues.clear();
      await db.overrides.clear();
      await db.settings.clear();
      await db.syncQueue.clear();
    },
  );
  await ensureStarterDefaults();
  notifyChange('local');
}
