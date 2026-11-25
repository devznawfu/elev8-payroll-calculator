import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  calcPeriod,
  calcYtdByEmployee,
  DEFAULT_SETTINGS,
  getCurrentPeriodId,
  parsePeriodId,
  type PeriodCalcResult,
  type PeriodId,
  type YtdEmployeeSummary,
} from '../domain';
import type { AppMeta, SyncMeta, VaultMeta } from '../data/db';
import {
  ensureStarterDefaults,
  getAppMeta,
  getSyncMeta,
  getVaultMeta,
  loadAllData,
  loadSept2026SampleData,
  saveAppMeta,
  saveVaultMeta,
  subscribeDataChanges,
  type PayrollDataset,
} from '../data/repo/payrollRepo';
import { createVault, unlockVault } from '../data/sync/crypto';
import {
  completePendingGoogleRedirect,
  runEncryptedSync,
  type SyncStatusState,
} from '../data/sync/firestoreSync';
import {
  hydrateAutoBackupHandle,
  requestPersistentStorage,
  writeAutoBackupIfConnected,
} from '../data/backup';

export type NavTab = 'payroll' | 'employees' | 'clients' | 'holidays' | 'reports' | 'settings';

const AUTO_LOCK_IDLE_MS = 15 * 60 * 1000; // 15 minutes (§8)
const FOCUS_PULL_MIN_INTERVAL_MS = 30 * 1000; // throttle tab-focus remote pull (#70)

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface AutoBackupUiState {
  connectedFolder: string | null;
  needsReconnectFolder: string | null;
  lastError: string | null;
}

interface PayrollContextValue {
  ready: boolean;
  unlocked: boolean;
  needsOnboarding: boolean;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  activePeriodId: PeriodId;
  setActivePeriodId: (periodId: PeriodId) => void;
  dataset: PayrollDataset;
  periodResult: PeriodCalcResult;
  ytdByEmployee: Record<string, YtdEmployeeSummary>;
  appMeta: AppMeta;
  syncMeta: SyncMeta;
  syncStatus: SyncStatusState;
  autoBackupState: AutoBackupUiState;
  refreshAutoBackupState: () => Promise<void>;
  isOnline: boolean;
  vaultMeta: VaultMeta | undefined;
  sessionPassword: string | null;
  dek: CryptoKey | null;
  installPromptAvailable: boolean;
  triggerInstallPrompt: () => Promise<boolean>;
  completeOnboarding: (password: string, loadSampleData: boolean) => Promise<void>;
  unlockWithPassword: (password: string) => Promise<void>;
  lockNow: () => void;
  refreshData: () => Promise<void>;
  triggerSyncNow: () => Promise<SyncStatusState>;
  resetSyncStatusDisabled: () => void;
  updateSessionPassword: (newPassword: string, newDek: CryptoKey, updatedVault: VaultMeta) => void;
}

const PayrollContext = createContext<PayrollContextValue | null>(null);

const EMPTY_DATASET: PayrollDataset = {
  employees: [],
  clients: [],
  holidays: [],
  periods: [],
  entries: [],
  reimbursements: [],
  customColumns: [],
  customValues: [],
  overrides: [],
  settings: DEFAULT_SETTINGS,
};

export function PayrollProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [vaultMeta, setVaultMeta] = useState<VaultMeta | undefined>(undefined);
  const [appMeta, setAppMeta] = useState<AppMeta>({ key: 'app', onboarded: false });
  const [syncMeta, setSyncMeta] = useState<SyncMeta>({ key: 'sync', enabled: false });
  const [dek, setDek] = useState<CryptoKey | null>(null);
  const [sessionPassword, setSessionPassword] = useState<string | null>(null);
  const [dataset, setDataset] = useState<PayrollDataset>(EMPTY_DATASET);
  const [activeTab, setActiveTab] = useState<NavTab>('payroll');
  const [searchQuery, setSearchQuery] = useState('');
  const [activePeriodId, setActivePeriodId] = useState<PeriodId>(() => {
    try {
      const saved = localStorage.getItem('elev8:activePeriodId');
      if (saved) {
        parsePeriodId(saved as PeriodId);
        return saved as PeriodId;
      }
    } catch {
      // ignore Safari Private Browsing or corrupted localStorage (#57)
    }
    return getCurrentPeriodId();
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({ kind: 'disabled' });
  const [autoBackupState, setAutoBackupState] = useState<AutoBackupUiState>({
    connectedFolder: null,
    needsReconnectFolder: null,
    lastError: null,
  });
  const deferredInstallPrompt = useRef<BeforeInstallPromptEvent | null>(null);
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false);

  const persistPeriodId = useCallback((id: PeriodId) => {
    setActivePeriodId(id);
    try {
      localStorage.setItem('elev8:activePeriodId', id);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshAutoBackupState = useCallback(async () => {
    const info = await hydrateAutoBackupHandle();
    setAutoBackupState((prev) => ({
      ...prev,
      connectedFolder: info.connectedFolder,
      needsReconnectFolder: info.needsReconnectFolder,
      lastError: info.connectedFolder ? null : prev.lastError,
    }));
  }, []);

  const refreshData = useCallback(async () => {
    const [data, aMeta, sMeta, vMeta] = await Promise.all([
      loadAllData(),
      getAppMeta(),
      getSyncMeta(),
      getVaultMeta(),
    ]);
    setDataset(data);
    setAppMeta(aMeta);
    setSyncMeta(sMeta);
    setVaultMeta(vMeta);
  }, []);

  // Initial boot
  useEffect(() => {
    let active = true;
    (async () => {
      await ensureStarterDefaults();
      await completePendingGoogleRedirect();
      const [data, aMeta, sMeta, vMeta, autoInfo] = await Promise.all([
        loadAllData(),
        getAppMeta(),
        getSyncMeta(),
        getVaultMeta(),
        hydrateAutoBackupHandle(),
      ]);
      if (!active) return;
      setDataset(data);
      setAppMeta(aMeta);
      setSyncMeta(sMeta);
      setVaultMeta(vMeta);
      setAutoBackupState({
        connectedFolder: autoInfo.connectedFolder,
        needsReconnectFolder: autoInfo.needsReconnectFolder,
        lastError: null,
      });
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to repo mutations -> reload data, trigger debounced sync & auto-backup ONLY for local edits (#66)
  const syncTimerRef = useRef<number | null>(null);
  const dekRef = useRef<CryptoKey | null>(null);
  const pwRef = useRef<string | null>(null);
  const lastSyncAttemptRef = useRef<number>(0);
  dekRef.current = dek;
  pwRef.current = sessionPassword;

  const triggerSyncNow = useCallback(async (): Promise<SyncStatusState> => {
    if (!dekRef.current) return { kind: 'disabled' };
    const sMeta = await getSyncMeta();
    if (!sMeta.enabled) {
      const disabled: SyncStatusState = { kind: 'disabled' };
      setSyncStatus(disabled);
      return disabled;
    }
    if (!navigator.onLine) {
      const offline: SyncStatusState = { kind: 'offline', lastSyncedAt: sMeta.lastSyncedAt };
      setSyncStatus(offline);
      return offline;
    }
    lastSyncAttemptRef.current = Date.now();
    setSyncStatus({ kind: 'syncing', lastSyncedAt: sMeta.lastSyncedAt });
    const status = await runEncryptedSync(dekRef.current, {
      sessionPassword: pwRef.current,
      onVaultAdopted: (adoptedVault, adoptedDek) => {
        setVaultMeta(adoptedVault);
        setDek(adoptedDek);
        dekRef.current = adoptedDek;
      },
    });
    setSyncStatus(status);
    if (status.kind === 'synced' || status.kind === 'error') {
      await refreshData();
    }
    return status;
  }, [refreshData]);

  const resetSyncStatusDisabled = useCallback(() => {
    setSyncStatus({ kind: 'disabled' });
  }, []);

  const runDebouncedLocalSideEffects = useCallback(() => {
    if (pwRef.current) {
      void writeAutoBackupIfConnected(pwRef.current).then((res) => {
        if (!res.skipped) {
          setAutoBackupState((prev) => ({
            ...prev,
            lastError: res.ok ? null : (res.error ?? 'Auto-backup failed'),
          }));
        }
      });
    }
    void triggerSyncNow();
  }, [triggerSyncNow]);

  useEffect(() => {
    return subscribeDataChanges((origin) => {
      void refreshData();
      // Only trigger sync & auto-backup on local edits; remote pulls & cross-tab updates must NOT loop (#66)
      if (origin !== 'local') return;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        runDebouncedLocalSideEffects();
      }, 1500);
    });
  }, [refreshData, runDebouncedLocalSideEffects]);

  // Online / offline listeners + install prompt capture + tab focus auto-pull (#70)
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void triggerSyncNow();
    };
    const onOffline = () => {
      setIsOnline(false);
      setSyncStatus((prev) =>
        prev.kind === 'disabled' ? prev : { kind: 'offline', lastSyncedAt: prev.lastSyncedAt },
      );
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredInstallPrompt.current = e as BeforeInstallPromptEvent;
      setInstallPromptAvailable(true);
    };
    const onForeground = () => {
      if (document.visibilityState === 'visible' && dekRef.current && navigator.onLine) {
        if (Date.now() - lastSyncAttemptRef.current >= FOCUS_PULL_MIN_INTERVAL_MS) {
          void triggerSyncNow();
        }
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
    };
  }, [triggerSyncNow]);

  // 15-minute sleep-proof idle auto-lock (§8, #55, #56)
  const lastActivityRef = useRef<number>(Date.now());

  const lockNow = useCallback(() => {
    // Flush any pending debounced backup/sync cleanly right before wiping memory (#56)
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
      const pendingDek = dekRef.current;
      const pendingPw = pwRef.current;
      if (pendingPw) {
        void writeAutoBackupIfConnected(pendingPw);
      }
      if (pendingDek && navigator.onLine) {
        void runEncryptedSync(pendingDek, { sessionPassword: pendingPw });
      }
    }
    setDek(null);
    setSessionPassword(null);
    dekRef.current = null;
    pwRef.current = null;
  }, []);

  useEffect(() => {
    if (!dek) return;
    lastActivityRef.current = Date.now();
    let timeoutId = window.setTimeout(lockNow, AUTO_LOCK_IDLE_MS);

    const checkElapsedAndLock = () => {
      if (Date.now() - lastActivityRef.current >= AUTO_LOCK_IDLE_MS) {
        lockNow();
      }
    };

    const resetIdle = () => {
      lastActivityRef.current = Date.now();
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(lockNow, AUTO_LOCK_IDLE_MS);
    };

    // Sleep-proof check on wake / tab return + 30s heartbeat (#55)
    const intervalId = window.setInterval(checkElapsedAndLock, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkElapsedAndLock();
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    for (const ev of events) {
      window.addEventListener(ev, resetIdle, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const ev of events) {
        window.removeEventListener(ev, resetIdle);
      }
    };
  }, [dek, lockNow]);

  const completeOnboarding = useCallback(
    async (password: string, loadSample: boolean) => {
      const { vault, unlocked } = await createVault(password);
      await saveVaultMeta(vault);
      if (loadSample) {
        await loadSept2026SampleData();
        persistPeriodId('2026-09-A');
      }
      const persisted = await requestPersistentStorage();
      const nextAppMeta: AppMeta = {
        key: 'app',
        onboarded: true,
        storagePersisted: persisted,
      };
      await saveAppMeta(nextAppMeta);
      setVaultMeta(vault);
      setAppMeta(nextAppMeta);
      setDek(unlocked.dek);
      setSessionPassword(password);
      dekRef.current = unlocked.dek;
      pwRef.current = password;
      await refreshData();
    },
    [persistPeriodId, refreshData],
  );

  const unlockWithPassword = useCallback(
    async (password: string) => {
      if (!vaultMeta) {
        throw new Error('No vault found');
      }
      const unlocked = await unlockVault(vaultMeta, password);
      setDek(unlocked.dek);
      setSessionPassword(password);
      dekRef.current = unlocked.dek;
      pwRef.current = password;
      await refreshData();
      void triggerSyncNow();
    },
    [vaultMeta, refreshData, triggerSyncNow],
  );

  const updateSessionPassword = useCallback(
    (newPassword: string, newDek: CryptoKey, updatedVault: VaultMeta) => {
      setSessionPassword(newPassword);
      setDek(newDek);
      setVaultMeta(updatedVault);
      dekRef.current = newDek;
      pwRef.current = newPassword;
      // Immediately push the re-wrapped vault metadata to Cloud Sync (#53)
      void triggerSyncNow();
    },
    [triggerSyncNow],
  );

  const triggerInstallPrompt = useCallback(async () => {
    const ev = deferredInstallPrompt.current;
    if (!ev) return false;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    deferredInstallPrompt.current = null;
    setInstallPromptAvailable(false);
    return outcome === 'accepted';
  }, []);

  // Pure domain calculations
  const periodResult = useMemo(
    () =>
      calcPeriod({
        periodId: activePeriodId,
        employees: dataset.employees,
        clients: dataset.clients,
        entries: dataset.entries,
        allEntriesForSickYtd: dataset.entries,
        reimbursements: dataset.reimbursements,
        customColumns: dataset.customColumns,
        customValues: dataset.customValues,
        overrides: dataset.overrides,
        holidays: dataset.holidays,
        settings: dataset.settings,
      }),
    [activePeriodId, dataset],
  );

  const ytdByEmployee = useMemo(
    () =>
      calcYtdByEmployee({
        upToPeriodId: activePeriodId,
        employees: dataset.employees,
        clients: dataset.clients,
        entries: dataset.entries,
        reimbursements: dataset.reimbursements,
        customColumns: dataset.customColumns,
        customValues: dataset.customValues,
        overrides: dataset.overrides,
        holidays: dataset.holidays,
        settings: dataset.settings,
      }),
    [activePeriodId, dataset],
  );

  const needsOnboarding = ready && (!vaultMeta || !appMeta.onboarded);
  const unlocked = Boolean(dek && vaultMeta && appMeta.onboarded);

  const value: PayrollContextValue = {
    ready,
    unlocked,
    needsOnboarding,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    activePeriodId,
    setActivePeriodId: persistPeriodId,
    dataset,
    periodResult,
    ytdByEmployee,
    appMeta,
    syncMeta,
    syncStatus,
    autoBackupState,
    refreshAutoBackupState,
    isOnline,
    vaultMeta,
    sessionPassword,
    dek,
    installPromptAvailable,
    triggerInstallPrompt,
    completeOnboarding,
    unlockWithPassword,
    lockNow,
    refreshData,
    triggerSyncNow,
    resetSyncStatusDisabled,
    updateSessionPassword,
  };

  return <PayrollContext.Provider value={value}>{children}</PayrollContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePayroll(): PayrollContextValue {
  const ctx = useContext(PayrollContext);
  if (!ctx) {
    throw new Error('usePayroll must be used inside PayrollProvider');
  }
  return ctx;
}
