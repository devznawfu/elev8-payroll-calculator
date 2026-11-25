import {
  DEFAULT_SETTINGS,
  type Client,
  type CustomColumn,
  type CustomValue,
  type Employee,
  type Entry,
  type Holiday,
  type Override,
  type Reimbursement,
  type Settings,
} from '../../types';

const TS = 1788220800000; // 2026-09-01T00:00:00Z

/**
 * September 2026 anonymized reference fixture.
 *
 * Uses fictional employee names and generic client codes (C1–C4) while preserving
 * exact semi-monthly payroll math, holiday/OT splits, Case Manager rules, and totals
 * ($15,059.43 Sept A, $15,020.50 Sept B, $30,079.93 month total).
 */
export const SEPT_2026_CLIENTS: Client[] = [
  {
    id: 'client-c1',
    code: 'C1',
    name: 'Client C1',
    active: true,
    order: 0,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'client-c2',
    code: 'C2',
    name: 'Client C2',
    active: true,
    order: 1,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'client-c3',
    code: 'C3',
    name: 'Client C3',
    active: true,
    order: 2,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'client-c4',
    code: 'C4',
    name: 'Client C4',
    active: true,
    order: 3,
    updatedAt: TS,
    deleted: false,
  },
];

export const SEPT_2026_EMPLOYEES: Employee[] = [
  {
    id: 'emp-alex',
    name: 'Alex Rivera',
    type: 'regular',
    active: true,
    order: 0,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2150 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-sam',
    name: 'Sam Reyes',
    type: 'regular',
    active: true,
    order: 1,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2150 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-dana',
    name: 'Dana Morales',
    type: 'case_manager',
    active: true,
    order: 2,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-casey',
    name: 'Casey Lin',
    type: 'case_manager',
    active: true,
    order: 3,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-morgan',
    name: 'Morgan Cruz',
    type: 'case_manager',
    active: true,
    order: 4,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-taylor',
    name: 'Taylor Kim',
    type: 'regular',
    active: true,
    order: 5,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-jamie',
    name: 'Jamie Patel',
    type: 'regular',
    active: true,
    order: 6,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'emp-riley',
    name: 'Riley Chen',
    type: 'regular',
    active: true,
    order: 7,
    rates: [{ effectiveFromPeriodId: '2026-01-A', rateCents: 2000 }],
    updatedAt: TS,
    deleted: false,
  },
];

export const SEPT_2026_HOLIDAYS: Holiday[] = [
  { id: 'hol-2026-09-07', date: '2026-09-07', name: 'Labor Day', updatedAt: TS, deleted: false },
  {
    id: 'hol-2026-09-09',
    date: '2026-09-09',
    name: 'Holiday Shift Day',
    updatedAt: TS,
    deleted: false,
  },
];

/** Distributes total hundredths evenly across realistic <=16h daily shifts on the given dates */
function spreadShifts(params: {
  idPrefix: string;
  periodId: '2026-09-A' | '2026-09-B';
  employeeId: string;
  clientId: string;
  dates: readonly `${number}-${string}-${string}`[];
  totalHundredths: number;
}): Entry[] {
  const { idPrefix, periodId, employeeId, clientId, dates, totalHundredths } = params;
  const count = dates.length;
  // Split into clean 0.25h (25 hundredths) increments where possible, putting remainder on last day
  const base = Math.floor(totalHundredths / count / 25) * 25;
  let remaining = totalHundredths;
  return dates.map((date, idx) => {
    const h = idx === count - 1 ? remaining : base;
    remaining -= h;
    return {
      id: `${idPrefix}-${idx + 1}`,
      periodId,
      employeeId,
      date,
      kind: 'client',
      clientId,
      hundredths: h,
      updatedAt: TS,
      deleted: false,
    };
  });
}

// Non-holiday dates in Sept A (excludes 2026-09-07 and 2026-09-09)
const SEPT_A_WORKDAYS = [
  '2026-09-01',
  '2026-09-02',
  '2026-09-03',
  '2026-09-04',
  '2026-09-05',
  '2026-09-08',
  '2026-09-10',
  '2026-09-11',
  '2026-09-12',
  '2026-09-14',
  '2026-09-15',
] as const;

const SEPT_B_WORKDAYS = [
  '2026-09-16',
  '2026-09-17',
  '2026-09-18',
  '2026-09-19',
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-09-24',
  '2026-09-25',
  '2026-09-26',
  '2026-09-28',
  '2026-09-29',
] as const;

export const SEPT_2026_ENTRIES: Entry[] = [
  // --- Sept A (2026-09-A) ---
  // Alex Rivera: 99 h C3 total, 23.5 h on holidays (12 on 09-07 + 11.5 on 09-09), 75.5 h non-holiday
  // -> reg 63.1 h ($1,356.65) + OT 12.4 h ($399.90) + holiday 23.5 h ($757.88) = $2,514.43
  {
    id: 'e-a-alex-1',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-01',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-2',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-02',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-3',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-03',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-4',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-04',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-5',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-05',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-6',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-06',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1550,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-h1',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-07',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-alex-h2',
    periodId: '2026-09-A',
    employeeId: 'emp-alex',
    date: '2026-09-09',
    kind: 'client',
    clientId: 'client-c3',
    hundredths: 1150,
    updatedAt: TS,
    deleted: false,
  },

  // Taylor Kim: 19.25 h C4, 12 h on holiday -> reg 7.25 h ($145.00) + hol 12 h ($360.00) = $505.00
  {
    id: 'e-a-taylor-1',
    periodId: '2026-09-A',
    employeeId: 'emp-taylor',
    date: '2026-09-04',
    kind: 'client',
    clientId: 'client-c4',
    hundredths: 725,
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'e-a-taylor-h1',
    periodId: '2026-09-A',
    employeeId: 'emp-taylor',
    date: '2026-09-07',
    kind: 'client',
    clientId: 'client-c4',
    hundredths: 1200,
    updatedAt: TS,
    deleted: false,
  },

  // Dana Morales (CM): 120 h C2 -> $2,400.00 (10 × 12h shifts)
  ...spreadShifts({
    idPrefix: 'e-a-dana',
    periodId: '2026-09-A',
    employeeId: 'emp-dana',
    clientId: 'client-c2',
    dates: SEPT_A_WORKDAYS.slice(0, 10),
    totalHundredths: 12000,
  }),

  // Casey Lin (CM): 135 h C1 -> $2,700.00 (10 realistic shifts <= 14h)
  ...spreadShifts({
    idPrefix: 'e-a-casey',
    periodId: '2026-09-A',
    employeeId: 'emp-casey',
    clientId: 'client-c1',
    dates: SEPT_A_WORKDAYS.slice(0, 10),
    totalHundredths: 13500,
  }),

  // Morgan Cruz (CM): 145 h C4 -> $2,900.00 (11 realistic shifts <= 14h)
  ...spreadShifts({
    idPrefix: 'e-a-morgan',
    periodId: '2026-09-A',
    employeeId: 'emp-morgan',
    clientId: 'client-c4',
    dates: SEPT_A_WORKDAYS,
    totalHundredths: 14500,
  }),

  // Sam Reyes ($21.50): 80 h C3 -> $1,720.00 (10 × 8h shifts)
  ...spreadShifts({
    idPrefix: 'e-a-sam',
    periodId: '2026-09-A',
    employeeId: 'emp-sam',
    clientId: 'client-c3',
    dates: SEPT_A_WORKDAYS.slice(0, 10),
    totalHundredths: 8000,
  }),

  // Jamie Patel ($20): 80 h C1 -> $1,600.00 (10 × 8h shifts)
  ...spreadShifts({
    idPrefix: 'e-a-jamie',
    periodId: '2026-09-A',
    employeeId: 'emp-jamie',
    clientId: 'client-c1',
    dates: SEPT_A_WORKDAYS.slice(0, 10),
    totalHundredths: 8000,
  }),

  // Riley Chen ($20): 36 h C1 -> $720.00 (4 × 9h shifts)
  ...spreadShifts({
    idPrefix: 'e-a-riley',
    periodId: '2026-09-A',
    employeeId: 'emp-riley',
    clientId: 'client-c1',
    dates: SEPT_A_WORKDAYS.slice(0, 4),
    totalHundredths: 3600,
  }),

  // --- Sept B (2026-09-B) ---
  // Dana Morales (CM): 144 h C2 + 8 h training, reimb $27 -> $3,067.00
  ...spreadShifts({
    idPrefix: 'e-b-dana',
    periodId: '2026-09-B',
    employeeId: 'emp-dana',
    clientId: 'client-c2',
    dates: SEPT_B_WORKDAYS.slice(0, 10),
    totalHundredths: 14400,
  }),
  {
    id: 'e-b-dana-t',
    periodId: '2026-09-B',
    employeeId: 'emp-dana',
    date: '2026-09-28',
    kind: 'training',
    hundredths: 800,
    updatedAt: TS,
    deleted: false,
  },

  // Morgan Cruz (CM): 97 h C4 + 8 h training, reimb $18 -> $2,118.00
  ...spreadShifts({
    idPrefix: 'e-b-morgan',
    periodId: '2026-09-B',
    employeeId: 'emp-morgan',
    clientId: 'client-c4',
    dates: SEPT_B_WORKDAYS.slice(0, 8),
    totalHundredths: 9700,
  }),
  {
    id: 'e-b-morgan-t',
    periodId: '2026-09-B',
    employeeId: 'emp-morgan',
    date: '2026-09-28',
    kind: 'training',
    hundredths: 800,
    updatedAt: TS,
    deleted: false,
  },

  // Casey Lin (CM): 125 h C1 -> $2,500.00
  ...spreadShifts({
    idPrefix: 'e-b-casey',
    periodId: '2026-09-B',
    employeeId: 'emp-casey',
    clientId: 'client-c1',
    dates: SEPT_B_WORKDAYS.slice(0, 10),
    totalHundredths: 12500,
  }),

  // Alex Rivera ($21.50): 85 h C3 -> $1,827.50
  ...spreadShifts({
    idPrefix: 'e-b-alex',
    periodId: '2026-09-B',
    employeeId: 'emp-alex',
    clientId: 'client-c3',
    dates: SEPT_B_WORKDAYS.slice(0, 10),
    totalHundredths: 8500,
  }),

  // Sam Reyes ($21.50): 80 h C3 -> $1,720.00
  ...spreadShifts({
    idPrefix: 'e-b-sam',
    periodId: '2026-09-B',
    employeeId: 'emp-sam',
    clientId: 'client-c3',
    dates: SEPT_B_WORKDAYS.slice(0, 10),
    totalHundredths: 8000,
  }),

  // Taylor Kim ($20): 40 h C4 -> $800.00
  ...spreadShifts({
    idPrefix: 'e-b-taylor',
    periodId: '2026-09-B',
    employeeId: 'emp-taylor',
    clientId: 'client-c4',
    dates: SEPT_B_WORKDAYS.slice(0, 5),
    totalHundredths: 4000,
  }),

  // Jamie Patel ($20): 80 h C1 -> $1,600.00
  ...spreadShifts({
    idPrefix: 'e-b-jamie',
    periodId: '2026-09-B',
    employeeId: 'emp-jamie',
    clientId: 'client-c1',
    dates: SEPT_B_WORKDAYS.slice(0, 10),
    totalHundredths: 8000,
  }),

  // Riley Chen ($20): 69.4 h C1 -> $1,388.00
  ...spreadShifts({
    idPrefix: 'e-b-riley',
    periodId: '2026-09-B',
    employeeId: 'emp-riley',
    clientId: 'client-c1',
    dates: SEPT_B_WORKDAYS.slice(0, 8),
    totalHundredths: 6940,
  }),
];

export const SEPT_2026_REIMBURSEMENTS: Reimbursement[] = [
  {
    id: 'reimb-b-dana',
    periodId: '2026-09-B',
    employeeId: 'emp-dana',
    cents: 2700,
    note: 'Mileage reimbursement',
    updatedAt: TS,
    deleted: false,
  },
  {
    id: 'reimb-b-morgan',
    periodId: '2026-09-B',
    employeeId: 'emp-morgan',
    cents: 1800,
    note: 'Mileage reimbursement',
    updatedAt: TS,
    deleted: false,
  },
];

export const SEPT_2026_CUSTOM_COLUMNS: CustomColumn[] = [];
export const SEPT_2026_CUSTOM_VALUES: CustomValue[] = [];
export const SEPT_2026_OVERRIDES: Override[] = [];
export const SEPT_2026_SETTINGS: Settings = { ...DEFAULT_SETTINGS, updatedAt: TS };
