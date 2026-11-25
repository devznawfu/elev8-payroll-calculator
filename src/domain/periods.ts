import type { ISODate, Period, PeriodHalf, PeriodId } from './types';

const MONTH_NAMES_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sept',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month: ${month}`);
  }
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] as number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function makeISODate(year: number, month: number, day: number): ISODate {
  return `${year}-${pad2(month)}-${pad2(day)}` as ISODate;
}

export function parseISODate(date: ISODate): { year: number; month: number; day: number } {
  const parts = date.split('-');
  if (parts.length !== 3) {
    throw new Error(`Invalid ISODate: ${date}`);
  }
  const year = Number.parseInt(parts[0] as string, 10);
  const month = Number.parseInt(parts[1] as string, 10);
  const day = Number.parseInt(parts[2] as string, 10);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw new Error(`Invalid ISODate: ${date}`);
  }
  return { year, month, day };
}

export function makePeriodId(year: number, month: number, half: PeriodHalf): PeriodId {
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month: ${month}`);
  }
  return `${year}-${pad2(month)}-${half}` as PeriodId;
}

export function parsePeriodId(periodId: PeriodId): {
  year: number;
  month: number;
  half: PeriodHalf;
} {
  const match = /^(\d{4})-(\d{2})-(A|B)$/.exec(periodId);
  if (!match) {
    throw new Error(`Invalid PeriodId: ${periodId}`);
  }
  const year = Number.parseInt(match[1] as string, 10);
  const month = Number.parseInt(match[2] as string, 10);
  const half = match[3] as PeriodHalf;
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in PeriodId: ${periodId}`);
  }
  return { year, month, half };
}

export function getPeriodRange(periodId: PeriodId): { start: ISODate; end: ISODate } {
  const { year, month, half } = parsePeriodId(periodId);
  if (half === 'A') {
    return {
      start: makeISODate(year, month, 1),
      end: makeISODate(year, month, 15),
    };
  }
  return {
    start: makeISODate(year, month, 16),
    end: makeISODate(year, month, daysInMonth(year, month)),
  };
}

export function getPeriodDates(periodId: PeriodId): ISODate[] {
  const { year, month, half } = parsePeriodId(periodId);
  const startDay = half === 'A' ? 1 : 16;
  const endDay = half === 'A' ? 15 : daysInMonth(year, month);
  const dates: ISODate[] = [];
  for (let d = startDay; d <= endDay; d += 1) {
    dates.push(makeISODate(year, month, d));
  }
  return dates;
}

export function dateToPeriodId(date: ISODate): PeriodId {
  const { year, month, day } = parseISODate(date);
  return makePeriodId(year, month, day <= 15 ? 'A' : 'B');
}

export function comparePeriodIds(a: PeriodId, b: PeriodId): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function nextPeriodId(periodId: PeriodId): PeriodId {
  const { year, month, half } = parsePeriodId(periodId);
  if (half === 'A') {
    return makePeriodId(year, month, 'B');
  }
  if (month === 12) {
    return makePeriodId(year + 1, 1, 'A');
  }
  return makePeriodId(year, month + 1, 'A');
}

export function prevPeriodId(periodId: PeriodId): PeriodId {
  const { year, month, half } = parsePeriodId(periodId);
  if (half === 'B') {
    return makePeriodId(year, month, 'A');
  }
  if (month === 1) {
    return makePeriodId(year - 1, 12, 'B');
  }
  return makePeriodId(year, month - 1, 'B');
}

export function getMonthPeriods(year: number, month: number): [PeriodId, PeriodId] {
  return [makePeriodId(year, month, 'A'), makePeriodId(year, month, 'B')];
}

export function getYearPeriods(year: number): PeriodId[] {
  const result: PeriodId[] = [];
  for (let month = 1; month <= 12; month += 1) {
    result.push(makePeriodId(year, month, 'A'));
    result.push(makePeriodId(year, month, 'B'));
  }
  return result;
}

export function getPriorPeriodIdsInYear(periodId: PeriodId): PeriodId[] {
  const { year } = parsePeriodId(periodId);
  return getYearPeriods(year).filter((p) => comparePeriodIds(p, periodId) < 0);
}

export function getPeriodIdsUpToInYear(periodId: PeriodId): PeriodId[] {
  const { year } = parsePeriodId(periodId);
  return getYearPeriods(year).filter((p) => comparePeriodIds(p, periodId) <= 0);
}

export function formatPeriodLabel(periodId: PeriodId, style: 'short' | 'full' = 'short'): string {
  const { year, month, half } = parsePeriodId(periodId);
  const monthName = style === 'full' ? MONTH_NAMES_FULL[month - 1] : MONTH_NAMES_SHORT[month - 1];
  const startDay = half === 'A' ? 1 : 16;
  const endDay = half === 'A' ? 15 : daysInMonth(year, month);
  return `${monthName} ${startDay}–${endDay}, ${year}`;
}

export function formatMonthLabel(
  year: number,
  month: number,
  style: 'short' | 'full' = 'full',
): string {
  const monthName = style === 'full' ? MONTH_NAMES_FULL[month - 1] : MONTH_NAMES_SHORT[month - 1];
  return `${monthName} ${year}`;
}

export function formatShortDate(date: ISODate): string {
  const { year, month, day } = parseISODate(date);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()] ?? '';
  const monthName = MONTH_NAMES_SHORT[month - 1] ?? '';
  return `${weekday}, ${monthName} ${day}`;
}

export function createPeriodRecord(periodId: PeriodId, updatedAt = Date.now()): Period {
  const { start, end } = getPeriodRange(periodId);
  return {
    id: periodId,
    start,
    end,
    updatedAt,
    deleted: false,
  };
}

export function getCurrentPeriodId(now = new Date()): PeriodId {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  return makePeriodId(year, month, day <= 15 ? 'A' : 'B');
}
