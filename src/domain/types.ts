export type ISODate = `${number}-${string}-${string}`;
export type PeriodHalf = 'A' | 'B';
export type PeriodId = `${number}-${string}-${PeriodHalf}`;
export type EmployeeType = 'regular' | 'case_manager';
export type EntryKind = 'client' | 'training' | 'sick';
export type CustomColumnKind = 'earning' | 'deduction';
export type OverridableField = 'regPay' | 'otPay' | 'holidayPay' | 'sickPay' | 'totalPay';
export type SickYearBasis = 'calendar' | 'hire_anniversary';
export type CmFloorMode = 'monthly' | 'per_period' | 'off';

export interface SyncRecord {
  id: string;
  updatedAt: number;
  deleted: boolean;
}

export interface RateScheduleEntry {
  effectiveFromPeriodId: PeriodId;
  rateCents: number;
}

export interface Employee extends SyncRecord {
  name: string;
  type: EmployeeType;
  active: boolean;
  hireDate?: ISODate;
  rates: RateScheduleEntry[];
  order?: number;
}

export interface Client extends SyncRecord {
  code: string;
  name?: string;
  active: boolean;
  order: number;
}

export interface Holiday extends SyncRecord {
  date: ISODate;
  name: string;
}

export interface Period extends SyncRecord {
  id: PeriodId;
  start: ISODate;
  end: ISODate;
  notes?: string;
}

export interface Entry extends SyncRecord {
  periodId: PeriodId;
  employeeId: string;
  date: ISODate;
  kind: EntryKind;
  clientId?: string;
  hundredths: number;
}

export interface Reimbursement extends SyncRecord {
  periodId: PeriodId;
  employeeId: string;
  cents: number;
  note?: string;
}

export interface CustomColumn extends SyncRecord {
  label: string;
  kind: CustomColumnKind;
  active: boolean;
  order: number;
}

export interface CustomValue extends SyncRecord {
  periodId: PeriodId;
  employeeId: string;
  columnId: string;
  cents: number;
}

export interface Override extends SyncRecord {
  periodId: PeriodId;
  employeeId: string;
  field: OverridableField;
  cents: number;
  note: string;
}

export interface Settings extends SyncRecord {
  id: 'app-settings';
  otThresholdHundredths: number;
  otMultiplierNum: number;
  otMultiplierDen: number;
  holidayMultiplierNum: number;
  holidayMultiplierDen: number;
  holidayCountsTowardOt: boolean;
  trainingCountsTowardOt: boolean;
  sickCapHundredths: number;
  sickYearBasis: SickYearBasis;
  sickCaseManagersEligible: boolean;
  cmMonthlyFloorCents: number;
  cmFloorMode: CmFloorMode;
  /** Toggle soft "take a close look" heads-ups (high hours, high OT, 0h) while keeping hard error checks always on */
  softWarningsEnabled?: boolean;
  /** Soft warning threshold for Regular DSP hours in one kinsenas (hundredths, default 12000 = 120h) */
  highPeriodHoursRegularH?: number;
  /** Soft warning threshold for OT hours in one kinsenas (hundredths, default 2500 = 25h) */
  highOtHoursH?: number;
  /** Per-period acknowledged soft-warning fingerprints keyed by `${periodId}:${employeeId}` */
  acknowledgedFlags?: Record<string, string>;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'app-settings',
  updatedAt: 0,
  deleted: false,
  otThresholdHundredths: 8660,
  otMultiplierNum: 3,
  otMultiplierDen: 2,
  holidayMultiplierNum: 3,
  holidayMultiplierDen: 2,
  holidayCountsTowardOt: true,
  trainingCountsTowardOt: true,
  sickCapHundredths: 4000,
  sickYearBasis: 'calendar',
  sickCaseManagersEligible: true,
  cmMonthlyFloorCents: 500000,
  cmFloorMode: 'monthly',
  softWarningsEnabled: true,
  highPeriodHoursRegularH: 12000,
  highOtHoursH: 2500,
  acknowledgedFlags: {},
};

export type PayFlagKind =
  | 'sick_cap_exceeded'
  | 'zero_hours'
  | 'override'
  | 'cm_below_floor'
  | 'duplicate_entry'
  | 'extreme_day_hours'
  | 'high_period_hours'
  | 'high_ot_hours'
  | 'missing_rate'
  | 'negative_pay';

export type PayFlagSeverity = 'error' | 'warning' | 'info';

export interface PayFlag {
  kind: PayFlagKind;
  severity?: PayFlagSeverity;
  field?: OverridableField | 'sick' | 'cmTopUp' | 'hours' | 'rate';
  date?: ISODate;
  message: string;
}

export interface OverrideDetail {
  field: OverridableField;
  calculatedCents: number;
  overriddenCents: number;
  note: string;
}

export interface RowCalcResult {
  employeeId: string;
  employeeName: string;
  employeeType: EmployeeType;
  rateCents: number;
  clientHours: Record<string, number>;
  clientTotalH: number;
  trainingH: number;
  sickEnteredH: number;
  sickPaidH: number;
  sickUnpaidH: number;
  sickUsedBeforeH: number;
  sickRemainingAfterH: number;
  holidayH: number;
  workedH: number;
  regH: number;
  otH: number;
  calculatedRegPayCents: number;
  calculatedOtPayCents: number;
  calculatedHolidayPayCents: number;
  calculatedSickPayCents: number;
  calculatedTotalPayBeforeTopUpCents: number;
  regPayCents: number;
  otPayCents: number;
  holidayPayCents: number;
  sickPayCents: number;
  reimbCents: number;
  customColumnCents: Record<string, number>;
  extrasCents: number;
  cmTopUpCents: number;
  totalPayBeforeTopUpCents: number;
  totalPayCents: number;
  overrides: Partial<Record<OverridableField, OverrideDetail>>;
  flags: PayFlag[];
  hasFlags: boolean;
  /** Deterministic fingerprint of row values used for auto-rechecking "Looks good" acknowledgments */
  flagFingerprint?: string;
}

export interface PeriodTotals {
  clientHours: Record<string, number>;
  clientTotalH: number;
  trainingH: number;
  sickEnteredH: number;
  sickPaidH: number;
  sickUnpaidH: number;
  holidayH: number;
  workedH: number;
  regH: number;
  otH: number;
  regPayCents: number;
  otPayCents: number;
  holidayPayCents: number;
  sickPayCents: number;
  reimbCents: number;
  customColumnCents: Record<string, number>;
  extrasCents: number;
  cmTopUpCents: number;
  totalPayCents: number;
  paidEmployeeCount: number;
  flagCount: number;
}

export interface PeriodCalcResult {
  periodId: PeriodId;
  rows: RowCalcResult[];
  totals: PeriodTotals;
}

export interface MonthCalcResult {
  year: number;
  month: number;
  periodA: PeriodCalcResult;
  periodB: PeriodCalcResult;
  grandTotalCents: number;
  totalWorkedH: number;
}

export interface YtdEmployeeSummary {
  employeeId: string;
  employeeName: string;
  employeeType: EmployeeType;
  totalPayCents: number;
  workedH: number;
  regH: number;
  otH: number;
  holidayH: number;
  sickPaidH: number;
  sickUnpaidH: number;
  sickCapH: number;
  sickRemainingH: number;
  reimbCents: number;
  cmTopUpCents: number;
}

export interface YearCalcResult {
  year: number;
  periods: PeriodCalcResult[];
  byEmployee: YtdEmployeeSummary[];
  grandTotalCents: number;
  totalWorkedH: number;
}
