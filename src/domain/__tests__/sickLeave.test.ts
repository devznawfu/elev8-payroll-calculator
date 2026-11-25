import { describe, expect, it } from 'vitest';
import {
  calcSickLeaveForPeriod,
  calcSickPaidBeforePeriod,
  getSickCapForEmployee,
  getSickYearWindow,
} from '../sickLeave';
import { DEFAULT_SETTINGS, type Employee, type Entry, type Settings } from '../types';

const regularEmp: Employee = {
  id: 'e1',
  name: 'Regular DSP',
  type: 'regular',
  active: true,
  hireDate: '2025-05-10',
  rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
  updatedAt: 1,
  deleted: false,
};

const cmEmp: Employee = {
  ...regularEmp,
  id: 'e2',
  name: 'CM DSP',
  type: 'case_manager',
};

describe('sickLeave', () => {
  it('caps sick leave at 40h: 30h used YTD + 16h entered -> 10h paid, 6h unpaid, flag raised', () => {
    const res = calcSickLeaveForPeriod(regularEmp, 1600, 3000, DEFAULT_SETTINGS);
    expect(res.paidH).toBe(1000);
    expect(res.unpaidH).toBe(600);
    expect(res.remainingAfterH).toBe(0);
    expect(res.capExceeded).toBe(true);
  });

  it('tracks prior paid sick hours across earlier periods in the calendar year', () => {
    const entries: Entry[] = [
      {
        id: 's1',
        periodId: '2026-02-A',
        employeeId: 'e1',
        date: '2026-02-04',
        kind: 'sick',
        hundredths: 1600,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 's2',
        periodId: '2026-05-B',
        employeeId: 'e1',
        date: '2026-05-20',
        kind: 'sick',
        hundredths: 1400,
        updatedAt: 1,
        deleted: false,
      },
      // Deleted entry, other employee, future period, and previous year must be ignored
      {
        id: 's-del',
        periodId: '2026-03-A',
        employeeId: 'e1',
        date: '2026-03-03',
        kind: 'sick',
        hundredths: 800,
        updatedAt: 1,
        deleted: true,
      },
      {
        id: 's-other',
        periodId: '2026-03-A',
        employeeId: 'e2',
        date: '2026-03-03',
        kind: 'sick',
        hundredths: 800,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 's-cur',
        periodId: '2026-09-A',
        employeeId: 'e1',
        date: '2026-09-02',
        kind: 'sick',
        hundredths: 1600,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 's-prev-yr',
        periodId: '2025-12-B',
        employeeId: 'e1',
        date: '2025-12-20',
        kind: 'sick',
        hundredths: 2000,
        updatedAt: 1,
        deleted: false,
      },
    ];

    const usedBefore = calcSickPaidBeforePeriod(regularEmp, '2026-09-A', entries, DEFAULT_SETTINGS);
    expect(usedBefore).toBe(3000);
  });

  it('supports hire_anniversary sick year basis and case manager ineligibility setting', () => {
    const annivSettings: Settings = {
      ...DEFAULT_SETTINGS,
      sickYearBasis: 'hire_anniversary',
      sickCaseManagersEligible: false,
    };

    expect(getSickYearWindow(regularEmp, '2026-06-A', annivSettings)).toEqual({
      start: '2026-05-10',
      end: '2027-05-10',
    });
    expect(getSickYearWindow(regularEmp, '2026-05-B', annivSettings)).toEqual({
      start: '2026-05-10',
      end: '2027-05-10',
    });
    expect(getSickYearWindow(regularEmp, '2026-05-A', annivSettings)).toEqual({
      start: '2025-05-10',
      end: '2026-05-10',
    });
    expect(getSickYearWindow(regularEmp, '2026-04-A', annivSettings)).toEqual({
      start: '2025-05-10',
      end: '2026-05-10',
    });

    expect(getSickCapForEmployee(cmEmp, annivSettings)).toBe(0);
    expect(calcSickPaidBeforePeriod(cmEmp, '2026-09-A', [], annivSettings)).toBe(0);
  });

  it('excludes next anniversary date and resets mid-period on hire anniversary (#109, #110)', () => {
    const annivSettings: Settings = {
      ...DEFAULT_SETTINGS,
      sickYearBasis: 'hire_anniversary',
    };

    const entries: Entry[] = [
      // Prior benefit year (2025-05-10 .. 2026-05-09): 32h used
      {
        id: 'old-yr',
        periodId: '2026-02-A',
        employeeId: 'e1',
        date: '2026-02-10',
        kind: 'sick',
        hundredths: 3200,
        updatedAt: 1,
        deleted: false,
      },
      // Mid-period entry AFTER May 10 anniversary inside 2026-05-A
      {
        id: 'new-yr-mid',
        periodId: '2026-05-A',
        employeeId: 'e1',
        date: '2026-05-12',
        kind: 'sick',
        hundredths: 800,
        updatedAt: 1,
        deleted: false,
      },
    ];

    // Should reset to 0 prior hours for the 2026-05-10..2027-05-10 benefit year
    expect(calcSickPaidBeforePeriod(regularEmp, '2026-05-A', entries, annivSettings)).toBe(0);
    // And in June, only the 8h taken on 2026-05-12 counts (not the 32h from Feb 2026)
    expect(calcSickPaidBeforePeriod(regularEmp, '2026-06-A', entries, annivSettings)).toBe(800);
  });
});
