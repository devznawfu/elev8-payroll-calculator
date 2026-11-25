import { describe, expect, it } from 'vitest';
import { calcYear, calcYtdByEmployee } from '../ytd';
import {
  SEPT_2026_CLIENTS,
  SEPT_2026_CUSTOM_COLUMNS,
  SEPT_2026_CUSTOM_VALUES,
  SEPT_2026_EMPLOYEES,
  SEPT_2026_ENTRIES,
  SEPT_2026_HOLIDAYS,
  SEPT_2026_OVERRIDES,
  SEPT_2026_REIMBURSEMENTS,
  SEPT_2026_SETTINGS,
} from './fixtures/sept-2026';

describe('YTD and Year calculations', () => {
  it('computes YTD per employee up to Sept A and up to Sept B', () => {
    const deletedEmp = { ...SEPT_2026_EMPLOYEES[0]!, id: 'emp-deleted', deleted: true };
    const ytdA = calcYtdByEmployee({
      upToPeriodId: '2026-09-A',
      employees: [...SEPT_2026_EMPLOYEES, deletedEmp],
      clients: SEPT_2026_CLIENTS,
      entries: SEPT_2026_ENTRIES,
      reimbursements: SEPT_2026_REIMBURSEMENTS,
      customColumns: SEPT_2026_CUSTOM_COLUMNS,
      customValues: SEPT_2026_CUSTOM_VALUES,
      overrides: SEPT_2026_OVERRIDES,
      holidays: SEPT_2026_HOLIDAYS,
      settings: SEPT_2026_SETTINGS,
    });

    expect(ytdA['emp-alex']!.totalPayCents).toBe(251443);
    expect(ytdA['emp-taylor']!.totalPayCents).toBe(50500);
    expect(ytdA['emp-alex']!.sickRemainingH).toBe(4000);

    const ytdB = calcYtdByEmployee({
      upToPeriodId: '2026-09-B',
      employees: SEPT_2026_EMPLOYEES,
      clients: SEPT_2026_CLIENTS,
      entries: SEPT_2026_ENTRIES,
      reimbursements: SEPT_2026_REIMBURSEMENTS,
      customColumns: SEPT_2026_CUSTOM_COLUMNS,
      customValues: SEPT_2026_CUSTOM_VALUES,
      overrides: SEPT_2026_OVERRIDES,
      holidays: SEPT_2026_HOLIDAYS,
      settings: SEPT_2026_SETTINGS,
    });

    expect(ytdB['emp-alex']!.totalPayCents).toBe(251443 + 182750);
    expect(ytdB['emp-dana']!.totalPayCents).toBe(240000 + 306700);
  });

  it('computes full year totals across all 24 semi-monthly periods', () => {
    const deletedEmp = { ...SEPT_2026_EMPLOYEES[0]!, id: 'emp-deleted', deleted: true };
    const year2026 = calcYear({
      year: 2026,
      employees: [...SEPT_2026_EMPLOYEES, deletedEmp],
      clients: SEPT_2026_CLIENTS,
      entries: SEPT_2026_ENTRIES,
      reimbursements: SEPT_2026_REIMBURSEMENTS,
      customColumns: SEPT_2026_CUSTOM_COLUMNS,
      customValues: SEPT_2026_CUSTOM_VALUES,
      overrides: SEPT_2026_OVERRIDES,
      holidays: SEPT_2026_HOLIDAYS,
      settings: SEPT_2026_SETTINGS,
    });

    expect(year2026.periods).toHaveLength(24);
    expect(year2026.byEmployee).toHaveLength(SEPT_2026_EMPLOYEES.length);
    // Unused months (Jan–Aug, Oct–Dec) must not generate phantom CM floor top-ups
    expect(year2026.grandTotalCents).toBe(3007993);
  });
});
