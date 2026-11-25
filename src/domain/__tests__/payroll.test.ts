import { describe, expect, it } from 'vitest';
import { calcMonth, calcPeriod, calcRow, getEffectiveRateCents } from '../payroll';
import {
  DEFAULT_SETTINGS,
  type CustomColumn,
  type CustomValue,
  type Employee,
  type Entry,
  type Override,
  type Settings,
} from '../types';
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

describe('payroll calculations — Sept 2026 fixture & rules (§11)', () => {
  it('matches Alex Rivera Sept A: 99 h C3, 23.5 h holiday, $21.50 -> $2,514.43', () => {
    const periodA = calcPeriod({
      periodId: '2026-09-A',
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

    const alex = periodA.rows.find((r) => r.employeeId === 'emp-alex')!;
    expect(alex.regH).toBe(6310);
    expect(alex.regPayCents).toBe(135665);
    expect(alex.otH).toBe(1240);
    expect(alex.otPayCents).toBe(39990);
    expect(alex.holidayH).toBe(2350);
    expect(alex.holidayPayCents).toBe(75788);
    expect(alex.totalPayCents).toBe(251443);
  });

  it('matches Taylor Kim Sept A: 19.25 h C4, 12 h holiday, $20 -> $505.00', () => {
    const periodA = calcPeriod({
      periodId: '2026-09-A',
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

    const taylor = periodA.rows.find((r) => r.employeeId === 'emp-taylor')!;
    expect(taylor.regH).toBe(725);
    expect(taylor.regPayCents).toBe(14500);
    expect(taylor.holidayH).toBe(1200);
    expect(taylor.holidayPayCents).toBe(36000);
    expect(taylor.totalPayCents).toBe(50500);
  });

  it('matches Dana ($3,067.00), Morgan ($2,118.00), Sept A ($15,059.43), Sept B ($15,020.50), and Sept Month ($30,079.93)', () => {
    const septMonth = calcMonth({
      year: 2026,
      month: 9,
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

    const danaB = septMonth.periodB.rows.find((r) => r.employeeId === 'emp-dana')!;
    expect(danaB.totalPayCents).toBe(306700);
    expect(danaB.otH).toBe(0);
    expect(danaB.reimbCents).toBe(2700);

    const morganB = septMonth.periodB.rows.find((r) => r.employeeId === 'emp-morgan')!;
    expect(morganB.totalPayCents).toBe(211800);
    expect(morganB.reimbCents).toBe(1800);

    expect(septMonth.periodA.totals.totalPayCents).toBe(1505943);
    expect(septMonth.periodB.totals.totalPayCents).toBe(1502050);
    expect(septMonth.grandTotalCents).toBe(3007993);
  });

  it('excludes sick hours from OT threshold: 80 worked + 10 sick -> OT 0', () => {
    const emp = SEPT_2026_EMPLOYEES[5]!; // Taylor Kim, regular, $20
    const entries: Entry[] = [
      {
        id: 'w1',
        periodId: '2026-10-A',
        employeeId: emp.id,
        date: '2026-10-01',
        kind: 'client',
        clientId: 'client-c4',
        hundredths: 8000,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 's1',
        periodId: '2026-10-A',
        employeeId: emp.id,
        date: '2026-10-05',
        kind: 'sick',
        hundredths: 1000,
        updatedAt: 1,
        deleted: false,
      },
    ];

    const row = calcRow({
      employee: emp,
      periodId: '2026-10-A',
      entries,
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    expect(row.workedH).toBe(8000);
    expect(row.otH).toBe(0);
    expect(row.regH).toBe(8000);
    expect(row.sickPaidH).toBe(1000);
    expect(row.totalPayCents).toBe(180000);
  });

  it('raises sick cap flag when 30 h used YTD and 16 h entered', () => {
    const emp = SEPT_2026_EMPLOYEES[5]!;
    const entries: Entry[] = [
      {
        id: 's-prior',
        periodId: '2026-04-A',
        employeeId: emp.id,
        date: '2026-04-02',
        kind: 'sick',
        hundredths: 3000,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 's-cur',
        periodId: '2026-10-A',
        employeeId: emp.id,
        date: '2026-10-02',
        kind: 'sick',
        hundredths: 1600,
        updatedAt: 1,
        deleted: false,
      },
    ];

    const row = calcRow({
      employee: emp,
      periodId: '2026-10-A',
      entries,
      allEntriesForSickYtd: entries,
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    expect(row.sickPaidH).toBe(1000);
    expect(row.sickUnpaidH).toBe(600);
    expect(row.sickPayCents).toBe(20000);
    expect(
      row.flags.some((f) => f.kind === 'sick_cap_exceeded' && f.message.includes('6 h unpaid')),
    ).toBe(true);
  });

  it('applies Case Manager monthly floor on period B: A $2,000 + B $2,500 -> top-up $500.00', () => {
    const cm = SEPT_2026_EMPLOYEES[2]!; // Dana Morales, $20/hr CM
    const entries: Entry[] = [
      {
        id: 'cm-a',
        periodId: '2026-10-A',
        employeeId: cm.id,
        date: '2026-10-02',
        kind: 'client',
        clientId: 'client-c2',
        hundredths: 10000,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'cm-b',
        periodId: '2026-10-B',
        employeeId: cm.id,
        date: '2026-10-18',
        kind: 'client',
        clientId: 'client-c2',
        hundredths: 12500,
        updatedAt: 1,
        deleted: false,
      },
    ];

    const periodB = calcPeriod({
      periodId: '2026-10-B',
      employees: [cm],
      clients: SEPT_2026_CLIENTS,
      entries,
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    const rowB = periodB.rows[0]!;
    expect(rowB.totalPayBeforeTopUpCents).toBe(250000);
    expect(rowB.cmTopUpCents).toBe(50000);
    expect(rowB.totalPayCents).toBe(300000);
    expect(rowB.flags.some((f) => f.kind === 'cm_below_floor')).toBe(true);
  });

  it('applies rate changes starting from effective period (Oct A old rate, Oct B new rate)', () => {
    const emp: Employee = {
      id: 'emp-rate',
      name: 'Rate Test',
      type: 'regular',
      active: true,
      rates: [
        { effectiveFromPeriodId: '2026-01-A', rateCents: 2000 },
        { effectiveFromPeriodId: '2026-10-B', rateCents: 2250 },
      ],
      updatedAt: 1,
      deleted: false,
    };

    expect(getEffectiveRateCents(emp, '2026-10-A')).toBe(2000);
    expect(getEffectiveRateCents(emp, '2026-10-B')).toBe(2250);
    expect(getEffectiveRateCents(emp, '2026-11-A')).toBe(2250);
    expect(getEffectiveRateCents({ ...emp, rates: [] }, '2026-10-A')).toBe(0);
  });

  it('supports overrides, custom earning/deduction columns, duplicate & zero-hours flags, and configurable OT/CM settings', () => {
    const emp = SEPT_2026_EMPLOYEES[5]!; // Taylor Kim
    const cols: CustomColumn[] = [
      {
        id: 'c-bonus',
        label: 'Bonus',
        kind: 'earning',
        active: true,
        order: 0,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'c-adv',
        label: 'Advance',
        kind: 'deduction',
        active: true,
        order: 1,
        updatedAt: 1,
        deleted: false,
      },
    ];
    const vals: CustomValue[] = [
      {
        id: 'cv-1',
        periodId: '2026-11-A',
        employeeId: emp.id,
        columnId: 'c-bonus',
        cents: 15000,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'cv-2',
        periodId: '2026-11-A',
        employeeId: emp.id,
        columnId: 'c-adv',
        cents: 5000,
        updatedAt: 1,
        deleted: false,
      },
    ];
    const entries: Entry[] = [
      // Duplicate entries on same date/client/kind + training on holiday
      {
        id: 'd1',
        periodId: '2026-11-A',
        employeeId: emp.id,
        date: '2026-11-11',
        kind: 'client',
        clientId: 'client-c4',
        hundredths: 800,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'd2',
        periodId: '2026-11-A',
        employeeId: emp.id,
        date: '2026-11-11',
        kind: 'client',
        clientId: 'client-c4',
        hundredths: 400,
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'd3',
        periodId: '2026-11-A',
        employeeId: emp.id,
        date: '2026-11-11',
        kind: 'training',
        hundredths: 200,
        updatedAt: 1,
        deleted: false,
      },
    ];
    const overrides: Override[] = [
      {
        id: 'ov-1',
        periodId: '2026-11-A',
        employeeId: emp.id,
        field: 'holidayPay',
        cents: 45000,
        note: 'Manual adjustment',
        updatedAt: 1,
        deleted: false,
      },
    ];
    const holidays = [
      {
        id: 'h-vet',
        date: '2026-11-11' as const,
        name: 'Veterans Day',
        updatedAt: 1,
        deleted: false,
      },
    ];

    const customSettings: Settings = {
      ...DEFAULT_SETTINGS,
      holidayCountsTowardOt: false,
      trainingCountsTowardOt: false,
      cmFloorMode: 'per_period',
    };

    const row = calcRow({
      employee: emp,
      periodId: '2026-11-A',
      entries,
      reimbursements: [],
      customColumns: cols,
      customValues: vals,
      overrides,
      holidays,
      settings: customSettings,
    });

    expect(row.holidayH).toBe(1400);
    expect(row.holidayPayCents).toBe(45000);
    expect(row.extrasCents).toBe(10000); // +150 - 50
    expect(row.totalPayCents).toBe(55000);
    expect(row.flags.some((f) => f.kind === 'duplicate_entry')).toBe(true);
    expect(row.flags.some((f) => f.kind === 'override')).toBe(true);

    // Zero-hours flag & per_period CM floor
    const cm = SEPT_2026_EMPLOYEES[2]!;
    const cmZeroRow = calcRow({
      employee: cm,
      periodId: '2026-11-A',
      entries: [],
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: customSettings,
    });
    expect(cmZeroRow.cmTopUpCents).toBe(250000);
    expect(cmZeroRow.flags.some((f) => f.kind === 'zero_hours')).toBe(true);
    expect(cmZeroRow.flags.some((f) => f.kind === 'cm_below_floor')).toBe(true);

    // Also test calcPeriod aggregating custom columns + sickUsedBeforeOverrideH in calcRow
    const periodWithCustom = calcPeriod({
      periodId: '2026-11-A',
      employees: [emp],
      clients: SEPT_2026_CLIENTS,
      entries,
      reimbursements: [],
      customColumns: cols,
      customValues: vals,
      overrides,
      holidays,
      settings: customSettings,
    });
    expect(periodWithCustom.totals.customColumnCents['c-bonus']).toBe(15000);
    expect(periodWithCustom.totals.customColumnCents['c-adv']).toBe(-5000);
    expect(periodWithCustom.totals.extrasCents).toBe(10000);

    const rowWithSickOverride = calcRow({
      employee: emp,
      periodId: '2026-11-A',
      entries: [
        {
          id: 's-ov',
          periodId: '2026-11-A',
          employeeId: emp.id,
          date: '2026-11-02',
          kind: 'sick',
          hundredths: 1600,
          updatedAt: 1,
          deleted: false,
        },
      ],
      sickUsedBeforeOverrideH: 3000,
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });
    expect(rowWithSickOverride.sickPaidH).toBe(1000);
    expect(rowWithSickOverride.sickUnpaidH).toBe(600);
  });

  it('flags data irregularities: >24h single day, high period/OT hours, missing rate, and negative net pay', () => {
    const noRateEmp: Employee = {
      id: 'emp-norate',
      name: 'Anomaly Test',
      type: 'regular',
      active: true,
      rates: [],
      updatedAt: 1,
      deleted: false,
    };

    const advCol: CustomColumn = {
      id: 'c-big-ded',
      label: 'Advance',
      kind: 'deduction',
      active: true,
      order: 0,
      updatedAt: 1,
      deleted: false,
    };

    const row = calcRow({
      employee: noRateEmp,
      periodId: '2026-10-A',
      entries: [
        {
          id: 'an-1',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          date: '2026-10-02',
          kind: 'client',
          clientId: 'client-c1',
          hundredths: 2800, // 28h in one day (>24h error)
          updatedAt: 1,
          deleted: false,
        },
        {
          id: 'an-2',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          date: '2026-10-03',
          kind: 'client',
          clientId: 'client-c1',
          hundredths: 10000, // pushes period total to 128h (>120h) and OT to 41.4h (>25h)
          updatedAt: 1,
          deleted: false,
        },
      ],
      reimbursements: [],
      customColumns: [advCol],
      customValues: [
        {
          id: 'cv-neg',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          columnId: advCol.id,
          cents: 5000,
          updatedAt: 1,
          deleted: false,
        },
      ],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    expect(row.flags.some((f) => f.kind === 'extreme_day_hours' && f.severity === 'error')).toBe(
      true,
    );
    expect(row.flags.some((f) => f.kind === 'missing_rate' && f.severity === 'error')).toBe(true);
    expect(row.flags.some((f) => f.kind === 'high_period_hours' && f.severity === 'warning')).toBe(
      true,
    );
    expect(row.flags.some((f) => f.kind === 'high_ot_hours' && f.severity === 'warning')).toBe(
      true,
    );
    expect(row.flags.some((f) => f.kind === 'negative_pay' && f.severity === 'error')).toBe(true);

    // Acknowledging soft warnings hides warnings for that exact fingerprint,
    // NEVER suppresses hard errors, and auto-rechecks when hours change.
    const ackedRow = calcRow({
      employee: noRateEmp,
      periodId: '2026-10-A',
      entries: [
        {
          id: 'an-1',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          date: '2026-10-02',
          kind: 'client',
          clientId: 'client-c1',
          hundredths: 2800,
          updatedAt: 1,
          deleted: false,
        },
        {
          id: 'an-2',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          date: '2026-10-03',
          kind: 'client',
          clientId: 'client-c1',
          hundredths: 10000,
          updatedAt: 1,
          deleted: false,
        },
      ],
      reimbursements: [],
      customColumns: [advCol],
      customValues: [
        {
          id: 'cv-neg',
          periodId: '2026-10-A',
          employeeId: noRateEmp.id,
          columnId: advCol.id,
          cents: 5000,
          updatedAt: 1,
          deleted: false,
        },
      ],
      overrides: [],
      holidays: [],
      settings: {
        ...DEFAULT_SETTINGS,
        acknowledgedFlags: { [`2026-10-A:${noRateEmp.id}`]: row.flagFingerprint! },
      },
    });
    expect(ackedRow.flags.some((f) => f.severity === 'warning')).toBe(false);
    expect(ackedRow.flags.some((f) => f.kind === 'extreme_day_hours')).toBe(true);
    expect(ackedRow.flags.some((f) => f.kind === 'missing_rate')).toBe(true);

    // Turning off softWarningsEnabled suppresses soft warnings while keeping hard errors
    const hardOnlyRow = calcRow({
      employee: noRateEmp,
      periodId: '2026-10-A',
      entries: [],
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays: [],
      settings: { ...DEFAULT_SETTINGS, softWarningsEnabled: false },
    });
    expect(hardOnlyRow.flags.some((f) => f.kind === 'zero_hours')).toBe(false);
  });

  it('hardens CM floor against deactivation, reimbursements, and deductions (#103, #104, #105)', () => {
    const inactiveCm: Employee = {
      ...SEPT_2026_EMPLOYEES[2]!, // Dana Morales $20/hr CM
      active: false, // deactivated later
    };
    const advCol: CustomColumn = {
      id: 'col-adv',
      label: 'Advance',
      kind: 'deduction',
      active: true,
      order: 0,
      updatedAt: 1,
      deleted: false,
    };
    const entries: Entry[] = [
      {
        id: 'cm-h-a',
        periodId: '2026-10-A',
        employeeId: inactiveCm.id,
        date: '2026-10-02',
        kind: 'client',
        clientId: 'client-c2',
        hundredths: 10000, // $2,000
        updatedAt: 1,
        deleted: false,
      },
      {
        id: 'cm-h-b',
        periodId: '2026-10-B',
        employeeId: inactiveCm.id,
        date: '2026-10-18',
        kind: 'client',
        clientId: 'client-c2',
        hundredths: 13500, // $2,700 -> total wages $4,700 -> top-up MUST be $300
        updatedAt: 1,
        deleted: false,
      },
    ];

    const periodB = calcPeriod({
      periodId: '2026-10-B',
      employees: [inactiveCm],
      clients: SEPT_2026_CLIENTS,
      entries,
      reimbursements: [
        {
          id: 'r-gas',
          periodId: '2026-10-B',
          employeeId: inactiveCm.id,
          cents: 20000, // $200 gas reimbursement paid ON TOP of floor
          updatedAt: 1,
          deleted: false,
        },
      ],
      customColumns: [advCol],
      customValues: [
        {
          id: 'cv-adv',
          periodId: '2026-10-B',
          employeeId: inactiveCm.id,
          columnId: advCol.id,
          cents: 10000, // -$100 deduction applied AFTER floor
          updatedAt: 1,
          deleted: false,
        },
      ],
      overrides: [],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    const rowB = periodB.rows[0]!;
    // Wages = $2,000 (A) + $2,700 (B) = $4,700 -> $300 top-up even though CM is now inactive
    expect(rowB.cmTopUpCents).toBe(30000);
    // Period B total = $2,700 wages + $300 top-up + $200 reimb - $100 advance = $3,100
    expect(rowB.totalPayCents).toBe(310000);
  });

  it('prevents OT double-subtraction on holiday training and OT/Holiday double-pay (#107, #108)', () => {
    const emp = SEPT_2026_EMPLOYEES[5]!; // Taylor Kim, regular, $20/hr
    const holidays = [
      { id: 'h1', date: '2026-11-11' as const, name: 'Veterans Day', updatedAt: 1, deleted: false },
    ];
    // #107: 90h client (non-holiday) + 8h training ON holiday, with BOTH toggles OFF
    // OT eligible = 90h client -> 90 - 86.6 = 3.4h OT (must NOT subtract the 8h holiday training!)
    const row107 = calcRow({
      employee: emp,
      periodId: '2026-11-A',
      entries: [
        {
          id: 'c1',
          periodId: '2026-11-A',
          employeeId: emp.id,
          date: '2026-11-02',
          kind: 'client',
          clientId: 'client-c4',
          hundredths: 9000,
          updatedAt: 1,
          deleted: false,
        },
        {
          id: 't1',
          periodId: '2026-11-A',
          employeeId: emp.id,
          date: '2026-11-11',
          kind: 'training',
          hundredths: 800,
          updatedAt: 1,
          deleted: false,
        },
      ],
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays,
      settings: {
        ...DEFAULT_SETTINGS,
        holidayCountsTowardOt: false,
        trainingCountsTowardOt: false,
      },
    });
    expect(row107.otH).toBe(340);
    expect(row107.holidayH).toBe(800);
    expect(row107.regH + row107.otH + row107.holidayH).toBe(row107.workedH);

    // #108: All 90h worked on holidays with holidayCountsTowardOt = true -> must NOT double-pay 3.4h!
    const row108 = calcRow({
      employee: emp,
      periodId: '2026-11-A',
      entries: [
        {
          id: 'h-all',
          periodId: '2026-11-A',
          employeeId: emp.id,
          date: '2026-11-11',
          kind: 'client',
          clientId: 'client-c4',
          hundredths: 9000,
          updatedAt: 1,
          deleted: false,
        },
      ],
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [],
      holidays,
      settings: DEFAULT_SETTINGS,
    });
    expect(row108.holidayH).toBe(9000);
    expect(row108.otH).toBe(0);
    expect(row108.regH).toBe(0);
    expect(row108.regH + row108.otH + row108.holidayH).toBe(row108.workedH);
  });

  it('clears unused CM floor top-up when Total Pay is manually overridden (#114)', () => {
    const cm = SEPT_2026_EMPLOYEES[2]!;
    const row = calcRow({
      employee: cm,
      periodId: '2026-10-B',
      entries: [],
      reimbursements: [],
      customColumns: [],
      customValues: [],
      overrides: [
        {
          id: 'ov-cm-unpaid',
          periodId: '2026-10-B',
          employeeId: cm.id,
          field: 'totalPay',
          cents: 0,
          note: 'Unpaid leave all month',
          updatedAt: 1,
          deleted: false,
        },
      ],
      holidays: [],
      settings: DEFAULT_SETTINGS,
    });

    expect(row.totalPayCents).toBe(0);
    expect(row.cmTopUpCents).toBe(0);
    expect(row.flags.some((f) => f.kind === 'cm_below_floor')).toBe(false);
    expect(row.overrides.totalPay?.calculatedCents).toBe(500000);
  });
});
