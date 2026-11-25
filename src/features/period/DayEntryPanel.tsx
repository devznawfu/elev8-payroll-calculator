import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  calcPeriod,
  calcRow,
  formatHours,
  formatMoney,
  formatPeriodLabel,
  formatShortDate,
  getMonthPeriods,
  getPeriodDates,
  getPeriodWageEligibleForFloor,
  parseDollarsToCents,
  parseHoursToHundredths,
  parsePeriodId,
  type Client,
  type CustomColumn,
  type CustomValue,
  type Employee,
  type Entry,
  type EntryKind,
  type ISODate,
  type OverridableField,
  type Override,
  type PeriodId,
  type Reimbursement,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import { generateId, saveDayEntryAtomic, saveSettings } from '../../data/repo/payrollRepo';
import {
  Button,
  EmployeeAvatar,
  FlagBadge,
  IconActionButton,
  MoneyText,
} from '../../ui/Components';
import {
  CarIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ConfettiIcon,
  SickThermometerIcon,
  TrainingClockIcon,
  WarningIcon,
} from '../../ui/Icons';
import { OverrideModal } from './OverrideModal';
import { useUiFeedback } from '../../ui/UiFeedback';

interface GridColumnSpec {
  key: string;
  label: string;
  kind: EntryKind;
  clientId?: string;
}

function cellKey(date: ISODate, colKey: string): string {
  return `${date}::${colKey}`;
}

type StagedOverrideAction = { action: 'set'; cents: number; note: string } | { action: 'clear' };

function isWeekendDate(iso: ISODate): boolean {
  const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
  const day = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return day === 0 || day === 6;
}

export function DayEntryPanel({
  open,
  employee,
  employees = [],
  periodId,
  onSelectEmployee,
  onClose,
}: {
  open: boolean;
  employee: Employee | null;
  employees?: readonly Employee[];
  periodId: PeriodId;
  onSelectEmployee?: (employeeId: string) => void;
  onClose: () => void;
}) {
  const { dataset } = usePayroll();
  const { confirmDialog, showToast } = useUiFeedback();

  // Include active clients PLUS any hidden/historical client that has logged entries for this
  // employee in this period so historical hours & live preview always match Payroll (#88).
  const visibleClients = useMemo<Client[]>(() => {
    const usedClientIds = new Set<string>();
    if (employee) {
      for (const e of dataset.entries) {
        if (
          !e.deleted &&
          e.periodId === periodId &&
          e.employeeId === employee.id &&
          e.kind === 'client' &&
          e.clientId &&
          e.hundredths > 0
        ) {
          usedClientIds.add(e.clientId);
        }
      }
    }
    return dataset.clients
      .filter((c) => (!c.deleted && c.active) || usedClientIds.has(c.id))
      .sort((a, b) => a.order - b.order);
  }, [dataset.clients, dataset.entries, employee, periodId]);

  const activeCustomColumns = useMemo<CustomColumn[]>(() => {
    const usedColIds = new Set<string>();
    if (employee) {
      for (const cv of dataset.customValues) {
        if (
          !cv.deleted &&
          cv.periodId === periodId &&
          cv.employeeId === employee.id &&
          cv.cents !== 0
        ) {
          usedColIds.add(cv.columnId);
        }
      }
    }
    return dataset.customColumns
      .filter((c) => (!c.deleted && c.active) || usedColIds.has(c.id))
      .sort((a, b) => a.order - b.order);
  }, [dataset.customColumns, dataset.customValues, employee, periodId]);

  const columns = useMemo<GridColumnSpec[]>(() => {
    const clientCols: GridColumnSpec[] = visibleClients.map((c) => ({
      key: `client:${c.id}`,
      label: c.active && !c.deleted ? c.code : `${c.code} (hist)`,
      kind: 'client',
      clientId: c.id,
    }));
    return [
      ...clientCols,
      { key: 'training', label: 'Training', kind: 'training' },
      { key: 'sick', label: 'Sick', kind: 'sick' },
    ];
  }, [visibleClients]);

  const dates = useMemo(() => getPeriodDates(periodId), [periodId]);
  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of dataset.holidays) {
      if (!h.deleted) map.set(h.date, h.name);
    }
    return map;
  }, [dataset.holidays]);

  const [draftCells, setDraftCells] = useState<Record<string, string>>({});
  const [reimbInput, setReimbInput] = useState('');
  const [reimbNote, setReimbNote] = useState('');
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [pendingOverrides, setPendingOverrides] = useState<
    Partial<Record<OverridableField, StagedOverrideAction>>
  >({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [overrideField, setOverrideField] = useState<OverridableField | null>(null);

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const initializedKeyRef = useRef<string | null>(null);
  const initialSnapshotRef = useRef<string>('');
  const historyPushedRef = useRef(false);
  const datasetRef = useRef(dataset);
  const activeCustomColsRef = useRef(activeCustomColumns);
  datasetRef.current = dataset;
  activeCustomColsRef.current = activeCustomColumns;

  const serializeDraft = useCallback(
    (
      cells: Record<string, string>,
      rIn: string,
      rNote: string,
      cIn: Record<string, string>,
      ovIn: Partial<Record<OverridableField, StagedOverrideAction>>,
    ): string => {
      const normalizedCells = Object.keys(cells)
        .filter((k) => (cells[k] ?? '').trim() !== '')
        .sort()
        .map((k) => [k, (cells[k] ?? '').trim()]);
      const normalizedCustom = Object.keys(cIn)
        .filter((k) => (cIn[k] ?? '').trim() !== '')
        .sort()
        .map((k) => [k, (cIn[k] ?? '').trim()]);
      const normalizedOv = Object.keys(ovIn)
        .sort()
        .map((k) => [k, ovIn[k as OverridableField]]);
      return JSON.stringify({
        cells: normalizedCells,
        reimb: rIn.trim(),
        reimbNote: rNote.trim(),
        custom: normalizedCustom,
        overrides: normalizedOv,
      });
    },
    [],
  );

  const isDirty = useMemo(() => {
    if (!open || !employee || initializedKeyRef.current === null) return false;
    return (
      serializeDraft(draftCells, reimbInput, reimbNote, customInputs, pendingOverrides) !==
      initialSnapshotRef.current
    );
  }, [
    open,
    employee,
    draftCells,
    reimbInput,
    reimbNote,
    customInputs,
    pendingOverrides,
    serializeDraft,
  ]);

  const draftStorageKey = employee ? `elev8:draft:${periodId}:${employee.id}` : null;

  const clearSavedDraft = useCallback(() => {
    if (!draftStorageKey) return;
    try {
      sessionStorage.removeItem(draftStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [draftStorageKey]);

  // Preserve in-progress dirty draft in sessionStorage across 15m auto-lock (#6) and warn on close (#59)
  useEffect(() => {
    if (!open || !draftStorageKey || initializedKeyRef.current === null) return;
    try {
      if (isDirty) {
        sessionStorage.setItem(
          draftStorageKey,
          JSON.stringify({ draftCells, reimbInput, reimbNote, customInputs, pendingOverrides }),
        );
      } else {
        sessionStorage.removeItem(draftStorageKey);
      }
    } catch {
      // ignore storage errors
    }
  }, [
    open,
    draftStorageKey,
    isDirty,
    draftCells,
    reimbInput,
    reimbNote,
    customInputs,
    pendingOverrides,
  ]);

  useEffect(() => {
    if (!open || !isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [open, isDirty]);

  // Lock background page scroll while modal is open (#95)
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const handleRequestClose = useCallback(async () => {
    if (isDirty) {
      const ok = await confirmDialog({
        title: 'Discard unsaved hours?',
        message: `You have unsaved hours for ${employee?.name ?? 'this employee'}. Discard these changes?`,
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      if (!ok) return false;
      clearSavedDraft();
    }
    onClose();
    return true;
  }, [isDirty, employee?.name, clearSavedDraft, onClose, confirmDialog]);

  const handleRequestCloseRef = useRef(handleRequestClose);
  handleRequestCloseRef.current = handleRequestClose;

  // Browser / iPhone Back button closes Day Entry cleanly instead of leaving the app (#59)
  useEffect(() => {
    if (!open) return;
    try {
      window.history.pushState({ elev8DayEntry: true }, '');
      historyPushedRef.current = true;
    } catch {
      historyPushedRef.current = false;
    }
    const onPopState = () => {
      historyPushedRef.current = false;
      void handleRequestCloseRef.current().then((closed) => {
        if (!closed) {
          try {
            window.history.pushState({ elev8DayEntry: true }, '');
            historyPushedRef.current = true;
          } catch {
            // ignore
          }
        }
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        try {
          if ((window.history.state as { elev8DayEntry?: boolean } | null)?.elev8DayEntry) {
            window.history.back();
          }
        } catch {
          // ignore
        }
      }
    };
  }, [open]);

  // Initialize drafts ONLY when opening or switching employee/period — NEVER on background dataset
  // updates (e.g. Cloud Sync, Override save, or "Looks good" click) so typed hours are never wiped (#83).
  useEffect(() => {
    if (!open || !employee) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = `${employee.id}::${periodId}`;
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;
    setFormError(null);
    setPendingOverrides({});

    const ds = datasetRef.current;
    const empEntries = ds.entries.filter(
      (e) => !e.deleted && e.periodId === periodId && e.employeeId === employee.id,
    );
    const cellSums = new Map<string, number>();
    for (const e of empEntries) {
      const colKey = e.kind === 'client' ? `client:${e.clientId ?? ''}` : e.kind;
      const k = cellKey(e.date, colKey);
      cellSums.set(k, (cellSums.get(k) ?? 0) + e.hundredths);
    }
    const nextCells: Record<string, string> = {};
    for (const [k, h] of cellSums.entries()) {
      if (h > 0) nextCells[k] = formatHours(h);
    }
    setDraftCells(nextCells);

    const empReimbs = ds.reimbursements.filter(
      (r) => !r.deleted && r.periodId === periodId && r.employeeId === employee.id,
    );
    const reimbTotal = empReimbs.reduce((s, r) => s + r.cents, 0);
    const nextReimbInput = reimbTotal !== 0 ? (reimbTotal / 100).toFixed(2) : '';
    const nextReimbNote = empReimbs[0]?.note ?? '';
    setReimbInput(nextReimbInput);
    setReimbNote(nextReimbNote);

    const nextCustom: Record<string, string> = {};
    for (const col of activeCustomColsRef.current) {
      const existing = ds.customValues.find(
        (v) =>
          !v.deleted &&
          v.periodId === periodId &&
          v.employeeId === employee.id &&
          v.columnId === col.id,
      );
      nextCustom[col.id] =
        existing && existing.cents !== 0 ? (existing.cents / 100).toFixed(2) : '';
    }
    setCustomInputs(nextCustom);
    initialSnapshotRef.current = serializeDraft(
      nextCells,
      nextReimbInput,
      nextReimbNote,
      nextCustom,
      {},
    );

    // Restore any unsaved draft preserved before 15-min auto-lock (#6)
    try {
      const savedDraftRaw = sessionStorage.getItem(`elev8:draft:${periodId}:${employee.id}`);
      if (savedDraftRaw) {
        const parsed = JSON.parse(savedDraftRaw) as {
          draftCells?: Record<string, string>;
          reimbInput?: string;
          reimbNote?: string;
          customInputs?: Record<string, string>;
          pendingOverrides?: Partial<Record<OverridableField, StagedOverrideAction>>;
        };
        if (parsed.draftCells) setDraftCells(parsed.draftCells);
        if (typeof parsed.reimbInput === 'string') setReimbInput(parsed.reimbInput);
        if (typeof parsed.reimbNote === 'string') setReimbNote(parsed.reimbNote);
        if (parsed.customInputs) setCustomInputs(parsed.customInputs);
        if (parsed.pendingOverrides) setPendingOverrides(parsed.pendingOverrides);
      }
    } catch {
      // ignore corrupted sessionStorage draft
    }
  }, [open, employee, periodId, serializeDraft]);

  // Compute exact Period A wage total for Period B Case Manager live floor preview (#15)
  const periodAWageForCm = useMemo(() => {
    if (
      !employee ||
      employee.type !== 'case_manager' ||
      dataset.settings.cmFloorMode !== 'monthly'
    ) {
      return undefined;
    }
    const { year, month, half } = parsePeriodId(periodId);
    if (half !== 'B') return undefined;
    const [periodAId] = getMonthPeriods(year, month);
    const periodAResult = calcPeriod({
      periodId: periodAId,
      employees: [employee],
      clients: dataset.clients,
      entries: dataset.entries,
      allEntriesForSickYtd: dataset.entries,
      reimbursements: dataset.reimbursements,
      customColumns: dataset.customColumns,
      customValues: dataset.customValues,
      overrides: dataset.overrides,
      holidays: dataset.holidays,
      settings: dataset.settings,
      periodATotalsByEmployee: {},
    });
    const rowA = periodAResult.rows.find((r) => r.employeeId === employee.id);
    return rowA ? getPeriodWageEligibleForFloor(rowA) : 0;
  }, [employee, periodId, dataset]);

  // Compute live preview using pure domain calcRow (never inline pay math!)
  const liveRow = useMemo(() => {
    if (!employee) return null;
    const previewEntries: Entry[] = [];
    for (const date of dates) {
      for (const col of columns) {
        const raw = draftCells[cellKey(date, col.key)] ?? '';
        const hundredths = parseHoursToHundredths(raw);
        if (hundredths && hundredths > 0) {
          previewEntries.push({
            id: `preview-${date}-${col.key}`,
            periodId,
            employeeId: employee.id,
            date,
            kind: col.kind,
            clientId: col.clientId,
            hundredths,
            updatedAt: 0,
            deleted: false,
          });
        }
      }
    }

    const reimbCents = parseDollarsToCents(reimbInput, true) ?? 0;
    const previewReimbs: Reimbursement[] =
      reimbCents !== 0
        ? [
            {
              id: 'preview-reimb',
              periodId,
              employeeId: employee.id,
              cents: reimbCents,
              note: reimbNote,
              updatedAt: 0,
              deleted: false,
            },
          ]
        : [];

    const previewCustomValues = activeCustomColumns
      .map((col) => {
        const raw = customInputs[col.id] ?? '';
        // Allow typing "-50" in deduction columns cleanly (#85)
        const parsed = parseDollarsToCents(raw, col.kind === 'deduction');
        const cents = parsed === null ? 0 : col.kind === 'deduction' ? Math.abs(parsed) : parsed;
        return cents !== 0
          ? {
              id: `preview-cv-${col.id}`,
              periodId,
              employeeId: employee.id,
              columnId: col.id,
              cents,
              updatedAt: 0,
              deleted: false,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Merge staged overrides into live preview without mutating DB until Save Hours (#99)
    const previewOverrides: Override[] = dataset.overrides.filter((o) => {
      if (o.periodId !== periodId || o.employeeId !== employee.id) return true;
      return pendingOverrides[o.field] === undefined;
    });
    for (const [fieldKey, staged] of Object.entries(pendingOverrides) as [
      OverridableField,
      StagedOverrideAction | undefined,
    ][]) {
      if (staged?.action === 'set') {
        previewOverrides.push({
          id: `preview-ov-${fieldKey}`,
          periodId,
          employeeId: employee.id,
          field: fieldKey,
          cents: staged.cents,
          note: staged.note,
          updatedAt: 0,
          deleted: false,
        });
      }
    }

    return calcRow({
      employee,
      periodId,
      entries: previewEntries,
      allEntriesForSickYtd: dataset.entries,
      reimbursements: previewReimbs,
      customColumns: dataset.customColumns,
      customValues: previewCustomValues,
      overrides: previewOverrides,
      holidays: dataset.holidays,
      settings: dataset.settings,
      periodATotalPayCents: periodAWageForCm,
    });
  }, [
    employee,
    dates,
    columns,
    draftCells,
    periodId,
    reimbInput,
    reimbNote,
    activeCustomColumns,
    customInputs,
    pendingOverrides,
    dataset,
    periodAWageForCm,
  ]);

  const focusCell = useCallback(
    (rowIdx: number, colIdx: number) => {
      const clampedRow = Math.max(0, Math.min(dates.length - 1, rowIdx));
      const clampedCol = Math.max(0, Math.min(columns.length - 1, colIdx));
      const d = dates[clampedRow];
      const c = columns[clampedCol];
      if (!d || !c) return;
      const el = inputRefs.current.get(cellKey(d, c.key));
      if (el) {
        el.focus();
        el.select();
      }
    },
    [dates, columns],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>, rowIdx: number, colIdx: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      focusCell(e.shiftKey ? rowIdx - 1 : rowIdx + 1, colIdx);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(rowIdx + 1, colIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(rowIdx - 1, colIdx);
    } else if (
      e.key === 'ArrowRight' &&
      e.currentTarget.selectionStart === e.currentTarget.value.length
    ) {
      e.preventDefault();
      focusCell(rowIdx, colIdx + 1);
    } else if (e.key === 'ArrowLeft' && e.currentTarget.selectionStart === 0) {
      e.preventDefault();
      focusCell(rowIdx, colIdx - 1);
    } else if (e.key === 'Tab') {
      // Only intercept Tab while moving inside the grid; let first/last cell tab out naturally (#92)
      if (!e.shiftKey) {
        if (colIdx + 1 < columns.length) {
          e.preventDefault();
          focusCell(rowIdx, colIdx + 1);
        } else if (rowIdx + 1 < dates.length) {
          e.preventDefault();
          focusCell(rowIdx + 1, 0);
        }
      } else {
        if (colIdx - 1 >= 0) {
          e.preventDefault();
          focusCell(rowIdx, colIdx - 1);
        } else if (rowIdx - 1 >= 0) {
          e.preventDefault();
          focusCell(rowIdx - 1, columns.length - 1);
        }
      }
    }
  };

  // Excel paste block support (§7, #89)
  const handlePaste = (e: ClipboardEvent<HTMLInputElement>, startRow: number, startCol: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n')) return;
    e.preventDefault();
    const lines = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((l, i, arr) => i < arr.length - 1 || l !== '');
    setDraftCells((prev) => {
      const next = { ...prev };
      lines.forEach((line, rOffset) => {
        const targetRow = startRow + rOffset;
        if (targetRow >= dates.length) return;
        const cells = line.split('\t');
        cells.forEach((val, cOffset) => {
          const targetCol = startCol + cOffset;
          if (targetCol >= columns.length) return;
          const trimmed = val.trim();
          const d = dates[targetRow]!;
          const c = columns[targetCol]!;
          const k = cellKey(d, c.key);
          if (trimmed === '' || trimmed === '0') {
            delete next[k];
          } else {
            const parsed = parseHoursToHundredths(trimmed);
            if (parsed === 0) {
              delete next[k];
            } else if (parsed !== null) {
              next[k] = formatHours(parsed);
            }
          }
        });
      });
      return next;
    });
  };

  const persistCurrent = async (): Promise<boolean> => {
    if (!employee) return false;
    setFormError(null);

    // Validate Reimbursement and Custom Columns before saving so bad text is never silently zeroed (#86)
    let reimbCents = 0;
    if (reimbInput.trim() !== '') {
      const parsedReimb = parseDollarsToCents(reimbInput, true);
      if (parsedReimb === null) {
        setFormError('Reimbursement must be a valid dollar amount (e.g. 27.00 or -15.00).');
        return false;
      }
      reimbCents = parsedReimb;
    }

    const parsedCustomMap = new Map<string, number>();
    for (const col of activeCustomColumns) {
      const raw = (customInputs[col.id] ?? '').trim();
      if (raw === '') {
        parsedCustomMap.set(col.id, 0);
        continue;
      }
      const parsed = parseDollarsToCents(raw, col.kind === 'deduction');
      if (parsed === null) {
        setFormError(`"${col.label}" must be a valid dollar amount.`);
        return false;
      }
      parsedCustomMap.set(col.id, col.kind === 'deduction' ? Math.abs(parsed) : parsed);
    }

    setSaving(true);
    try {
      const existingEntries = dataset.entries.filter(
        (e) => !e.deleted && e.periodId === periodId && e.employeeId === employee.id,
      );
      const existingByCell = new Map<string, Entry[]>();
      for (const e of existingEntries) {
        const colKey = e.kind === 'client' ? `client:${e.clientId ?? ''}` : e.kind;
        const k = cellKey(e.date, colKey);
        const list = existingByCell.get(k) ?? [];
        list.push(e);
        existingByCell.set(k, list);
      }

      const toWrite: Entry[] = [];
      const now = Date.now();

      for (const date of dates) {
        for (const col of columns) {
          const k = cellKey(date, col.key);
          const parsed = parseHoursToHundredths(draftCells[k] ?? '') ?? 0;
          const prevList = existingByCell.get(k) ?? [];

          if (parsed > 0) {
            if (prevList.length > 0) {
              const first = prevList[0]!;
              if (first.hundredths !== parsed) {
                toWrite.push({ ...first, hundredths: parsed, updatedAt: now, deleted: false });
              }
              for (let i = 1; i < prevList.length; i += 1) {
                toWrite.push({ ...prevList[i]!, deleted: true, updatedAt: now });
              }
            } else {
              toWrite.push({
                id: generateId('ent'),
                periodId,
                employeeId: employee.id,
                date,
                kind: col.kind,
                clientId: col.clientId,
                hundredths: parsed,
                updatedAt: now,
                deleted: false,
              });
            }
          } else {
            for (const prev of prevList) {
              toWrite.push({ ...prev, deleted: true, updatedAt: now });
            }
          }
        }
      }

      // Collect reimbursement writes
      const reimbsToWrite: Reimbursement[] = [];
      const empReimbs = dataset.reimbursements.filter(
        (r) => !r.deleted && r.periodId === periodId && r.employeeId === employee.id,
      );
      if (reimbCents !== 0) {
        const primary = empReimbs[0];
        reimbsToWrite.push({
          id: primary?.id ?? generateId('reimb'),
          periodId,
          employeeId: employee.id,
          cents: reimbCents,
          note: reimbNote.trim() || undefined,
          updatedAt: now,
          deleted: false,
        });
        for (let i = 1; i < empReimbs.length; i += 1) {
          reimbsToWrite.push({ ...empReimbs[i]!, deleted: true, updatedAt: now });
        }
      } else {
        for (const r of empReimbs) {
          reimbsToWrite.push({ ...r, deleted: true, updatedAt: now });
        }
      }

      // Collect custom column writes
      const customToWrite: CustomValue[] = [];
      for (const col of activeCustomColumns) {
        const existing = dataset.customValues.find(
          (v) =>
            !v.deleted &&
            v.periodId === periodId &&
            v.employeeId === employee.id &&
            v.columnId === col.id,
        );
        const cents = parsedCustomMap.get(col.id) ?? 0;
        if (cents !== 0) {
          customToWrite.push({
            id: existing?.id ?? generateId('cv'),
            periodId,
            employeeId: employee.id,
            columnId: col.id,
            cents,
            updatedAt: now,
            deleted: false,
          });
        } else if (existing) {
          customToWrite.push({ ...existing, deleted: true, updatedAt: now });
        }
      }

      // Collect staged override writes (#99)
      const overridesToWrite: Override[] = [];
      for (const [fieldKey, staged] of Object.entries(pendingOverrides) as [
        OverridableField,
        StagedOverrideAction | undefined,
      ][]) {
        if (!staged) continue;
        const existing = dataset.overrides.find(
          (o) =>
            !o.deleted &&
            o.periodId === periodId &&
            o.employeeId === employee.id &&
            o.field === fieldKey,
        );
        if (staged.action === 'set') {
          overridesToWrite.push({
            id: existing?.id ?? generateId('ov'),
            periodId,
            employeeId: employee.id,
            field: fieldKey,
            cents: staged.cents,
            note: staged.note,
            updatedAt: now,
            deleted: false,
          });
        } else if (existing) {
          overridesToWrite.push({ ...existing, deleted: true, updatedAt: now });
        }
      }

      // Single atomic IndexedDB transaction for the whole Day Entry save (#96)
      await saveDayEntryAtomic({
        periodId,
        entries: toWrite,
        reimbursements: reimbsToWrite,
        customValues: customToWrite,
        overrides: overridesToWrite,
      });

      setPendingOverrides({});
      initialSnapshotRef.current = serializeDraft(
        draftCells,
        reimbInput,
        reimbNote,
        customInputs,
        {},
      );
      clearSavedDraft();
      return true;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save hours. Please try again.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    const ok = await persistCurrent();
    if (ok) {
      if (employee && liveRow) {
        showToast(`Saved ${employee.name} · ${formatMoney(liveRow.totalPayCents)}`);
      }
      onClose();
    }
  };

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  // Escape closes DayEntryPanel (with unsaved guard #12) and Ctrl/Cmd+S saves hours cleanly
  useEffect(() => {
    if (!open || overrideField !== null) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void handleRequestClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, overrideField, handleRequestClose]);

  // Auto-save unsaved hours cleanly before switching DSP via < / > (#11)
  const handleSwitchEmployee = async (targetEmployeeId: string) => {
    if (!onSelectEmployee) return;
    if (isDirty) {
      const ok = await persistCurrent();
      if (!ok) return;
    }
    onSelectEmployee(targetEmployeeId);
  };

  if (!open || !employee || !liveRow) return null;

  const currentIdx = employees.findIndex((e) => e.id === employee.id);
  const prevEmp = currentIdx > 0 ? employees[currentIdx - 1] : null;
  const nextEmp =
    currentIdx >= 0 && currentIdx < employees.length - 1 ? employees[currentIdx + 1] : null;

  const colTotals = columns.map((col) => {
    let sum = 0;
    for (const d of dates) {
      sum += parseHoursToHundredths(draftCells[cellKey(d, col.key)] ?? '') ?? 0;
    }
    return sum;
  });

  const grandHours = colTotals.reduce((a, b) => a + b, 0);

  return (
    <>
      <div
        className="no-print fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-2 sm:p-5 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label={employee.name}
        onClick={(e) => {
          if (e.target === e.currentTarget) handleRequestClose();
        }}
      >
        <div className="card-elevated flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-md border border-border shadow-2xl">
          {/* Calm 2C Modal Header with inline DSP Quick-Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-surface-2/90 px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <EmployeeAvatar
                name={employee.name}
                isCaseManager={employee.type === 'case_manager'}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-base font-bold text-text">{employee.name}</h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      employee.type === 'case_manager'
                        ? 'bg-accent-soft text-accent-text'
                        : 'bg-surface text-muted'
                    }`}
                  >
                    {employee.type === 'case_manager' ? 'CM' : 'DSP'}
                  </span>
                </div>
                <div className="font-num text-[11px] text-muted">
                  {formatPeriodLabel(periodId, 'full')} · {formatMoney(liveRow.rateCents)}/hr · Sick
                  left {formatHours(liveRow.sickRemainingAfterH)}h
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onSelectEmployee && employees.length > 1 && (
                <div className="inline-flex h-8 items-center rounded border border-border bg-bg/70 p-0.5 text-xs">
                  <button
                    type="button"
                    disabled={!prevEmp || saving}
                    onClick={() => prevEmp && void handleSwitchEmployee(prevEmp.id)}
                    title={prevEmp ? `Save & go to ${prevEmp.name}` : 'First DSP'}
                    aria-label="Previous DSP"
                    className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeftIcon className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-num px-2 text-[11px] text-muted">
                    {currentIdx + 1}/{employees.length}
                  </span>
                  <button
                    type="button"
                    disabled={!nextEmp || saving}
                    onClick={() => nextEmp && void handleSwitchEmployee(nextEmp.id)}
                    title={nextEmp ? `Save & go to ${nextEmp.name}` : 'Last DSP'}
                    aria-label="Next DSP"
                    className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleRequestClose}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-text cursor-pointer"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Single-Row Calm Live Pay Telemetry Strip (click any amount to override) */}
          <div className="telemetry-strip flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border/80 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <button
                type="button"
                onClick={() => setOverrideField('regPay')}
                title="Click to override Regular Pay"
                className="group text-left cursor-pointer"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted group-hover:text-accent-text">
                  Reg ({formatHours(liveRow.regH)}h)
                </div>
                <div
                  className={`font-num text-sm font-semibold ${
                    liveRow.overrides.regPay ? 'italic text-badge-fg' : 'text-text'
                  }`}
                >
                  {formatMoney(liveRow.regPayCents)}
                </div>
              </button>

              <div className="h-6 w-px bg-border/70" />

              <button
                type="button"
                onClick={() => setOverrideField('otPay')}
                title="Click to override Overtime Pay"
                className="group text-left cursor-pointer"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted group-hover:text-badge-fg">
                  OT ({formatHours(liveRow.otH)}h)
                </div>
                <div
                  className={`font-num text-sm font-semibold ${
                    liveRow.overrides.otPay
                      ? 'italic text-badge-fg'
                      : liveRow.otPayCents > 0
                        ? 'text-badge-fg'
                        : 'text-muted/45'
                  }`}
                >
                  {formatMoney(liveRow.otPayCents)}
                </div>
              </button>

              <div className="h-6 w-px bg-border/70" />

              <button
                type="button"
                onClick={() => setOverrideField('holidayPay')}
                title="Click to override Holiday Pay"
                className="group text-left cursor-pointer"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted group-hover:text-accent-text">
                  Holiday ({formatHours(liveRow.holidayH)}h)
                </div>
                <div
                  className={`font-num text-sm font-semibold ${
                    liveRow.overrides.holidayPay
                      ? 'italic text-badge-fg'
                      : liveRow.holidayPayCents > 0
                        ? 'text-accent-text'
                        : 'text-muted/45'
                  }`}
                >
                  {formatMoney(liveRow.holidayPayCents)}
                </div>
              </button>

              <div className="h-6 w-px bg-border/70" />

              <button
                type="button"
                onClick={() => setOverrideField('sickPay')}
                title="Click to override Sick Pay"
                className="group text-left cursor-pointer"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted group-hover:text-accent-text">
                  Sick ({formatHours(liveRow.sickPaidH)}h)
                </div>
                <div
                  className={`font-num text-sm font-semibold ${
                    liveRow.sickUnpaidH > 0
                      ? 'italic text-badge-fg'
                      : liveRow.sickPayCents > 0
                        ? 'text-text'
                        : 'text-muted/45'
                  }`}
                >
                  {formatMoney(liveRow.sickPayCents)}
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setOverrideField('totalPay')}
              title="Click to override Total Pay"
              className="rounded border border-accent/40 bg-accent-soft/60 px-3 py-1 text-right transition-colors hover:bg-accent-soft cursor-pointer"
            >
              <div className="text-[9px] font-bold uppercase tracking-wider text-accent-text">
                Total Pay
              </div>
              <div className="text-base font-bold text-text leading-tight">
                <MoneyText
                  cents={liveRow.totalPayCents}
                  formatted={formatMoney(liveRow.totalPayCents)}
                  deemphasizeUnits
                />
              </div>
            </button>
          </div>

          {/* Live Irregularity Banner (only appears if something looks off) */}
          {liveRow.flags.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface/50 px-4 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {liveRow.flags.map((f, idx) => (
                  <FlagBadge key={idx} severity={f.severity} label={f.message} />
                ))}
              </div>
              {!liveRow.flags.some((f) => f.severity === 'error') &&
                liveRow.flags.some((f) => f.severity === 'warning' || !f.severity) &&
                liveRow.flagFingerprint && (
                  <IconActionButton
                    icon={<CheckCircleIcon className="h-3.5 w-3.5" />}
                    label="Looks good"
                    tone="success"
                    expanded
                    className="h-7 shrink-0"
                    onClick={async () => {
                      if (!liveRow.flagFingerprint) return;
                      await saveSettings({
                        ...dataset.settings,
                        acknowledgedFlags: {
                          ...(dataset.settings.acknowledgedFlags ?? {}),
                          [`${periodId}:${employee.id}`]: liveRow.flagFingerprint,
                        },
                      });
                    }}
                  />
                )}
            </div>
          )}

          {/* Scrollable Body: Flat Calm Spreadsheet Grid + Compact Extras Row */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            <div className="overflow-x-auto rounded border border-border bg-bg/70">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
                    <th className="sticky left-0 z-10 bg-surface px-3 py-2 text-left">Date</th>
                    {columns.map((col) => (
                      <th
                        key={col.key}
                        className="px-2 py-2 text-right min-w-[68px]"
                        title={col.label}
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          {col.kind === 'training' && (
                            <TrainingClockIcon className="h-4 w-4 shrink-0" />
                          )}
                          {col.kind === 'sick' && (
                            <SickThermometerIcon className="h-4 w-4 shrink-0" />
                          )}
                          <span>{col.label}</span>
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right whitespace-nowrap text-accent-text">Day</th>
                  </tr>
                </thead>
                <tbody>
                  {dates.map((date, rowIdx) => {
                    const holidayName = holidayMap.get(date);
                    const weekend = isWeekendDate(date);
                    let daySum = 0;
                    for (const col of columns) {
                      daySum +=
                        parseHoursToHundredths(draftCells[cellKey(date, col.key)] ?? '') ?? 0;
                    }
                    const dayExceeds24 = daySum > 2400;

                    return (
                      <tr
                        key={date}
                        className={`border-t border-border/35 transition-colors hover:bg-surface/45 ${
                          dayExceeds24
                            ? 'row-flag-error'
                            : holidayName
                              ? 'bg-badge-bg/20'
                              : weekend
                                ? 'bg-surface-2/40'
                                : ''
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 whitespace-nowrap px-3 py-1 text-xs ${
                            dayExceeds24
                              ? 'bg-danger-bg'
                              : holidayName
                                ? 'bg-badge-bg'
                                : weekend
                                  ? 'bg-surface-2'
                                  : 'bg-bg'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-num ${
                                weekend ? 'text-muted' : 'font-medium text-text'
                              }`}
                            >
                              {formatShortDate(date)}
                            </span>
                            {holidayName && (
                              <span
                                title={holidayName}
                                className="inline-flex items-center gap-1 rounded-full bg-badge-bg/70 px-1.5 py-0.5 text-[10px] font-semibold text-badge-fg"
                              >
                                <ConfettiIcon className="h-3 w-3" />
                                <span>
                                  {(
                                    dataset.settings.holidayMultiplierNum /
                                    dataset.settings.holidayMultiplierDen
                                  ).toFixed(1)}
                                  ×
                                </span>
                              </span>
                            )}
                          </div>
                        </td>
                        {columns.map((col, colIdx) => {
                          const k = cellKey(date, col.key);
                          const val = draftCells[k] ?? '';
                          return (
                            <td key={col.key} className="p-0.5 border-l border-border/25">
                              <input
                                ref={(el) => {
                                  if (el) inputRefs.current.set(k, el);
                                  else inputRefs.current.delete(k);
                                }}
                                type="text"
                                inputMode="decimal"
                                aria-label={`${date} ${col.label} hours`}
                                value={val}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  if (v === '' || /^\d*\.?\d{0,2}$/.test(v)) {
                                    setDraftCells((prev) => ({ ...prev, [k]: v }));
                                  }
                                }}
                                onKeyDown={(e) => handleKeyDown(e, rowIdx, colIdx)}
                                onPaste={(e) => handlePaste(e, rowIdx, colIdx)}
                                placeholder="·"
                                className={`font-num h-8 w-full rounded-sm px-2 text-right text-xs transition-colors placeholder:text-muted/25 focus:bg-accent-soft/35 focus:outline-none focus:ring-1 focus:ring-accent-text ${
                                  dayExceeds24 && val
                                    ? 'bg-danger-bg/40 italic font-bold text-danger'
                                    : val
                                      ? 'bg-surface/40 font-semibold text-text'
                                      : 'bg-transparent text-text hover:bg-surface/30'
                                }`}
                              />
                            </td>
                          );
                        })}
                        <td
                          title={
                            dayExceeds24 ? 'Over 24h logged in one day — check for typo' : undefined
                          }
                          className={`font-num px-3 py-1 text-right text-xs whitespace-nowrap ${
                            dayExceeds24
                              ? 'italic font-bold text-danger'
                              : daySum > 0
                                ? 'font-semibold text-text'
                                : 'text-muted/25'
                          }`}
                        >
                          {dayExceeds24 ? (
                            <span className="inline-flex items-center gap-1">
                              <WarningIcon className="h-3 w-3 not-italic" />
                              {formatHours(daySum)}
                            </span>
                          ) : daySum > 0 ? (
                            formatHours(daySum)
                          ) : (
                            '·'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-surface text-xs font-bold text-text">
                    <td className="sticky left-0 bg-surface px-3 py-2 text-[10px] uppercase tracking-wider text-muted">
                      Totals
                    </td>
                    {colTotals.map((sum, idx) => (
                      <td
                        key={columns[idx]!.key}
                        className="font-num px-2.5 py-2 text-right border-l border-border/25"
                      >
                        {sum > 0 ? formatHours(sum) : <span className="text-muted/30">·</span>}
                      </td>
                    ))}
                    <td className="font-num px-3 py-2 text-right text-accent-text">
                      {formatHours(grandHours)}h
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Compact Single-Row Extras Bar (Reimbursement + Custom Columns) */}
            <div className="flex flex-wrap items-center gap-2.5 rounded border border-border/80 bg-surface-2/70 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted shrink-0">
                <CarIcon className="h-3.5 w-3.5 text-accent-text" />
                <span>Reimb</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setReimbInput((prev) => {
                      const t = prev.trim();
                      if (!t) return '-';
                      return t.startsWith('-') ? t.slice(1) : `-${t}`;
                    })
                  }
                  title="Toggle positive / negative reimbursement"
                  aria-label="Toggle negative reimbursement sign"
                  className="font-num flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border bg-bg text-xs font-bold text-muted hover:border-accent-text/50 hover:text-text cursor-pointer"
                >
                  ±
                </button>
                <input
                  id="de-reimb"
                  inputMode="decimal"
                  aria-label="Reimbursement amount ($)"
                  value={reimbInput}
                  onChange={(e) => setReimbInput(e.target.value)}
                  placeholder="$ 0.00"
                  className="font-num h-8 w-24 rounded-sm border border-border bg-bg px-2 text-right text-xs text-text placeholder:text-muted/40 focus:border-accent-text focus:outline-none"
                />
              </div>
              <input
                id="de-reimb-note"
                aria-label="Reimbursement note"
                value={reimbNote}
                onChange={(e) => setReimbNote(e.target.value)}
                placeholder="Mileage / supplies note…"
                className="h-8 min-w-[160px] flex-1 rounded-sm border border-border bg-bg px-2.5 text-xs text-text placeholder:text-muted/40 focus:border-accent-text focus:outline-none"
              />
              {reimbNote.trim() !== '' && reimbInput.trim() === '' && (
                <span className="text-[11px] text-badge-fg">
                  Enter a Reimb amount to save this note
                </span>
              )}

              {activeCustomColumns.map((col) => (
                <div key={col.id} className="flex items-center gap-1.5">
                  <label
                    htmlFor={`de-cv-${col.id}`}
                    className={`text-[11px] font-medium ${
                      col.kind === 'deduction' ? 'text-danger' : 'text-accent-text'
                    }`}
                  >
                    {col.label} ({col.kind === 'deduction' ? '−' : '+'})
                  </label>
                  <input
                    id={`de-cv-${col.id}`}
                    inputMode="decimal"
                    value={customInputs[col.id] ?? ''}
                    onChange={(e) =>
                      setCustomInputs((prev) => ({ ...prev, [col.id]: e.target.value }))
                    }
                    placeholder="0.00"
                    className="font-num h-8 w-20 rounded-sm border border-border bg-bg px-2 text-right text-xs text-text placeholder:text-muted/40 focus:border-accent-text focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Sticky Clean Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-surface-2/90 px-4 py-2.5">
            {formError ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-danger">
                <WarningIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{formError}</span>
              </span>
            ) : (
              <span className="text-[11px] text-muted">
                {isDirty ? 'Unsaved changes · ' : ''}Ctrl+S to save · Tab / Enter to move · &lt; /
                &gt; auto-saves
              </span>
            )}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRequestClose}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save Hours'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <OverrideModal
        key={`${employee.id}-${overrideField ?? 'none'}`}
        open={overrideField !== null}
        row={liveRow}
        field={overrideField}
        onClose={() => setOverrideField(null)}
        onSave={async (cents, note) => {
          if (!overrideField) return;
          // Stage override locally so Save Hours commits atomically and Cancel leaves zero stray overrides (#99)
          setPendingOverrides((prev) => ({
            ...prev,
            [overrideField]: { action: 'set', cents, note },
          }));
        }}
        onClear={async () => {
          if (!overrideField) return;
          setPendingOverrides((prev) => ({
            ...prev,
            [overrideField]: { action: 'clear' },
          }));
        }}
      />
    </>
  );
}
