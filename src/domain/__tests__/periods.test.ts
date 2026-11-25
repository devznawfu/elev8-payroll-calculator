import { describe, expect, it } from 'vitest';
import {
  comparePeriodIds,
  createPeriodRecord,
  dateToPeriodId,
  daysInMonth,
  formatMonthLabel,
  formatPeriodLabel,
  formatShortDate,
  getCurrentPeriodId,
  getMonthPeriods,
  getPeriodDates,
  getPeriodIdsUpToInYear,
  getPeriodRange,
  getPriorPeriodIdsInYear,
  getYearPeriods,
  isLeapYear,
  makePeriodId,
  nextPeriodId,
  parseISODate,
  parsePeriodId,
  prevPeriodId,
} from '../periods';
import type { ISODate, PeriodId } from '../types';

describe('periods', () => {
  it('computes leap years and month lengths including Feb 2028', () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);

    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2026, 10)).toBe(31);
    expect(() => daysInMonth(2026, 13)).toThrow();
    expect(() => daysInMonth(2026, 0)).toThrow();
  });

  it('computes period ranges for Oct B (16-31) and Feb 2028 B (16-29)', () => {
    expect(getPeriodRange('2026-10-B')).toEqual({ start: '2026-10-16', end: '2026-10-31' });
    expect(getPeriodRange('2028-02-B')).toEqual({ start: '2028-02-16', end: '2028-02-29' });
    expect(getPeriodRange('2026-09-A')).toEqual({ start: '2026-09-01', end: '2026-09-15' });
    expect(getPeriodRange('2026-09-B')).toEqual({ start: '2026-09-16', end: '2026-09-30' });
  });

  it('enumerates all dates in a period and maps dates back to PeriodId', () => {
    const octBDates = getPeriodDates('2026-10-B');
    expect(octBDates).toHaveLength(16);
    expect(octBDates[0]).toBe('2026-10-16');
    expect(octBDates[octBDates.length - 1]).toBe('2026-10-31');

    const septADates = getPeriodDates('2026-09-A');
    expect(septADates).toHaveLength(15);

    expect(dateToPeriodId('2026-09-15')).toBe('2026-09-A');
    expect(dateToPeriodId('2026-09-16')).toBe('2026-09-B');
  });

  it('navigates next/prev periods across month and year boundaries', () => {
    expect(nextPeriodId('2026-09-A')).toBe('2026-09-B');
    expect(nextPeriodId('2026-09-B')).toBe('2026-10-A');
    expect(nextPeriodId('2026-12-B')).toBe('2027-01-A');

    expect(prevPeriodId('2026-09-B')).toBe('2026-09-A');
    expect(prevPeriodId('2026-10-A')).toBe('2026-09-B');
    expect(prevPeriodId('2026-01-A')).toBe('2025-12-B');

    expect(comparePeriodIds('2026-09-A', '2026-09-A')).toBe(0);
    expect(comparePeriodIds('2026-09-A', '2026-09-B')).toBe(-1);
    expect(comparePeriodIds('2026-10-A', '2026-09-B')).toBe(1);
  });

  it('generates year/month period lists, labels, and records', () => {
    expect(getMonthPeriods(2026, 9)).toEqual(['2026-09-A', '2026-09-B']);
    expect(getYearPeriods(2026)).toHaveLength(24);
    expect(getPriorPeriodIdsInYear('2026-02-A')).toEqual(['2026-01-A', '2026-01-B']);
    expect(getPeriodIdsUpToInYear('2026-02-A')).toEqual(['2026-01-A', '2026-01-B', '2026-02-A']);

    expect(formatPeriodLabel('2026-09-A', 'short')).toBe('Sept 1–15, 2026');
    expect(formatPeriodLabel('2026-09-A', 'full')).toBe('September 1–15, 2026');
    expect(formatPeriodLabel('2028-02-B', 'short')).toBe('Feb 16–29, 2028');
    expect(formatMonthLabel(2026, 9, 'full')).toBe('September 2026');
    expect(formatMonthLabel(2026, 9, 'short')).toBe('Sept 2026');
    expect(formatShortDate('2026-09-07')).toBe('Mon, Sept 7');

    const rec = createPeriodRecord('2026-09-A', 1234);
    expect(rec).toEqual({
      id: '2026-09-A',
      start: '2026-09-01',
      end: '2026-09-15',
      updatedAt: 1234,
      deleted: false,
    });

    expect(getCurrentPeriodId(new Date(2026, 8, 10))).toBe('2026-09-A');
    expect(getCurrentPeriodId(new Date(2026, 8, 20))).toBe('2026-09-B');
  });

  it('validates invalid period ids and ISO dates', () => {
    expect(() => makePeriodId(2026, 0, 'A')).toThrow();
    expect(() => parsePeriodId('invalid' as PeriodId)).toThrow();
    expect(() => parsePeriodId('2026-13-A' as PeriodId)).toThrow();
    expect(() => parseISODate('bad-date' as ISODate)).toThrow();
    expect(() => parseISODate('2026-xx-01' as ISODate)).toThrow();
  });
});
