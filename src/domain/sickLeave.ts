import { comparePeriodIds, getPeriodRange, parseISODate, parsePeriodId } from './periods';
import type { Employee, Entry, ISODate, PeriodId, Settings } from './types';

export interface SickLeavePeriodResult {
  capH: number;
  usedBeforeH: number;
  enteredH: number;
  paidH: number;
  unpaidH: number;
  remainingAfterH: number;
  capExceeded: boolean;
}

/**
 * Determines the sick-leave benefit year window for an employee at the given period
 * (or specific entry date when provided for mid-period anniversaries #109, #110).
 * For `hire_anniversary`, `end` is the next anniversary date (exclusive upper bound).
 * For `calendar`, `start`..`end` is `YYYY-01-01`..`YYYY-12-31` (inclusive).
 */
export function getSickYearWindow(
  employee: Employee,
  periodId: PeriodId,
  settings: Settings,
  referenceDate?: ISODate,
): { start: ISODate; end: ISODate } {
  const { year } = parsePeriodId(periodId);
  if (settings.sickYearBasis === 'hire_anniversary' && employee.hireDate) {
    const refDate = referenceDate ?? getPeriodRange(periodId).start;
    const hire = parseISODate(employee.hireDate);
    const current = parseISODate(refDate);
    const anniversaryYear =
      current.month > hire.month || (current.month === hire.month && current.day >= hire.day)
        ? current.year
        : current.year - 1;
    const m = String(hire.month).padStart(2, '0');
    const d = String(hire.day).padStart(2, '0');
    return {
      start: `${anniversaryYear}-${m}-${d}` as ISODate,
      end: `${anniversaryYear + 1}-${m}-${d}` as ISODate,
    };
  }
  return {
    start: `${year}-01-01` as ISODate,
    end: `${year}-12-31` as ISODate,
  };
}

export function getSickCapForEmployee(employee: Employee, settings: Settings): number {
  if (employee.type === 'case_manager' && !settings.sickCaseManagersEligible) {
    return 0;
  }
  return Math.max(0, settings.sickCapHundredths);
}

/**
 * Computes how many paid sick hours (in hundredths) the employee used in periods
 * strictly prior to `periodId` within the same sick-leave benefit year.
 */
export function calcSickPaidBeforePeriod(
  employee: Employee,
  periodId: PeriodId,
  allEntries: readonly Entry[],
  settings: Settings,
): number {
  const capH = getSickCapForEmployee(employee, settings);
  if (capH === 0) return 0;

  const isAnniversary = settings.sickYearBasis === 'hire_anniversary' && Boolean(employee.hireDate);

  // If the employee has sick entries inside `periodId`, anchor the anniversary window to the
  // latest sick entry date in this period so a mid-period anniversary resets properly (#110).
  let refDate: ISODate | undefined;
  if (isAnniversary) {
    for (const e of allEntries) {
      if (
        e.deleted ||
        e.kind !== 'sick' ||
        e.employeeId !== employee.id ||
        e.periodId !== periodId
      ) {
        continue;
      }
      if (!refDate || e.date > refDate) {
        refDate = e.date;
      }
    }
  }

  const window = getSickYearWindow(employee, periodId, settings, refDate);

  // Sum sick entries in earlier periods within the sick-year window, in chronological period order.
  const priorByPeriod = new Map<PeriodId, number>();
  for (const entry of allEntries) {
    if (entry.deleted || entry.kind !== 'sick' || entry.employeeId !== employee.id) {
      continue;
    }
    if (comparePeriodIds(entry.periodId, periodId) >= 0) {
      continue;
    }
    // For hire_anniversary, end date is the next anniversary (exclusive #109)
    if (entry.date < window.start) continue;
    if (isAnniversary ? entry.date >= window.end : entry.date > window.end) {
      continue;
    }
    priorByPeriod.set(entry.periodId, (priorByPeriod.get(entry.periodId) ?? 0) + entry.hundredths);
  }

  const sortedPeriods = Array.from(priorByPeriod.keys()).sort(comparePeriodIds);
  let paidSoFar = 0;
  for (const pId of sortedPeriods) {
    const entered = priorByPeriod.get(pId)!;
    const paid = Math.min(entered, Math.max(0, capH - paidSoFar));
    paidSoFar += paid;
  }

  return paidSoFar;
}

/**
 * Applies the annual sick-leave cap to a single period's entered sick hours.
 */
export function calcSickLeaveForPeriod(
  employee: Employee,
  sickEnteredH: number,
  sickUsedBeforeH: number,
  settings: Settings,
): SickLeavePeriodResult {
  const capH = getSickCapForEmployee(employee, settings);
  const remainingBefore = Math.max(0, capH - sickUsedBeforeH);
  const paidH = Math.min(sickEnteredH, remainingBefore);
  const unpaidH = Math.max(0, sickEnteredH - paidH);
  const remainingAfterH = Math.max(0, remainingBefore - paidH);

  return {
    capH,
    usedBeforeH: sickUsedBeforeH,
    enteredH: sickEnteredH,
    paidH,
    unpaidH,
    remainingAfterH,
    capExceeded: unpaidH > 0,
  };
}
