import { useMemo, useState, type FormEvent } from 'react';
import {
  formatShortDate,
  getPeriodRange,
  parsePeriodId,
  type Holiday,
  type ISODate,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import {
  generateId,
  saveHoliday,
  saveHolidaysBatch,
  softDeleteHoliday,
} from '../../data/repo/payrollRepo';
import { Button, IconActionButton } from '../../ui/Components';
import { useUiFeedback } from '../../ui/UiFeedback';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ConfettiIcon,
  ListIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
} from '../../ui/Icons';

function getStandardUsHolidays(year: number): { date: ISODate; name: string }[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const nthWeekday = (month: number, weekday: number, nth: number): ISODate => {
    const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const offset = (weekday - firstDay + 7) % 7;
    const day = 1 + offset + (nth - 1) * 7;
    return `${year}-${pad(month)}-${pad(day)}` as ISODate;
  };
  const lastWeekday = (month: number, weekday: number): ISODate => {
    const lastDate = new Date(Date.UTC(year, month, 0));
    const offset = (lastDate.getUTCDay() - weekday + 7) % 7;
    const day = lastDate.getUTCDate() - offset;
    return `${year}-${pad(month)}-${pad(day)}` as ISODate;
  };

  return [
    { date: `${year}-01-01` as ISODate, name: "New Year's Day" },
    { date: nthWeekday(1, 1, 3), name: 'Martin Luther King Jr. Day' },
    { date: nthWeekday(2, 1, 3), name: "Presidents' Day" },
    { date: lastWeekday(5, 1), name: 'Memorial Day' },
    { date: `${year}-06-19` as ISODate, name: 'Juneteenth' },
    { date: `${year}-07-04` as ISODate, name: 'Independence Day' },
    { date: nthWeekday(9, 1, 1), name: 'Labor Day' },
    { date: `${year}-11-11` as ISODate, name: 'Veterans Day' },
    { date: nthWeekday(11, 4, 4), name: 'Thanksgiving Day' },
    { date: `${year}-12-25` as ISODate, name: 'Christmas Day' },
  ];
}

export function HolidaysPage() {
  const { dataset, activePeriodId } = usePayroll();
  const { confirmDialog, showToast } = useUiFeedback();
  const initialYear = parsePeriodId(activePeriodId).year;
  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [date, setDate] = useState<string>(() => getPeriodRange(activePeriodId).start);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [showPresetList, setShowPresetList] = useState(false);

  const holidays = useMemo<Holiday[]>(() => {
    const prefix = `${selectedYear}-`;
    return dataset.holidays
      .filter((h) => !h.deleted && h.date.startsWith(prefix))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [dataset.holidays, selectedYear]);

  const standardPresets = useMemo(() => getStandardUsHolidays(selectedYear), [selectedYear]);
  const activeByDate = useMemo(() => {
    const map = new Map<string, Holiday>();
    for (const h of holidays) map.set(h.date, h);
    return map;
  }, [holidays]);

  const setYear = (yr: number) => {
    setSelectedYear(yr);
    setDate(`${yr}-01-01`);
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (adding) return;
    setError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Select a valid date.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a holiday name.');
      return;
    }
    if (dataset.holidays.some((h) => !h.deleted && h.date === date)) {
      setError('That date is already in the holiday calendar.');
      return;
    }
    setAdding(true);
    try {
      await saveHoliday({
        id: generateId('hol'),
        date: date as ISODate,
        name: name.trim(),
        updatedAt: Date.now(),
        deleted: false,
      });
      // Switch visible year if user added a holiday for another year (#151)
      const addedYear = Number.parseInt(date.slice(0, 4), 10);
      if (Number.isInteger(addedYear) && addedYear !== selectedYear) {
        setSelectedYear(addedYear);
      }
      setName('');
      showToast(`Added ${name.trim()}`);
    } finally {
      setAdding(false);
    }
  };

  const confirmAndDeleteHoliday = async (holiday: Holiday) => {
    const affectedShifts = dataset.entries.filter(
      (e) =>
        !e.deleted &&
        e.date === holiday.date &&
        (e.kind === 'client' || e.kind === 'training') &&
        e.hundredths > 0,
    ).length;
    const msg =
      affectedShifts > 0
        ? `Remove "${holiday.name}" (${holiday.date})? ${affectedShifts} logged shift(s) on this date will recalculate from ${holMult}× back to regular rate.`
        : `Remove "${holiday.name}" (${holiday.date})?`;
    const ok = await confirmDialog({
      title: `Remove ${holiday.name}?`,
      message: msg,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (!ok) return;
    await softDeleteHoliday(holiday.id);
    showToast(`Removed ${holiday.name}`, 'info');
  };

  const handleTogglePreset = async (item: { date: ISODate; name: string }) => {
    const existing = activeByDate.get(item.date);
    if (existing) {
      await confirmAndDeleteHoliday(existing);
    } else {
      await saveHoliday({
        id: generateId('hol'),
        date: item.date,
        name: item.name,
        updatedAt: Date.now(),
        deleted: false,
      });
      showToast(`Added ${item.name}`);
    }
  };

  const handleAddAllPresets = async () => {
    const now = Date.now();
    const toCreate: Holiday[] = standardPresets
      .filter((item) => !activeByDate.has(item.date))
      .map((item) => ({
        id: generateId('hol'),
        date: item.date,
        name: item.name,
        updatedAt: now,
        deleted: false,
      }));
    if (toCreate.length > 0) {
      await saveHolidaysBatch(toCreate);
      showToast(`Added ${toCreate.length} US holidays for ${selectedYear}`);
    }
  };

  const holMult = (
    dataset.settings.holidayMultiplierNum / dataset.settings.holidayMultiplierDen
  ).toFixed(1);

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Unified Editorial Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
            Holidays
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Dates marked here automatically calculate at {holMult}× holiday pay.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex h-9 items-center rounded border border-border bg-surface-2 px-1">
            <button
              type="button"
              onClick={() => setYear(selectedYear - 1)}
              aria-label="Previous year"
              className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text cursor-pointer"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </button>
            <span className="font-num px-2.5 text-sm font-bold text-text">{selectedYear}</span>
            <button
              type="button"
              onClick={() => setYear(selectedYear + 1)}
              aria-label="Next year"
              className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text cursor-pointer"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>

          <span className="font-num rounded-full border border-badge-fg/30 bg-badge-bg/40 px-2.5 py-0.5 text-[11px] font-semibold text-badge-fg">
            {holMult}× Holiday Pay
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowPresetList((s) => !s)}
          aria-expanded={showPresetList}
          className={`inline-flex h-9 items-center gap-1.5 rounded border px-3 text-xs font-semibold transition-colors cursor-pointer ${
            showPresetList
              ? 'border-accent-text/45 bg-accent-soft text-accent-text'
              : 'border-border bg-surface-2 text-text hover:border-accent-text/50'
          }`}
        >
          <ListIcon className="h-3.5 w-3.5 text-accent-text" />
          <span>List of {selectedYear} Holidays</span>
        </button>
      </div>

      {/* Collapsible Visual Picker for Standard Yearly Holidays */}
      {showPresetList && (
        <div className="rounded border border-border bg-surface-2 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-text">
              Tap any holiday to add or remove it from {selectedYear}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-[30px] px-2.5 py-1 text-xs"
              onClick={handleAddAllPresets}
            >
              Add All ({standardPresets.length})
            </Button>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {standardPresets.map((item) => {
              const added = activeByDate.has(item.date);
              return (
                <button
                  key={item.date}
                  type="button"
                  onClick={() => void handleTogglePreset(item)}
                  className={`flex items-center justify-between rounded-sm border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                    added
                      ? 'border-accent/50 bg-accent-soft/50 text-text'
                      : 'border-border/70 bg-bg/70 text-muted hover:border-border hover:text-text'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`shrink-0 ${added ? 'text-accent-text' : 'text-muted/40'}`}>
                      <CheckCircleIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate font-medium">{item.name}</span>
                  </div>
                  <span className="font-num ml-2 shrink-0 text-[11px] text-muted">
                    {formatShortDate(item.date)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Single-Row Inline Add Bar */}
      <div className="telemetry-strip rounded border border-border px-3 py-2.5">
        <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2">
          <input
            id="hol-date"
            type="date"
            aria-label="Holiday date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="font-num h-9 w-36 rounded-sm border border-border bg-bg px-2.5 text-xs text-text focus:border-accent-text focus:outline-none"
          />
          <input
            id="hol-name"
            aria-label="Holiday name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Custom holiday name (e.g. Labor Day)"
            required
            className="h-9 min-w-[180px] flex-1 rounded-sm border border-border bg-bg px-2.5 text-xs text-text placeholder:text-muted/50 focus:border-accent-text focus:outline-none"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={adding}
            className="min-h-[36px]"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add</span>
          </Button>
        </form>
        {error && (
          <div className="mt-2 flex items-center gap-2 rounded-sm bg-danger-bg px-2.5 py-1.5 text-xs text-danger">
            <WarningIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* 2C Holiday Ledger Table */}
      <div className="overflow-x-auto rounded border border-border bg-surface-2 shadow-lg">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
              <th className="density-cell text-left">Date</th>
              <th className="density-cell text-left">Holiday</th>
              <th className="density-cell text-right">Rate</th>
              <th className="density-cell w-16 text-right" />
            </tr>
          </thead>
          <tbody>
            {holidays.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-muted">
                  No holidays set for {selectedYear}. Open{' '}
                  <strong>List of {selectedYear} Holidays</strong> or add one above.
                </td>
              </tr>
            ) : (
              holidays.map((h) => (
                <tr
                  key={h.id}
                  className="zebra-row row-rail border-b border-border/40 transition-colors hover:bg-accent-soft/30"
                >
                  <td className="density-cell whitespace-nowrap">
                    <span className="font-num font-semibold text-text">
                      {formatShortDate(h.date)}
                    </span>
                    <span className="font-num ml-2 text-[11px] text-muted">{h.date}</span>
                  </td>
                  <td className="density-cell font-medium text-text">
                    <span className="inline-flex items-center gap-2">
                      <ConfettiIcon className="h-3.5 w-3.5 shrink-0 text-badge-fg" />
                      <span>{h.name}</span>
                    </span>
                  </td>
                  <td className="density-cell text-right">
                    <span className="font-num rounded-full border border-badge-fg/30 bg-badge-bg/40 px-2 py-0.5 text-[10px] font-semibold text-badge-fg">
                      {holMult}×
                    </span>
                  </td>
                  <td className="density-cell text-right">
                    <IconActionButton
                      icon={<TrashIcon className="h-3.5 w-3.5" />}
                      label="Remove"
                      tone="danger"
                      onClick={() => void confirmAndDeleteHoliday(h)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
