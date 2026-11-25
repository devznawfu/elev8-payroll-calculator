import { useEffect, useRef, useState } from 'react';
import {
  daysInMonth,
  formatMonthLabel,
  makePeriodId,
  nextPeriodId,
  parsePeriodId,
  prevPeriodId,
  type PeriodId,
} from '../domain';
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ConfettiIcon,
} from './Icons';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function PeriodBar({
  periodId,
  activeMonths,
  holidayCount,
  holidayTooltip,
  onChange,
  onHolidayClick,
}: {
  periodId: PeriodId;
  /** Optional Set of 'YYYY-MM' keys that have logged payroll data (shown as subtle calendar dots) */
  activeMonths?: ReadonlySet<string>;
  holidayCount?: number;
  holidayTooltip?: string;
  onChange: (next: PeriodId) => void;
  onHolidayClick?: () => void;
}) {
  const { year, month, half } = parsePeriodId(periodId);
  const endOfMonth = daysInMonth(year, month);

  const [calOpen, setCalOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPickerYear(year);
  }, [year]);

  useEffect(() => {
    if (!calOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setCalOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCalOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [calOpen]);

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayHalf = now.getDate() <= 15 ? 'A' : 'B';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Compact 2C Month Stepper with Visual Calendar Popover */}
      <div ref={popoverRef} className="relative">
        <div className="inline-flex h-10 items-center rounded border border-border bg-surface-2 px-1">
          <button
            type="button"
            onClick={() => onChange(prevPeriodId(periodId))}
            aria-label="Previous pay period"
            className="flex h-8 w-8 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface hover:text-text cursor-pointer"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPickerYear(year);
              setCalOpen((o) => !o);
            }}
            aria-label="Select payroll month"
            aria-expanded={calOpen}
            aria-haspopup="dialog"
            className="inline-flex h-8 items-center gap-1.5 rounded-sm px-2 text-sm font-bold tracking-tight text-text transition-colors hover:bg-surface cursor-pointer"
          >
            <CalendarIcon className="h-4 w-4 text-accent-text shrink-0" />
            <span>{formatMonthLabel(year, month, 'full')}</span>
            <ChevronDownIcon
              className={`h-3.5 w-3.5 text-muted transition-transform duration-150 ${
                calOpen ? 'rotate-180 text-accent-text' : ''
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onChange(nextPeriodId(periodId))}
            aria-label="Next pay period"
            className="flex h-8 w-8 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface hover:text-text cursor-pointer"
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Visual Month-Grid Calendar Popover */}
        {calOpen && (
          <div
            role="dialog"
            aria-label="Month calendar picker"
            className="card-elevated absolute left-0 top-[calc(100%+6px)] z-40 w-[264px] rounded border border-border p-3 shadow-2xl"
          >
            {/* Year Header */}
            <div className="mb-2.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPickerYear((y) => y - 1)}
                aria-label="Previous year"
                className="flex h-7 w-7 items-center justify-center rounded-sm border border-border/70 bg-surface-2 text-muted hover:text-text cursor-pointer"
              >
                <ChevronLeftIcon className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-center gap-2">
                <span className="font-num text-sm font-bold text-text">{pickerYear}</span>
                {(pickerYear !== todayYear || month !== todayMonth || half !== todayHalf) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(makePeriodId(todayYear, todayMonth, todayHalf));
                      setCalOpen(false);
                    }}
                    className="rounded-sm bg-accent-soft/70 px-1.5 py-0.5 text-[10px] font-semibold text-accent-text hover:bg-accent hover:text-accent-ink cursor-pointer"
                  >
                    Today
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPickerYear((y) => y + 1)}
                aria-label="Next year"
                className="flex h-7 w-7 items-center justify-center rounded-sm border border-border/70 bg-surface-2 text-muted hover:text-text cursor-pointer"
              >
                <ChevronRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 4 × 3 Visual Month Grid */}
            <div className="grid grid-cols-3 gap-1.5">
              {SHORT_MONTHS.map((label, idx) => {
                const m = idx + 1;
                const isSelected = pickerYear === year && m === month;
                const isCurrentCalMonth = pickerYear === todayYear && m === todayMonth;
                const monthKey = `${pickerYear}-${String(m).padStart(2, '0')}`;
                const hasData = activeMonths?.has(monthKey) ?? false;

                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      onChange(makePeriodId(pickerYear, m, half));
                      setCalOpen(false);
                    }}
                    className={`relative flex flex-col items-center justify-center rounded-sm py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'btn-primary-elevated text-accent-ink'
                        : isCurrentCalMonth
                          ? 'border border-accent-text/40 bg-accent-soft/35 text-accent-text hover:bg-accent-soft/60'
                          : 'border border-transparent bg-surface-2/80 text-text hover:border-border hover:bg-surface'
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1 w-1 rounded-full ${
                        hasData
                          ? isSelected
                            ? 'bg-accent-ink'
                            : 'bg-accent-text'
                          : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {activeMonths && activeMonths.size > 0 && (
              <div className="mt-2.5 flex items-center justify-between border-t border-border/60 pt-2 text-[10px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-text" />
                  Has payroll entries
                </span>
                <span className="font-num">{half === 'A' ? '1–15' : `16–${endOfMonth}`}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Crisp Monospace 1–15 / 16–end Toggle */}
      <div
        role="group"
        aria-label="Kinsenas half-month toggle"
        className="inline-flex h-10 items-center rounded border border-border bg-surface-2 p-0.5"
      >
        <button
          type="button"
          onClick={() => onChange(makePeriodId(year, month, 'A'))}
          aria-pressed={half === 'A'}
          className={`font-num h-full rounded-sm px-3 text-xs font-semibold transition-all cursor-pointer ${
            half === 'A' ? 'btn-primary-elevated text-accent-ink' : 'text-muted hover:text-text'
          }`}
        >
          1–15
        </button>
        <button
          type="button"
          onClick={() => onChange(makePeriodId(year, month, 'B'))}
          aria-pressed={half === 'B'}
          className={`font-num h-full rounded-sm px-3 text-xs font-semibold transition-all cursor-pointer ${
            half === 'B' ? 'btn-primary-elevated text-accent-ink' : 'text-muted hover:text-text'
          }`}
        >
          16–{endOfMonth}
        </button>
      </div>

      {/* Confetti Holiday Chip — minimal icon + count at rest, smoothly expands "Holidays" on hover */}
      {holidayCount !== undefined && (
        <button
          type="button"
          onClick={onHolidayClick}
          title={holidayTooltip}
          aria-label={
            holidayCount === 1
              ? '1 Holiday in this period'
              : `${holidayCount} Holidays in this period`
          }
          className={`action-pill-btn inline-flex h-10 items-center rounded border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
            holidayCount > 0
              ? 'border-badge-fg/35 bg-badge-bg/35 text-badge-fg hover:border-badge-fg/60 hover:bg-badge-bg/60'
              : 'border-border bg-surface-2 text-muted hover:border-accent-text/45 hover:text-text'
          }`}
        >
          <ConfettiIcon className="h-4 w-4 shrink-0" />
          <span className="font-num ml-1.5">{holidayCount}</span>
          <span className="action-pill-label">{holidayCount === 1 ? 'Holiday' : 'Holidays'}</span>
        </button>
      )}
    </div>
  );
}
