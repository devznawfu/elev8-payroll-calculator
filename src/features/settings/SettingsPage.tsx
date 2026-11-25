import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  formatHours,
  parseDollarsToCents,
  parseHoursToHundredths,
  type CmFloorMode,
  type CustomColumnKind,
  type SickYearBasis,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import {
  clearPayrollTables,
  generateId,
  loadSept2026SampleData,
  saveCustomColumn,
  saveCustomColumnsBatch,
  saveSettings,
  saveVaultMeta,
} from '../../data/repo/payrollRepo';
import { rewrapVaultPassword } from '../../data/sync/crypto';
import {
  checkStoragePersisted,
  disconnectAutoBackupDirectory,
  downloadOrShareBackup,
  pickAutoBackupDirectory,
  reconnectAutoBackupDirectory,
  requestPersistentStorage,
  restoreEncryptedBackupJson,
  supportsDirectoryAutoBackup,
  writeAutoBackupIfConnected,
  type RestoreMode,
} from '../../data/backup';
import {
  getEnvFirebaseConfig,
  signInFirebaseSync,
  signInWithGoogleSync,
  signOutFirebaseSync,
} from '../../data/sync/firestoreSync';
import { Button, IconActionButton, ToggleSwitch } from '../../ui/Components';
import { useUiFeedback } from '../../ui/UiFeedback';
import {
  CheckCircleIcon,
  ChevronDownIcon,
  CloudIcon,
  ColumnsIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  GoogleIcon,
  HardDriveIcon,
  LockIcon,
  PlusIcon,
  ShieldCheckIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
  WarningIcon,
} from '../../ui/Icons';

type SettingsSubTab = 'rules' | 'columns' | 'backup' | 'security' | 'sync';

const SUB_TABS: {
  id: SettingsSubTab;
  label: string;
  renderIcon: (cls: string) => ReactNode;
}[] = [
  { id: 'rules', label: 'Pay Rules', renderIcon: (c) => <SlidersIcon className={c} /> },
  { id: 'columns', label: 'Custom Columns', renderIcon: (c) => <ColumnsIcon className={c} /> },
  { id: 'backup', label: 'Backup & Data', renderIcon: (c) => <HardDriveIcon className={c} /> },
  { id: 'security', label: 'Security', renderIcon: (c) => <ShieldCheckIcon className={c} /> },
  { id: 'sync', label: 'Cloud Sync', renderIcon: (c) => <CloudIcon className={c} /> },
];

const COMPACT_INPUT =
  'h-9 w-full rounded-sm border border-border bg-bg px-2.5 text-xs text-text placeholder:text-muted/45 focus:border-accent-text focus:outline-none transition-colors';

export function SettingsPage() {
  const {
    dataset,
    appMeta,
    syncMeta,
    syncStatus,
    autoBackupState,
    refreshAutoBackupState,
    vaultMeta,
    sessionPassword,
    lockNow,
    refreshData,
    triggerSyncNow,
    resetSyncStatusDisabled,
    updateSessionPassword,
    setActivePeriodId,
    setActiveTab,
  } = usePayroll();
  const { confirmDialog, showToast } = useUiFeedback();

  const { settings } = dataset;
  const [subTab, setSubTab] = useState<SettingsSubTab>('rules');

  // Pay rules draft (re-synced when dataset.settings updates remotely or on restore #44)
  const [otThreshold, setOtThreshold] = useState(formatHours(settings.otThresholdHundredths));
  const [otMult, setOtMult] = useState(String(settings.otMultiplierNum / settings.otMultiplierDen));
  const [holMult, setHolMult] = useState(
    String(settings.holidayMultiplierNum / settings.holidayMultiplierDen),
  );
  const [holCountsOt, setHolCountsOt] = useState(settings.holidayCountsTowardOt);
  const [trainCountsOt, setTrainCountsOt] = useState(settings.trainingCountsTowardOt);
  const [sickCap, setSickCap] = useState(formatHours(settings.sickCapHundredths));
  const [sickBasis, setSickBasis] = useState<SickYearBasis>(settings.sickYearBasis);
  const [sickCmEligible, setSickCmEligible] = useState(settings.sickCaseManagersEligible);
  const [cmFloor, setCmFloor] = useState((settings.cmMonthlyFloorCents / 100).toFixed(2));
  const [cmFloorMode, setCmFloorMode] = useState<CmFloorMode>(settings.cmFloorMode);
  const [softWarningsEnabled, setSoftWarningsEnabled] = useState(
    settings.softWarningsEnabled !== false,
  );
  const [highPeriodRegular, setHighPeriodRegular] = useState(
    formatHours(settings.highPeriodHoursRegularH ?? 12000),
  );
  const [highOtHours, setHighOtHours] = useState(formatHours(settings.highOtHoursH ?? 2500));
  const [rulesMsg, setRulesMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingRules, setSavingRules] = useState(false);

  useEffect(() => {
    setOtThreshold(formatHours(settings.otThresholdHundredths));
    setOtMult(String(settings.otMultiplierNum / settings.otMultiplierDen));
    setHolMult(String(settings.holidayMultiplierNum / settings.holidayMultiplierDen));
    setHolCountsOt(settings.holidayCountsTowardOt);
    setTrainCountsOt(settings.trainingCountsTowardOt);
    setSickCap(formatHours(settings.sickCapHundredths));
    setSickBasis(settings.sickYearBasis);
    setSickCmEligible(settings.sickCaseManagersEligible);
    setCmFloor((settings.cmMonthlyFloorCents / 100).toFixed(2));
    setCmFloorMode(settings.cmFloorMode);
    setSoftWarningsEnabled(settings.softWarningsEnabled !== false);
    setHighPeriodRegular(formatHours(settings.highPeriodHoursRegularH ?? 12000));
    setHighOtHours(formatHours(settings.highOtHoursH ?? 2500));
  }, [settings]);

  // Custom columns draft
  const [newColLabel, setNewColLabel] = useState('');
  const [newColKind, setNewColKind] = useState<CustomColumnKind>('earning');
  const [addingCol, setAddingCol] = useState(false);
  const [colError, setColError] = useState<string | null>(null);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColLabel, setEditingColLabel] = useState('');
  const [editingColKind, setEditingColKind] = useState<CustomColumnKind>('earning');

  // Password change
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showSecPw, setShowSecPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Backup / Restore
  const [backupPw, setBackupPw] = useState(sessionPassword ?? '');
  const [showBackupPw, setShowBackupPw] = useState(false);
  const [restorePw, setRestorePw] = useState('');
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [persisted, setPersisted] = useState<boolean>(Boolean(appMeta.storagePersisted));
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const isIosNonStandalone =
    typeof navigator !== 'undefined' &&
    /iPhone|iPad|iPod/i.test(navigator.userAgent) &&
    !(
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );

  // Firebase Sync
  const envFb = getEnvFirebaseConfig();
  const [fbApiKey, setFbApiKey] = useState(syncMeta.firebaseConfig?.apiKey ?? envFb?.apiKey ?? '');
  const [fbAuthDomain, setFbAuthDomain] = useState(
    syncMeta.firebaseConfig?.authDomain ?? envFb?.authDomain ?? '',
  );
  const [fbProjectId, setFbProjectId] = useState(
    syncMeta.firebaseConfig?.projectId ?? envFb?.projectId ?? '',
  );
  const [fbAppId, setFbAppId] = useState(syncMeta.firebaseConfig?.appId ?? envFb?.appId ?? '');
  const [fbEmail, setFbEmail] = useState(syncMeta.email ?? '');
  const [fbPassword, setFbPassword] = useState('');
  const [fbMsg, setFbMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fbBusy, setFbBusy] = useState(false);
  const [showAdvancedSync, setShowAdvancedSync] = useState(false);

  useEffect(() => {
    void checkStoragePersisted().then(setPersisted);
    void refreshAutoBackupState();
  }, [refreshAutoBackupState]);

  const handleSavePayRules = async (e: FormEvent) => {
    e.preventDefault();
    if (savingRules) return;
    const otH = parseHoursToHundredths(otThreshold);
    const sCap = parseHoursToHundredths(sickCap);
    const floorCents = parseDollarsToCents(cmFloor, false);
    const otMultNum = Math.round(Number.parseFloat(otMult) * 100);
    const holMultNum = Math.round(Number.parseFloat(holMult) * 100);
    const highPeriodH = parseHoursToHundredths(highPeriodRegular);
    const highOtH = parseHoursToHundredths(highOtHours);
    if (
      otH === null ||
      sCap === null ||
      floorCents === null ||
      !Number.isFinite(otMultNum) ||
      !Number.isFinite(holMultNum) ||
      otMultNum <= 0 ||
      holMultNum <= 0 ||
      (softWarningsEnabled && (highPeriodH === null || highOtH === null))
    ) {
      setRulesMsg({
        ok: false,
        text: 'Enter valid positive numbers (multipliers must be > 0).',
      });
      return;
    }

    setSavingRules(true);
    try {
      await saveSettings({
        ...settings,
        otThresholdHundredths: otH,
        otMultiplierNum: otMultNum,
        otMultiplierDen: 100,
        holidayMultiplierNum: holMultNum,
        holidayMultiplierDen: 100,
        holidayCountsTowardOt: holCountsOt,
        trainingCountsTowardOt: trainCountsOt,
        sickCapHundredths: sCap,
        sickYearBasis: sickBasis,
        sickCaseManagersEligible: sickCmEligible,
        cmMonthlyFloorCents: floorCents,
        cmFloorMode,
        softWarningsEnabled,
        highPeriodHoursRegularH: highPeriodH ?? settings.highPeriodHoursRegularH ?? 12000,
        highOtHoursH: highOtH ?? settings.highOtHoursH ?? 2500,
      });
      setRulesMsg({ ok: true, text: 'Pay rules saved.' });
      showToast('Pay rules saved');
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddCustomColumn = async (e: FormEvent) => {
    e.preventDefault();
    setColError(null);
    const trimmed = newColLabel.trim();
    if (addingCol || !trimmed) return;
    if (
      dataset.customColumns.some(
        (c) => !c.deleted && c.label.trim().toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      setColError(`Custom column "${trimmed}" already exists.`);
      return;
    }
    setAddingCol(true);
    try {
      await saveCustomColumn({
        id: generateId('ccol'),
        label: trimmed,
        kind: newColKind,
        active: true,
        order: dataset.customColumns.length,
        updatedAt: Date.now(),
        deleted: false,
      });
      setNewColLabel('');
    } finally {
      setAddingCol(false);
    }
  };

  const handleSaveEditCustomColumn = async (col: (typeof dataset.customColumns)[number]) => {
    setColError(null);
    const trimmed = editingColLabel.trim();
    if (!trimmed) {
      setColError('Column label cannot be blank.');
      return;
    }
    if (
      dataset.customColumns.some(
        (c) =>
          !c.deleted && c.id !== col.id && c.label.trim().toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      setColError(`Custom column "${trimmed}" already exists.`);
      return;
    }
    await saveCustomColumn({
      ...col,
      label: trimmed,
      kind: editingColKind,
      updatedAt: Date.now(),
    });
    setEditingColId(null);
  };

  const handleDeleteCustomColumn = async (col: (typeof dataset.customColumns)[number]) => {
    const usedCount = dataset.customValues.filter(
      (v) => !v.deleted && v.columnId === col.id && v.cents !== 0,
    ).length;
    const msg =
      usedCount > 0
        ? `"${col.label}" has ${usedCount} logged value(s) in payroll history. Deleting it will remove those amounts from calculations — use Hide instead to keep history. Delete anyway?`
        : `Delete custom column "${col.label}"?`;
    const ok = await confirmDialog({
      title: `Delete "${col.label}"?`,
      message: msg,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    await saveCustomColumn({ ...col, active: false, deleted: true, updatedAt: Date.now() });
    showToast(`Deleted "${col.label}"`, 'info');
  };

  const handleMoveCustomColumn = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= customCols.length) return;
    const reordered = [...customCols];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved!);
    await saveCustomColumnsBatch(reordered.map((c, i) => ({ ...c, order: i })));
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (!vaultMeta) return;
    if (newPw.length < 6) {
      setPwMsg({ ok: false, text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPw !== confirmPw) {
      setPwMsg({ ok: false, text: 'New passwords do not match.' });
      return;
    }
    try {
      const { vault, unlocked } = await rewrapVaultPassword(vaultMeta, currPw, newPw);
      await saveVaultMeta(vault);
      updateSessionPassword(newPw, unlocked.dek, vault);
      setCurrPw('');
      setNewPw('');
      setConfirmPw('');
      setBackupPw(newPw);
      setPwMsg({ ok: true, text: 'Password updated cleanly.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Password change failed' });
    }
  };

  const handleExportBackup = async () => {
    setBackupMsg(null);
    const pw = backupPw || sessionPassword;
    if (!pw) {
      setBackupMsg({ ok: false, text: 'Enter a password to encrypt the backup file.' });
      return;
    }
    try {
      const method = await downloadOrShareBackup(pw);
      if (method === 'cancelled') return;
      await refreshData();
      setBackupMsg({
        ok: true,
        text: method === 'shared' ? 'Encrypted backup shared.' : 'Encrypted .elev8backup saved.',
      });
      showToast(method === 'shared' ? 'Encrypted backup shared' : 'Encrypted backup saved');
    } catch (err) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : 'Backup failed' });
    }
  };

  const handleConnectAutoBackupFolder = async () => {
    setBackupMsg(null);
    try {
      const folderName = autoBackupState.needsReconnectFolder
        ? await reconnectAutoBackupDirectory()
        : await pickAutoBackupDirectory();
      await refreshAutoBackupState();
      if (sessionPassword) {
        const res = await writeAutoBackupIfConnected(sessionPassword);
        if (!res.ok && res.error) {
          setBackupMsg({ ok: false, text: res.error });
          return;
        }
      }
      await refreshData();
      setBackupMsg({
        ok: true,
        text: `Auto-backup active in "${folderName}".`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setBackupMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Folder picker cancelled',
      });
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setBackupMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const pw = restorePw || sessionPassword;
    if (!pw) {
      setBackupMsg({ ok: false, text: 'Enter the backup password before selecting the file.' });
      e.target.value = '';
      return;
    }
    if (restoreMode === 'replace') {
      const ok = await confirmDialog({
        title: 'Roll back all payroll data?',
        message:
          'Replace & roll back ALL current payroll data with the contents of this backup file? Newer changes made after this backup will be overwritten.',
        confirmLabel: 'Roll Back',
        tone: 'danger',
      });
      if (!ok) {
        e.target.value = '';
        return;
      }
    }
    try {
      const text = await file.text();
      const { mergedCount } = await restoreEncryptedBackupJson(text, pw, restoreMode);
      await refreshData();
      setBackupMsg({
        ok: true,
        text:
          restoreMode === 'replace'
            ? `Rolled back cleanly (${mergedCount} records restored).`
            : `Restored cleanly (${mergedCount} newer records merged).`,
      });
    } catch (err) {
      setBackupMsg({ ok: false, text: err instanceof Error ? err.message : 'Restore failed' });
    } finally {
      e.target.value = '';
    }
  };

  const handleGoogleSyncSignIn = async () => {
    setFbMsg(null);
    const config =
      fbApiKey && fbAuthDomain && fbProjectId && fbAppId
        ? {
            apiKey: fbApiKey.trim(),
            authDomain: fbAuthDomain.trim(),
            projectId: fbProjectId.trim(),
            appId: fbAppId.trim(),
          }
        : envFb;

    if (!config) {
      setShowAdvancedSync(true);
      setFbMsg({
        ok: false,
        text: 'Cloud Sync activates automatically once deployed with Firebase config, or paste a Firebase config under Advanced below.',
      });
      return;
    }

    setFbBusy(true);
    try {
      const res = await signInWithGoogleSync(config);
      if ('redirected' in res) return;
      await refreshData();
      const syncRes = await triggerSyncNow();
      if (syncRes.kind === 'error') {
        setFbMsg({
          ok: false,
          text: syncRes.errorMessage ?? 'Signed in, but initial sync encountered an error.',
        });
      } else {
        setFbMsg({
          ok: true,
          text: `Connected with Google${res.email ? ` (${res.email})` : ''}.`,
        });
      }
    } catch (err) {
      setFbMsg({ ok: false, text: err instanceof Error ? err.message : 'Google sign-in failed' });
    } finally {
      setFbBusy(false);
    }
  };

  const handleFirebaseSignIn = async (createAccount: boolean) => {
    setFbMsg(null);
    if (!fbApiKey || !fbAuthDomain || !fbProjectId || !fbAppId || !fbEmail || !fbPassword) {
      setFbMsg({ ok: false, text: 'Fill in Firebase config, email, and password.' });
      return;
    }
    try {
      await signInFirebaseSync(
        {
          apiKey: fbApiKey.trim(),
          authDomain: fbAuthDomain.trim(),
          projectId: fbProjectId.trim(),
          appId: fbAppId.trim(),
        },
        fbEmail.trim(),
        fbPassword,
        createAccount,
      );
      await refreshData();
      const syncRes = await triggerSyncNow();
      setFbPassword('');
      if (syncRes.kind === 'error') {
        setFbMsg({ ok: false, text: syncRes.errorMessage ?? 'Initial sync failed.' });
      } else {
        setFbMsg({ ok: true, text: 'Connected to encrypted cloud sync.' });
      }
    } catch (err) {
      setFbMsg({ ok: false, text: err instanceof Error ? err.message : 'Firebase auth failed' });
    }
  };

  const customCols = dataset.customColumns
    .filter((c) => !c.deleted)
    .sort((a, b) => a.order - b.order);

  const activeMeta = SUB_TABS.find((t) => t.id === subTab)!;

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Unified Editorial Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
            Settings
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            {activeMeta.label} · Configure payroll rules, backups, security, and cloud sync.
          </p>
        </div>

        <nav
          aria-label="Settings sections"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-md border border-border/80 bg-surface-2 p-1 text-xs"
        >
          {SUB_TABS.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                data-active={active ? 'true' : 'false'}
                aria-label={t.label}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm px-2.5 font-medium transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'bg-accent-soft text-accent-text font-semibold'
                    : 'text-muted hover:bg-surface hover:text-text'
                }`}
              >
                {t.renderIcon('h-3.5 w-3.5 shrink-0')}
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div key={subTab} className="tab-enter">
        {/* 1. Pay Rules — Grouped Hairline Sections + Sleek Toggle Switches */}
        {subTab === 'rules' && (
          <form
            onSubmit={handleSavePayRules}
            className="rounded border border-border bg-surface-2 divide-y divide-border/50 overflow-hidden shadow-lg"
          >
            {/* Overtime & Holiday Multipliers */}
            <div className="p-4 space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-accent-text">
                Overtime &amp; Holiday Rates
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-ot">
                    OT Threshold (hrs / kinsenas)
                  </label>
                  <input
                    id="set-ot"
                    inputMode="decimal"
                    value={otThreshold}
                    onChange={(e) => setOtThreshold(e.target.value)}
                    className={`${COMPACT_INPUT} font-num`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-ot-mult">
                    OT Multiplier (×)
                  </label>
                  <input
                    id="set-ot-mult"
                    inputMode="decimal"
                    value={otMult}
                    onChange={(e) => setOtMult(e.target.value)}
                    className={`${COMPACT_INPUT} font-num`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-hol-mult">
                    Holiday Multiplier (×)
                  </label>
                  <input
                    id="set-hol-mult"
                    inputMode="decimal"
                    value={holMult}
                    onChange={(e) => setHolMult(e.target.value)}
                    className={`${COMPACT_INPUT} font-num`}
                  />
                </div>
              </div>
            </div>

            {/* Sick Leave & Case Manager Floor */}
            <div className="p-4 space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-badge-fg">
                Sick Leave &amp; Case Manager Floor
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-sick-cap">
                    Annual Sick Cap (hrs)
                  </label>
                  <input
                    id="set-sick-cap"
                    inputMode="decimal"
                    value={sickCap}
                    onChange={(e) => setSickCap(e.target.value)}
                    className={`${COMPACT_INPUT} font-num`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-sick-basis">
                    Sick Year Reset
                  </label>
                  <select
                    id="set-sick-basis"
                    value={sickBasis}
                    onChange={(e) => setSickBasis(e.target.value as SickYearBasis)}
                    className={COMPACT_INPUT}
                  >
                    <option value="calendar">Calendar Year (Jan–Dec)</option>
                    <option value="hire_anniversary">Hire Anniversary</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted" htmlFor="set-cm-floor">
                    CM Monthly Floor ($)
                  </label>
                  <input
                    id="set-cm-floor"
                    inputMode="decimal"
                    value={cmFloor}
                    onChange={(e) => setCmFloor(e.target.value)}
                    className={`${COMPACT_INPUT} font-num`}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted" htmlFor="set-cm-mode">
                  Case Manager Top-Up Timing
                </label>
                <select
                  id="set-cm-mode"
                  value={cmFloorMode}
                  onChange={(e) => setCmFloorMode(e.target.value as CmFloorMode)}
                  className={COMPACT_INPUT}
                >
                  <option value="monthly">Monthly — auto top-up on Period B (16–end)</option>
                  <option value="per_period">Per Kinsenas (half monthly floor each period)</option>
                  <option value="off">Disabled</option>
                </select>
              </div>
            </div>

            {/* Sleek Behavior Switches */}
            <div className="px-3 py-2.5 space-y-0.5">
              <ToggleSwitch
                checked={holCountsOt}
                onChange={setHolCountsOt}
                label="Holiday hours count toward OT threshold"
              />
              <ToggleSwitch
                checked={trainCountsOt}
                onChange={setTrainCountsOt}
                label="Training hours count toward OT threshold"
              />
              <ToggleSwitch
                checked={sickCmEligible}
                onChange={setSickCmEligible}
                label="Case Managers eligible for paid sick leave"
              />
              <ToggleSwitch
                checked={softWarningsEnabled}
                onChange={setSoftWarningsEnabled}
                label="Gentle heads-ups for high hours & OT"
                description="Hard typo/math errors (>24h/day, $0 rate) always stay active"
              />
              {softWarningsEnabled && (
                <div className="grid gap-3 px-2 pt-1.5 pb-1 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-muted" htmlFor="set-soft-period">
                      Soft Check: High Period Hours (DSP)
                    </label>
                    <input
                      id="set-soft-period"
                      inputMode="decimal"
                      value={highPeriodRegular}
                      onChange={(e) => setHighPeriodRegular(e.target.value)}
                      className={`${COMPACT_INPUT} font-num`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted" htmlFor="set-soft-ot">
                      Soft Check: High OT Hours
                    </label>
                    <input
                      id="set-soft-ot"
                      inputMode="decimal"
                      value={highOtHours}
                      onChange={(e) => setHighOtHours(e.target.value)}
                      className={`${COMPACT_INPUT} font-num`}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Save Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-surface/60 px-4 py-2.5">
              <div className="min-w-0">
                {rulesMsg ? (
                  <span
                    className={`text-xs font-medium ${rulesMsg.ok ? 'text-success' : 'text-danger'}`}
                  >
                    {rulesMsg.text}
                  </span>
                ) : (
                  <span className="text-[11px] text-muted">
                    Applies to live calculations across open periods — export .xlsx before changing
                    annual rules.
                  </span>
                )}
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={savingRules}
                className="min-h-[36px] shrink-0"
              >
                {savingRules ? 'Saving…' : 'Save Pay Rules'}
              </Button>
            </div>
          </form>
        )}

        {/* 2. Custom Columns */}
        {subTab === 'columns' && (
          <div className="space-y-3">
            <div className="telemetry-strip rounded border border-border px-3 py-2.5">
              <form onSubmit={handleAddCustomColumn} className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="Custom column label"
                  value={newColLabel}
                  onChange={(e) => setNewColLabel(e.target.value)}
                  placeholder="Column label (e.g. Bonus, On-Call Stipend, Advance)"
                  className={`${COMPACT_INPUT} min-w-[200px] flex-1`}
                />
                <div className="inline-flex h-9 items-center rounded-sm border border-border bg-bg p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setNewColKind('earning')}
                    className={`h-full rounded-sm px-2.5 font-semibold transition-colors cursor-pointer ${
                      newColKind === 'earning'
                        ? 'bg-accent-soft text-accent-text'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    + Earning
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewColKind('deduction')}
                    className={`h-full rounded-sm px-2.5 font-semibold transition-colors cursor-pointer ${
                      newColKind === 'deduction'
                        ? 'bg-danger-bg text-danger'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    − Deduction
                  </button>
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={addingCol}
                  className="min-h-[36px]"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  <span>Add</span>
                </Button>
              </form>
              {colError && (
                <div className="mt-2 flex items-center gap-2 rounded-sm bg-danger-bg px-2.5 py-1.5 text-xs text-danger">
                  <WarningIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>{colError}</span>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded border border-border bg-surface-2 shadow-lg">
              {customCols.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted">
                  No custom columns yet. Add bonuses, stipends, or deductions above.
                </div>
              ) : (
                <div className="divide-y divide-border/40">
                  {customCols.map((col, idx) => {
                    const isEditing = editingColId === col.id;
                    return (
                      <div
                        key={col.id}
                        className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-accent-soft/20 ${
                          !col.active ? 'opacity-55' : ''
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-2 flex-1">
                            <input
                              value={editingColLabel}
                              onChange={(e) => setEditingColLabel(e.target.value)}
                              aria-label="Edit column label"
                              className={`${COMPACT_INPUT} max-w-[200px]`}
                            />
                            <div className="inline-flex h-9 items-center rounded-sm border border-border bg-bg p-0.5 text-xs">
                              <button
                                type="button"
                                onClick={() => setEditingColKind('earning')}
                                className={`h-full rounded-sm px-2 font-semibold cursor-pointer ${
                                  editingColKind === 'earning'
                                    ? 'bg-accent-soft text-accent-text'
                                    : 'text-muted'
                                }`}
                              >
                                + Earning
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingColKind('deduction')}
                                className={`h-full rounded-sm px-2 font-semibold cursor-pointer ${
                                  editingColKind === 'deduction'
                                    ? 'bg-danger-bg text-danger'
                                    : 'text-muted'
                                }`}
                              >
                                − Deduction
                              </button>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              className="min-h-[34px]"
                              onClick={() => void handleSaveEditCustomColumn(col)}
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="min-h-[34px]"
                              onClick={() => setEditingColId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2.5">
                              <span className="font-medium text-text">{col.label}</span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  col.kind === 'earning'
                                    ? 'border-accent-text/30 bg-accent-soft/70 text-accent-text'
                                    : 'border-danger/35 bg-danger-bg/60 text-danger'
                                }`}
                              >
                                {col.kind === 'earning' ? '+ Earning' : '− Deduction'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {customCols.length > 1 && (
                                <div className="inline-flex items-center gap-0.5 mr-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => void handleMoveCustomColumn(idx, -1)}
                                    aria-label={`Move ${col.label} up`}
                                    className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === customCols.length - 1}
                                    onClick={() => void handleMoveCustomColumn(idx, 1)}
                                    aria-label={`Move ${col.label} down`}
                                    className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                                  >
                                    ↓
                                  </button>
                                </div>
                              )}
                              <IconActionButton
                                icon={<EditIcon className="h-3.5 w-3.5" />}
                                label="Edit"
                                tone="accent"
                                onClick={() => {
                                  setEditingColId(col.id);
                                  setEditingColLabel(col.label);
                                  setEditingColKind(col.kind);
                                  setColError(null);
                                }}
                              />
                              <IconActionButton
                                icon={
                                  col.active ? (
                                    <EyeIcon className="h-3.5 w-3.5" />
                                  ) : (
                                    <EyeOffIcon className="h-3.5 w-3.5" />
                                  )
                                }
                                label={col.active ? 'Hide' : 'Show'}
                                tone={col.active ? 'neutral' : 'warning'}
                                onClick={() =>
                                  void saveCustomColumn({
                                    ...col,
                                    active: !col.active,
                                    updatedAt: Date.now(),
                                  })
                                }
                              />
                              <IconActionButton
                                icon={<TrashIcon className="h-3.5 w-3.5" />}
                                label="Delete"
                                tone="danger"
                                onClick={() => void handleDeleteCustomColumn(col)}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. Backup & Data — Color-Intuitive Export (Teal), Restore (Amber), Reset (Red) */}
        {subTab === 'backup' && (
          <div className="space-y-3">
            {/* Storage & Auto-Backup Health Strip */}
            <div className="telemetry-strip rounded border border-border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              {persisted ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-success">
                  <CheckCircleIcon className="h-4 w-4" />
                  Persistent local storage active
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-[32px]"
                  onClick={async () => setPersisted(await requestPersistentStorage())}
                >
                  Enable Persistent Storage
                </Button>
              )}

              {supportsDirectoryAutoBackup() && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleConnectAutoBackupFolder}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      autoBackupState.connectedFolder
                        ? 'border-success/40 bg-success/10 text-success'
                        : autoBackupState.needsReconnectFolder
                          ? 'border-badge-fg/50 bg-badge-bg/40 text-badge-fg hover:bg-badge-bg/70'
                          : 'border-border bg-surface text-text hover:border-accent-text/50'
                    }`}
                  >
                    <FolderIcon className="h-3.5 w-3.5" />
                    <span>
                      {autoBackupState.connectedFolder
                        ? `Auto-Backup: ${autoBackupState.connectedFolder}`
                        : autoBackupState.needsReconnectFolder
                          ? `Reconnect: ${autoBackupState.needsReconnectFolder}`
                          : 'Link Auto-Backup Folder'}
                    </span>
                  </button>
                  {(autoBackupState.connectedFolder || autoBackupState.needsReconnectFolder) && (
                    <IconActionButton
                      icon={<TrashIcon className="h-3.5 w-3.5" />}
                      label="Unlink"
                      tone="danger"
                      onClick={async () => {
                        await disconnectAutoBackupDirectory();
                        await refreshAutoBackupState();
                        await refreshData();
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            {isIosNonStandalone && (
              <div className="flex items-start gap-2 rounded border border-badge-fg/35 bg-badge-bg/30 px-3 py-2 text-xs text-badge-fg">
                <WarningIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Tip for iPhone Safari: Tap <strong>Share → Add to Home Screen</strong> or enable
                  Cloud Sync so iOS never clears browser data after 7 days of inactivity.
                </span>
              </div>
            )}

            {autoBackupState.lastError && (
              <div className="flex items-center gap-2 rounded border border-danger/40 bg-danger-bg px-3 py-2 text-xs text-danger">
                <WarningIcon className="h-4 w-4 shrink-0" />
                <span>Auto-backup error: {autoBackupState.lastError}</span>
              </div>
            )}

            {/* Export (Teal) + Restore (Amber) Side-by-Side */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded border border-accent/35 bg-surface-2 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-accent-text">
                  <DownloadIcon className="h-4 w-4" />
                  <span>Save Encrypted Backup</span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type={showBackupPw ? 'text' : 'password'}
                    aria-label="Backup encryption password"
                    value={backupPw}
                    onChange={(e) => setBackupPw(e.target.value)}
                    placeholder="Backup password"
                    className={`${COMPACT_INPUT} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowBackupPw((s) => !s)}
                    aria-label={showBackupPw ? 'Hide backup password' : 'Show backup password'}
                    className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:text-text cursor-pointer"
                  >
                    {showBackupPw ? (
                      <EyeOffIcon className="h-3.5 w-3.5" />
                    ) : (
                      <EyeIcon className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                {sessionPassword && backupPw && backupPw !== sessionPassword && (
                  <div className="text-[11px] text-badge-fg">
                    Uses a custom password different from your vault login — remember it to restore.
                  </div>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="w-full min-h-[36px]"
                  onClick={handleExportBackup}
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  <span>Save Backup</span>
                </Button>
              </div>

              <div className="rounded border border-badge-fg/30 bg-surface-2 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-badge-fg">
                    <UploadIcon className="h-4 w-4" />
                    <span>Restore Backup</span>
                  </div>
                  <div className="inline-flex h-7 items-center rounded-sm border border-border bg-bg p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setRestoreMode('merge')}
                      className={`h-full rounded-sm px-2 font-semibold transition-colors cursor-pointer ${
                        restoreMode === 'merge'
                          ? 'bg-accent-soft text-accent-text'
                          : 'text-muted hover:text-text'
                      }`}
                    >
                      Merge
                    </button>
                    <button
                      type="button"
                      onClick={() => setRestoreMode('replace')}
                      className={`h-full rounded-sm px-2 font-semibold transition-colors cursor-pointer ${
                        restoreMode === 'replace'
                          ? 'bg-danger-bg text-danger'
                          : 'text-muted hover:text-text'
                      }`}
                    >
                      Roll Back
                    </button>
                  </div>
                </div>
                <input
                  type="password"
                  aria-label="Restore backup password"
                  value={restorePw}
                  onChange={(e) => setRestorePw(e.target.value)}
                  placeholder="Password (blank = current)"
                  className={COMPACT_INPUT}
                />
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".elev8backup,application/json"
                  onChange={handleRestoreFile}
                  className="hidden"
                  data-testid="restore-file-input"
                />
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-badge-fg/40 bg-badge-bg/40 px-3 text-xs font-semibold text-badge-fg transition-colors hover:bg-badge-bg/70 cursor-pointer"
                >
                  <UploadIcon className="h-3.5 w-3.5" />
                  <span>
                    {restoreMode === 'replace'
                      ? 'Roll Back from .elev8backup'
                      : 'Merge .elev8backup'}
                  </span>
                </button>
              </div>
            </div>

            {backupMsg && (
              <div
                className={`flex items-center gap-2 rounded border px-3 py-2 text-xs ${
                  backupMsg.ok
                    ? 'border-success/40 bg-success/10 text-success'
                    : 'border-danger/40 bg-danger-bg text-danger'
                }`}
              >
                {backupMsg.ok ? (
                  <CheckCircleIcon className="h-4 w-4 shrink-0" />
                ) : (
                  <WarningIcon className="h-4 w-4 shrink-0" />
                )}
                <span>{backupMsg.text}</span>
              </div>
            )}

            {/* Compact Sample & Danger Zone */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded border border-danger/25 bg-danger-bg/15 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-text">Sample Fixture &amp; Reset</div>
                <div className="text-[11px] text-muted">
                  Load Sept 2026 sample ($30,079.93) or wipe local data.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-[34px] text-xs"
                  onClick={async () => {
                    const hasRealData =
                      dataset.employees.some((e) => !e.deleted) ||
                      dataset.entries.some((e) => !e.deleted);
                    if (hasRealData) {
                      const ok = await confirmDialog({
                        title: 'Load September 2026 sample?',
                        message:
                          'Load September 2026 sample data into your vault? This will add 8 sample employees and reset Pay Rules to default.',
                        confirmLabel: 'Load Sample',
                      });
                      if (!ok) return;
                    }
                    await loadSept2026SampleData();
                    setActivePeriodId('2026-09-A');
                    setActiveTab('payroll');
                    showToast('Loaded September 2026 sample');
                  }}
                >
                  Load Sept 2026
                </Button>
                <IconActionButton
                  icon={<TrashIcon className="h-3.5 w-3.5" />}
                  label="Clear All Data"
                  tone="danger"
                  expanded
                  className="h-[34px] px-2.5"
                  onClick={async () => {
                    const msg = syncMeta.enabled
                      ? 'Clear ALL payroll entries, employees, clients, and holidays on this device AND in Cloud Sync?'
                      : 'Clear all local payroll entries, employees, clients, and holidays?';
                    const ok = await confirmDialog({
                      title: 'Clear all payroll data?',
                      message: msg,
                      confirmLabel: 'Clear All Data',
                      tone: 'danger',
                    });
                    if (ok) {
                      await clearPayrollTables();
                      if (syncMeta.enabled) {
                        void triggerSyncNow();
                      }
                      showToast('Cleared all payroll data', 'info');
                    }
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* 4. Security */}
        {subTab === 'security' && (
          <form
            onSubmit={handleChangePassword}
            className="rounded border border-border bg-surface-2 divide-y divide-border/50 overflow-hidden shadow-lg"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded bg-success/10 text-success border border-success/30">
                  <ShieldCheckIcon className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-text">AES-GCM 256 Local Vault</div>
                  <div className="text-[11px] text-muted">
                    PBKDF2 310,000 iterations · Auto-locks after 15 min idle
                  </div>
                </div>
              </div>
              <IconActionButton
                icon={<LockIcon className="h-3.5 w-3.5" />}
                label="Lock Now"
                tone="warning"
                expanded
                onClick={lockNow}
              />
            </div>

            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
                  Change Vault Password
                </div>
                <button
                  type="button"
                  onClick={() => setShowSecPw((s) => !s)}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-text cursor-pointer"
                >
                  {showSecPw ? (
                    <EyeOffIcon className="h-3.5 w-3.5" />
                  ) : (
                    <EyeIcon className="h-3.5 w-3.5" />
                  )}
                  <span>{showSecPw ? 'Hide' : 'Show'}</span>
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <input
                  type={showSecPw ? 'text' : 'password'}
                  value={currPw}
                  onChange={(e) => setCurrPw(e.target.value)}
                  placeholder="Current password"
                  required
                  className={COMPACT_INPUT}
                />
                <input
                  type={showSecPw ? 'text' : 'password'}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="New password (min 6)"
                  required
                  className={COMPACT_INPUT}
                />
                <input
                  type={showSecPw ? 'text' : 'password'}
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  placeholder="Confirm new password"
                  required
                  className={COMPACT_INPUT}
                />
              </div>
              <p className="text-[11px] text-muted">
                Note: Older <span className="font-num">.elev8backup</span> files created earlier
                still decrypt with the password active when they were saved.
              </p>
            </div>

            <div className="flex items-center justify-between bg-surface/60 px-4 py-2.5">
              <span className={`text-xs font-medium ${pwMsg?.ok ? 'text-success' : 'text-danger'}`}>
                {pwMsg?.text ?? ''}
              </span>
              <Button type="submit" size="sm" variant="primary" className="min-h-[36px]">
                Update Password
              </Button>
            </div>
          </form>
        )}

        {/* 5. Cloud Sync — One-Tap Continue with Google + Collapsible Advanced */}
        {subTab === 'sync' && (
          <div className="rounded border border-border bg-surface-2 divide-y divide-border/50 overflow-hidden shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span
                  className={`grid h-8 w-8 place-items-center rounded border ${
                    syncMeta.enabled
                      ? 'border-success/35 bg-success/10 text-success'
                      : 'border-border bg-surface text-muted'
                  }`}
                >
                  <CloudIcon className="h-4 w-4" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-text">Encrypted Cloud Sync</span>
                    <span
                      className={`font-num rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        syncMeta.enabled
                          ? 'bg-success/15 text-success'
                          : 'bg-surface text-muted border border-border'
                      }`}
                    >
                      {syncMeta.enabled ? (syncMeta.email ?? syncStatus.kind) : 'Local only'}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted">
                    Sync Windows laptop &amp; iPhone · AES-256 encrypted before upload
                  </div>
                </div>
              </div>

              {syncMeta.enabled && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    className="min-h-[34px]"
                    onClick={() => void triggerSyncNow()}
                  >
                    <CloudIcon className="h-3.5 w-3.5" />
                    <span>Sync Now</span>
                  </Button>
                  <IconActionButton
                    icon={<TrashIcon className="h-3.5 w-3.5" />}
                    label="Disconnect"
                    tone="danger"
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: 'Disconnect Cloud Sync?',
                        message:
                          'Disconnect Cloud Sync on this device? Your local payroll data stays safely on this device.',
                        confirmLabel: 'Disconnect',
                        tone: 'danger',
                      });
                      if (!ok) return;
                      await signOutFirebaseSync();
                      resetSyncStatusDisabled();
                      setFbMsg(null);
                      await refreshData();
                      showToast('Disconnected Cloud Sync', 'info');
                    }}
                  />
                </div>
              )}
            </div>

            {/* Always surface live sync errors or status when Cloud Sync is enabled (#68) */}
            {syncMeta.enabled && (syncStatus.kind === 'error' || fbMsg) && (
              <div className="px-4 py-3 space-y-2">
                {syncStatus.kind === 'error' && syncStatus.errorMessage && (
                  <div className="flex items-center gap-2 rounded border border-danger/45 bg-danger-bg px-3 py-2 text-xs text-danger">
                    <WarningIcon className="h-4 w-4 shrink-0" />
                    <span>{syncStatus.errorMessage}</span>
                  </div>
                )}
                {fbMsg && syncStatus.kind !== 'error' && (
                  <div
                    className={`flex items-center gap-2 rounded border px-3 py-2 text-xs ${
                      fbMsg.ok
                        ? 'border-success/40 bg-success/10 text-success'
                        : 'border-badge-fg/35 bg-badge-bg/30 text-badge-fg'
                    }`}
                  >
                    {fbMsg.ok ? (
                      <CheckCircleIcon className="h-4 w-4 shrink-0" />
                    ) : (
                      <WarningIcon className="h-4 w-4 shrink-0" />
                    )}
                    <span>{fbMsg.text}</span>
                  </div>
                )}
              </div>
            )}

            {!syncMeta.enabled && (
              <div className="p-4 space-y-3.5">
                {/* Primary One-Tap Google Sign-In */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded border border-border/80 bg-bg/60 p-3.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-text">
                      One-tap setup with your Google account
                    </div>
                    <div className="text-[11px] text-muted">
                      Sign in on your laptop and iPhone with the same Google account — zero setup
                      keys needed. If iPhone Home Screen mode loops on Google login, sign in once in
                      Safari or use Email Sign-In under Advanced.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={fbBusy}
                    onClick={() => void handleGoogleSyncSignIn()}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2.5 rounded border border-border bg-surface px-4 text-xs font-semibold text-text shadow-sm transition-colors hover:border-accent-text/60 hover:bg-surface-2 disabled:opacity-50 cursor-pointer"
                  >
                    <GoogleIcon className="h-4 w-4 shrink-0" />
                    <span>{fbBusy ? 'Connecting…' : 'Continue with Google'}</span>
                  </button>
                </div>

                {fbMsg && (
                  <div
                    className={`flex items-center gap-2 rounded border px-3 py-2 text-xs ${
                      fbMsg.ok
                        ? 'border-success/40 bg-success/10 text-success'
                        : 'border-badge-fg/35 bg-badge-bg/30 text-badge-fg'
                    }`}
                  >
                    {fbMsg.ok ? (
                      <CheckCircleIcon className="h-4 w-4 shrink-0" />
                    ) : (
                      <WarningIcon className="h-4 w-4 shrink-0" />
                    )}
                    <span>{fbMsg.text}</span>
                  </div>
                )}

                {/* Collapsible Advanced: Custom Firebase Config & Email Sign-In */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedSync((s) => !s)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-text cursor-pointer"
                  >
                    <ChevronDownIcon
                      className={`h-3.5 w-3.5 transition-transform ${
                        showAdvancedSync ? 'rotate-180 text-accent-text' : ''
                      }`}
                    />
                    <span>Advanced: Custom Firebase config &amp; email sign-in</span>
                  </button>

                  {showAdvancedSync && (
                    <div className="mt-3 space-y-3 border-t border-border/50 pt-3">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <input
                          value={fbApiKey}
                          onChange={(e) => setFbApiKey(e.target.value)}
                          placeholder="Firebase apiKey"
                          className={`${COMPACT_INPUT} font-num`}
                        />
                        <input
                          value={fbAuthDomain}
                          onChange={(e) => setFbAuthDomain(e.target.value)}
                          placeholder="Firebase authDomain"
                          className={`${COMPACT_INPUT} font-num`}
                        />
                        <input
                          value={fbProjectId}
                          onChange={(e) => setFbProjectId(e.target.value)}
                          placeholder="Firebase projectId"
                          className={`${COMPACT_INPUT} font-num`}
                        />
                        <input
                          value={fbAppId}
                          onChange={(e) => setFbAppId(e.target.value)}
                          placeholder="Firebase appId"
                          className={`${COMPACT_INPUT} font-num`}
                        />
                        <input
                          type="email"
                          value={fbEmail}
                          onChange={(e) => setFbEmail(e.target.value)}
                          placeholder="Sync email (optional)"
                          className={COMPACT_INPUT}
                        />
                        <input
                          type="password"
                          value={fbPassword}
                          onChange={(e) => setFbPassword(e.target.value)}
                          placeholder="Sync password (optional)"
                          className={COMPACT_INPUT}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="min-h-[34px]"
                          onClick={() => handleFirebaseSignIn(true)}
                        >
                          Create Email Account
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          className="min-h-[34px]"
                          onClick={() => handleFirebaseSignIn(false)}
                        >
                          Email Sign In
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
