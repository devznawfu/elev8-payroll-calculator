import { calcLinePayCents, formatHours, formatMoney } from './money';
import { comparePeriodIds, getMonthPeriods, parsePeriodId } from './periods';
import { calcSickLeaveForPeriod, calcSickPaidBeforePeriod } from './sickLeave';
import type {
  Client,
  CustomColumn,
  CustomValue,
  Employee,
  Entry,
  Holiday,
  MonthCalcResult,
  OverridableField,
  Override,
  OverrideDetail,
  PayFlag,
  PeriodCalcResult,
  PeriodId,
  PeriodTotals,
  Reimbursement,
  RowCalcResult,
  Settings,
} from './types';

/**
 * Returns the employee's rate (in cents/hr) effective for the given period.
 * Picks the latest rate schedule entry with effectiveFromPeriodId <= periodId.
 * Falls back to the earliest rate if all scheduled rates are after periodId, or 0 if none.
 */
export function getEffectiveRateCents(employee: Employee, periodId: PeriodId): number {
  if (employee.rates.length === 0) return 0;

  const sorted = [...employee.rates].sort((a, b) =>
    comparePeriodIds(a.effectiveFromPeriodId, b.effectiveFromPeriodId),
  );

  let effective = sorted[0]!.rateCents;
  for (const r of sorted) {
    if (comparePeriodIds(r.effectiveFromPeriodId, periodId) <= 0) {
      effective = r.rateCents;
    } else {
      break;
    }
  }
  return effective;
}

export interface CalcRowInput {
  employee: Employee;
  periodId: PeriodId;
  entries: readonly Entry[];
  allEntriesForSickYtd?: readonly Entry[];
  sickUsedBeforeOverrideH?: number;
  reimbursements: readonly Reimbursement[];
  customColumns: readonly CustomColumn[];
  customValues: readonly CustomValue[];
  overrides: readonly Override[];
  holidays: readonly Holiday[];
  settings: Settings;
  /**
   * For Case Manager monthly floor on period B: the employee's totalPayCents in period A
   * of the same month. When omitted on period B, defaults to 0.
   */
  periodATotalPayCents?: number;
  /**
   * Whether this period/month has any payroll activity. Prevents phantom CM top-ups
   * in unused historical/future months during YTD and Year rollups. Defaults to true.
   */
  periodHasActivity?: boolean;
}

export function calcRow(input: CalcRowInput): RowCalcResult {
  const {
    employee,
    periodId,
    entries,
    allEntriesForSickYtd,
    sickUsedBeforeOverrideH,
    reimbursements,
    customColumns,
    customValues,
    overrides,
    holidays,
    settings,
    periodATotalPayCents = 0,
    periodHasActivity = true,
  } = input;

  const holidayDates = new Set<string>(holidays.filter((h) => !h.deleted).map((h) => h.date));
  const empEntries = entries.filter(
    (e) => !e.deleted && e.periodId === periodId && e.employeeId === employee.id,
  );

  const clientHours: Record<string, number> = {};
  let clientTotalH = 0;
  let trainingH = 0;
  let sickEnteredH = 0;
  let holidayClientH = 0;
  let holidayTrainingH = 0;

  const flags: PayFlag[] = [];
  const seenKeys = new Set<string>();
  const duplicateKeys = new Set<string>();
  const dayTotals = new Map<string, number>();

  for (const entry of empEntries) {
    if (entry.hundredths > 0) {
      dayTotals.set(entry.date, (dayTotals.get(entry.date) ?? 0) + entry.hundredths);
      const dupKey = `${entry.date}|${entry.kind}|${entry.clientId ?? ''}`;
      if (seenKeys.has(dupKey)) {
        duplicateKeys.add(dupKey);
      } else {
        seenKeys.add(dupKey);
      }
    }

    if (entry.kind === 'client') {
      const cId = entry.clientId ?? 'unknown';
      clientHours[cId] = (clientHours[cId] ?? 0) + entry.hundredths;
      clientTotalH += entry.hundredths;
      if (holidayDates.has(entry.date)) {
        holidayClientH += entry.hundredths;
      }
    } else if (entry.kind === 'training') {
      trainingH += entry.hundredths;
      if (holidayDates.has(entry.date)) {
        holidayTrainingH += entry.hundredths;
      }
    } else if (entry.kind === 'sick') {
      sickEnteredH += entry.hundredths;
    }
  }

  const holidayH = holidayClientH + holidayTrainingH;

  for (const dupKey of duplicateKeys) {
    const [date, kind] = dupKey.split('|');
    flags.push({
      kind: 'duplicate_entry',
      severity: 'error',
      field: 'hours',
      date: date as Entry['date'],
      message: `Duplicate ${kind} entry on ${date}`,
    });
  }

  for (const [date, totalH] of dayTotals.entries()) {
    if (totalH > 2400) {
      flags.push({
        kind: 'extreme_day_hours',
        severity: 'error',
        field: 'hours',
        date: date as Entry['date'],
        message: `${formatHours(totalH)}h logged on ${date} (exceeds 24h/day — check for typo)`,
      });
    }
  }

  const workedH = clientTotalH + trainingH;

  let otH = 0;
  let regH = 0;

  if (employee.type === 'regular') {
    // Track client vs training holiday hours separately so turning both OT toggles OFF
    // never double-subtracts holiday training (#107), and cap OT at non-holiday hours
    // so hours are never double-paid at both OT and Holiday rates (#108).
    const otClientH = settings.holidayCountsTowardOt ? clientTotalH : clientTotalH - holidayClientH;
    const otTrainingH = settings.trainingCountsTowardOt
      ? settings.holidayCountsTowardOt
        ? trainingH
        : trainingH - holidayTrainingH
      : 0;
    const otEligibleH = otClientH + otTrainingH;
    const rawOtH = Math.max(0, otEligibleH - settings.otThresholdHundredths);
    otH = Math.min(rawOtH, Math.max(0, workedH - holidayH));
    regH = Math.max(0, workedH - otH - holidayH);
  } else {
    otH = 0;
    regH = Math.max(0, workedH - holidayH);
  }

  const sickUsedBeforeH =
    sickUsedBeforeOverrideH !== undefined
      ? sickUsedBeforeOverrideH
      : calcSickPaidBeforePeriod(employee, periodId, allEntriesForSickYtd ?? entries, settings);

  const sickResult = calcSickLeaveForPeriod(employee, sickEnteredH, sickUsedBeforeH, settings);
  if (sickResult.capExceeded) {
    flags.push({
      kind: 'sick_cap_exceeded',
      severity: 'warning',
      field: 'sick',
      message: `${formatHours(sickResult.unpaidH)} h unpaid (cap reached)`,
    });
  }

  const softWarningsOn = settings.softWarningsEnabled !== false;

  const rateCents = getEffectiveRateCents(employee, periodId);
  if (rateCents <= 0 && (workedH > 0 || sickEnteredH > 0)) {
    flags.push({
      kind: 'missing_rate',
      severity: 'error',
      field: 'rate',
      message: 'Hourly rate is $0.00 — verify rate schedule in Employees',
    });
  }

  if (softWarningsOn) {
    const regLimitH = settings.highPeriodHoursRegularH ?? 12000;
    const cmLimitH = Math.max(16000, regLimitH + 4000);
    const highPeriodLimitH = employee.type === 'case_manager' ? cmLimitH : regLimitH;
    if (workedH > highPeriodLimitH) {
      flags.push({
        kind: 'high_period_hours',
        severity: 'warning',
        field: 'hours',
        message: `High period total (${formatHours(workedH)}h) — double-check if accurate`,
      });
    }

    const otLimitH = settings.highOtHoursH ?? 2500;
    if (otH > otLimitH) {
      flags.push({
        kind: 'high_ot_hours',
        severity: 'warning',
        field: 'otPay',
        message: `High overtime (${formatHours(otH)}h OT) — double-check if accurate`,
      });
    }
  }

  const calculatedRegPayCents = calcLinePayCents(regH, rateCents, 1, 1);
  const calculatedOtPayCents = calcLinePayCents(
    otH,
    rateCents,
    settings.otMultiplierNum,
    settings.otMultiplierDen,
  );
  const calculatedHolidayPayCents = calcLinePayCents(
    holidayH,
    rateCents,
    settings.holidayMultiplierNum,
    settings.holidayMultiplierDen,
  );
  const calculatedSickPayCents = calcLinePayCents(sickResult.paidH, rateCents, 1, 1);

  const empOverrides = overrides.filter(
    (o) => !o.deleted && o.periodId === periodId && o.employeeId === employee.id,
  );
  const overrideMap = new Map<OverridableField, Override>();
  for (const ov of empOverrides) {
    overrideMap.set(ov.field, ov);
  }

  const appliedOverrides: Partial<Record<OverridableField, OverrideDetail>> = {};

  const applyFieldOverride = (field: OverridableField, calculatedCents: number): number => {
    const ov = overrideMap.get(field);
    if (!ov) return calculatedCents;
    appliedOverrides[field] = {
      field,
      calculatedCents,
      overriddenCents: ov.cents,
      note: ov.note,
    };
    flags.push({
      kind: 'override',
      severity: 'info',
      field,
      message: `Override on ${field}: ${ov.note} (calculated ${formatMoney(calculatedCents)})`,
    });
    return ov.cents;
  };

  const regPayCents = applyFieldOverride('regPay', calculatedRegPayCents);
  const otPayCents = applyFieldOverride('otPay', calculatedOtPayCents);
  const holidayPayCents = applyFieldOverride('holidayPay', calculatedHolidayPayCents);
  const sickPayCents = applyFieldOverride('sickPay', calculatedSickPayCents);

  const reimbCents = reimbursements
    .filter((r) => !r.deleted && r.periodId === periodId && r.employeeId === employee.id)
    .reduce((sum, r) => sum + r.cents, 0);

  const customColumnCents: Record<string, number> = {};
  let extrasCents = 0;
  let positiveEarningsExtrasCents = 0;
  const activeColMap = new Map<string, CustomColumn>();
  for (const col of customColumns) {
    if (!col.deleted) {
      activeColMap.set(col.id, col);
    }
  }

  for (const cv of customValues) {
    if (cv.deleted || cv.periodId !== periodId || cv.employeeId !== employee.id) continue;
    const col = activeColMap.get(cv.columnId);
    if (!col) continue;
    const signed = col.kind === 'deduction' ? -Math.abs(cv.cents) : cv.cents;
    customColumnCents[col.id] = (customColumnCents[col.id] ?? 0) + signed;
    extrasCents += signed;
    if (col.kind === 'earning' && signed > 0) {
      positiveEarningsExtrasCents += signed;
    }
  }

  const calculatedTotalPayBeforeTopUpCents =
    regPayCents + otPayCents + holidayPayCents + sickPayCents + reimbCents + extrasCents;

  // Wages eligible toward Case Manager guaranteed salary floor:
  // Excludes expense reimbursements (#104) and deductions (#105) so gas mileage is paid
  // ON TOP of the $5,000 floor and deductions are never cancelled by a matching top-up.
  const wagesBeforeTopUpCents =
    regPayCents + otPayCents + holidayPayCents + sickPayCents + positiveEarningsExtrasCents;

  // Case manager floor evaluation
  let cmTopUpCents = 0;
  const { half } = parsePeriodId(periodId);
  const empHasHistoricalActivity =
    workedH > 0 || sickEnteredH > 0 || (half === 'B' && periodATotalPayCents > 0);

  // Preserve historical CM floor top-ups even after a CM is deactivated (#103)
  if (
    periodHasActivity &&
    employee.type === 'case_manager' &&
    settings.cmFloorMode !== 'off' &&
    (employee.active || empHasHistoricalActivity)
  ) {
    const isZeroWork = workedH === 0 && sickEnteredH === 0 && periodATotalPayCents === 0;
    if (settings.cmFloorMode === 'monthly' && half === 'B') {
      const monthCombined = periodATotalPayCents + wagesBeforeTopUpCents;
      if (monthCombined < settings.cmMonthlyFloorCents) {
        cmTopUpCents = settings.cmMonthlyFloorCents - monthCombined;
        flags.push({
          kind: 'cm_below_floor',
          severity: 'info',
          field: 'cmTopUp',
          message: isZeroWork
            ? `0h worked — ${formatMoney(settings.cmMonthlyFloorCents)} floor top-up applied (override to $0 if unpaid leave)`
            : `Below ${formatMoney(settings.cmMonthlyFloorCents)} monthly floor (${formatMoney(monthCombined)} wages before top-up)`,
        });
      }
    } else if (settings.cmFloorMode === 'per_period') {
      const halfFloor = Math.round(settings.cmMonthlyFloorCents / 2);
      if (wagesBeforeTopUpCents < halfFloor) {
        cmTopUpCents = halfFloor - wagesBeforeTopUpCents;
        flags.push({
          kind: 'cm_below_floor',
          severity: 'info',
          field: 'cmTopUp',
          message: isZeroWork
            ? `0h worked — ${formatMoney(halfFloor)} period floor top-up applied (override to $0 if unpaid leave)`
            : `Below ${formatMoney(halfFloor)} period floor before top-up`,
        });
      }
    }
  }

  const calculatedTotalPayCents = calculatedTotalPayBeforeTopUpCents + cmTopUpCents;
  const totalPayCents = applyFieldOverride('totalPay', calculatedTotalPayCents);

  // If Total Pay is explicitly overridden (e.g. setting a 0h CM on unpaid leave to $0.00),
  // clear the unused calculated CM floor top-up so totals don't show a phantom top-up (#114).
  if (overrideMap.has('totalPay') && cmTopUpCents !== 0) {
    cmTopUpCents = 0;
    for (let i = flags.length - 1; i >= 0; i -= 1) {
      if (flags[i]?.kind === 'cm_below_floor') {
        flags.splice(i, 1);
      }
    }
  }

  if (totalPayCents < 0) {
    flags.push({
      kind: 'negative_pay',
      severity: 'error',
      field: 'totalPay',
      message: `Negative total pay (${formatMoney(totalPayCents)}) — deductions exceed gross`,
    });
  }

  if (softWarningsOn && employee.active && workedH === 0 && sickEnteredH === 0) {
    flags.push({
      kind: 'zero_hours',
      severity: 'warning',
      field: 'hours',
      message: 'Zero hours in active period',
    });
  }

  // Deterministic row fingerprint for one-click "Looks good" soft-warning acknowledgments.
  // Hard errors (severity === 'error') are NEVER suppressed; soft warnings auto-recheck if values
  // or warning thresholds change (#196).
  const regLimitH = settings.highPeriodHoursRegularH ?? 12000;
  const otLimitH = settings.highOtHoursH ?? 2500;
  const flagFingerprint = `${workedH}|${otH}|${sickEnteredH}|${totalPayCents}|${regLimitH}|${otLimitH}`;
  const ackKey = `${periodId}:${employee.id}`;
  const isSoftAcknowledged = settings.acknowledgedFlags?.[ackKey] === flagFingerprint;
  const activeFlags = isSoftAcknowledged
    ? flags.filter((f) => f.severity === 'error' || f.severity === 'info')
    : flags;

  return {
    employeeId: employee.id,
    employeeName: employee.name,
    employeeType: employee.type,
    rateCents,
    clientHours,
    clientTotalH,
    trainingH,
    sickEnteredH,
    sickPaidH: sickResult.paidH,
    sickUnpaidH: sickResult.unpaidH,
    sickUsedBeforeH,
    sickRemainingAfterH: sickResult.remainingAfterH,
    holidayH,
    workedH,
    regH,
    otH,
    calculatedRegPayCents,
    calculatedOtPayCents,
    calculatedHolidayPayCents,
    calculatedSickPayCents,
    calculatedTotalPayBeforeTopUpCents,
    regPayCents,
    otPayCents,
    holidayPayCents,
    sickPayCents,
    reimbCents,
    customColumnCents,
    extrasCents,
    cmTopUpCents,
    totalPayBeforeTopUpCents: calculatedTotalPayBeforeTopUpCents,
    totalPayCents,
    overrides: appliedOverrides,
    flags: activeFlags,
    hasFlags: activeFlags.length > 0,
    flagFingerprint,
  };
}

export interface CalcPeriodInput {
  periodId: PeriodId;
  employees: readonly Employee[];
  clients: readonly Client[];
  entries: readonly Entry[];
  allEntriesForSickYtd?: readonly Entry[];
  reimbursements: readonly Reimbursement[];
  customColumns: readonly CustomColumn[];
  customValues: readonly CustomValue[];
  overrides: readonly Override[];
  holidays: readonly Holiday[];
  settings: Settings;
  periodATotalsByEmployee?: Readonly<Record<string, number>>;
}

export function calcPeriod(input: CalcPeriodInput): PeriodCalcResult {
  const {
    periodId,
    employees,
    clients,
    entries,
    allEntriesForSickYtd,
    reimbursements,
    customColumns,
    customValues,
    overrides,
    holidays,
    settings,
    periodATotalsByEmployee,
  } = input;

  const periodEntries = entries.filter((e) => !e.deleted && e.periodId === periodId);
  const periodReimbs = reimbursements.filter((r) => !r.deleted && r.periodId === periodId);
  const periodCustomVals = customValues.filter((c) => !c.deleted && c.periodId === periodId);
  const periodOverrides = overrides.filter((o) => !o.deleted && o.periodId === periodId);

  const employeeIdsWithData = new Set<string>([
    ...periodEntries.map((e) => e.employeeId),
    ...periodReimbs.map((r) => r.employeeId),
    ...periodCustomVals.map((c) => c.employeeId),
    ...periodOverrides.map((o) => o.employeeId),
  ]);

  // Include active employees plus any inactive employee who has data in this historical period
  const visibleEmployees = employees
    .filter((emp) => !emp.deleted && (emp.active || employeeIdsWithData.has(emp.id)))
    .sort((a, b) => {
      const orderDiff = (a.order ?? 9999) - (b.order ?? 9999);
      return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
    });

  // If this is period B and monthly CM floor is enabled, compute period A wage totals if not provided
  const { year, month, half } = parsePeriodId(periodId);
  let resolvedPeriodATotals: Readonly<Record<string, number>> = periodATotalsByEmployee ?? {};
  if (half === 'B' && settings.cmFloorMode === 'monthly' && periodATotalsByEmployee === undefined) {
    const [periodAId] = getMonthPeriods(year, month);
    const periodAResult = calcPeriod({
      ...input,
      periodId: periodAId,
      periodATotalsByEmployee: {},
    });
    const map: Record<string, number> = {};
    for (const r of periodAResult.rows) {
      map[r.employeeId] = getPeriodWageEligibleForFloor(r);
    }
    resolvedPeriodATotals = map;
  }

  const periodHasAnyData = employeeIdsWithData.size > 0;
  const monthHasPeriodAData = Object.values(resolvedPeriodATotals).some((v) => v > 0);
  const periodHasActivity = periodHasAnyData || (half === 'B' && monthHasPeriodAData);

  const rows = visibleEmployees.map((employee) =>
    calcRow({
      employee,
      periodId,
      entries: periodEntries,
      allEntriesForSickYtd: allEntriesForSickYtd ?? entries,
      reimbursements: periodReimbs,
      customColumns,
      customValues: periodCustomVals,
      overrides: periodOverrides,
      holidays,
      settings,
      periodATotalPayCents: resolvedPeriodATotals[employee.id] ?? 0,
      periodHasActivity,
    }),
  );

  const clientHoursTotals: Record<string, number> = {};
  for (const c of clients) {
    if (!c.deleted) {
      clientHoursTotals[c.id] = 0;
    }
  }
  const customColTotals: Record<string, number> = {};
  for (const col of customColumns) {
    if (!col.deleted) {
      customColTotals[col.id] = 0;
    }
  }

  const totals: PeriodTotals = {
    clientHours: clientHoursTotals,
    clientTotalH: 0,
    trainingH: 0,
    sickEnteredH: 0,
    sickPaidH: 0,
    sickUnpaidH: 0,
    holidayH: 0,
    workedH: 0,
    regH: 0,
    otH: 0,
    regPayCents: 0,
    otPayCents: 0,
    holidayPayCents: 0,
    sickPayCents: 0,
    reimbCents: 0,
    customColumnCents: customColTotals,
    extrasCents: 0,
    cmTopUpCents: 0,
    totalPayCents: 0,
    paidEmployeeCount: 0,
    flagCount: 0,
  };

  for (const row of rows) {
    for (const [cId, hrs] of Object.entries(row.clientHours)) {
      totals.clientHours[cId] = (totals.clientHours[cId] ?? 0) + hrs;
    }
    for (const [colId, cents] of Object.entries(row.customColumnCents)) {
      totals.customColumnCents[colId] = (totals.customColumnCents[colId] ?? 0) + cents;
    }
    totals.clientTotalH += row.clientTotalH;
    totals.trainingH += row.trainingH;
    totals.sickEnteredH += row.sickEnteredH;
    totals.sickPaidH += row.sickPaidH;
    totals.sickUnpaidH += row.sickUnpaidH;
    totals.holidayH += row.holidayH;
    totals.workedH += row.workedH;
    totals.regH += row.regH;
    totals.otH += row.otH;
    totals.regPayCents += row.regPayCents;
    totals.otPayCents += row.otPayCents;
    totals.holidayPayCents += row.holidayPayCents;
    totals.sickPayCents += row.sickPayCents;
    totals.reimbCents += row.reimbCents;
    totals.extrasCents += row.extrasCents;
    totals.cmTopUpCents += row.cmTopUpCents;
    totals.totalPayCents += row.totalPayCents;
    if (row.totalPayCents > 0) {
      totals.paidEmployeeCount += 1;
    }
    totals.flagCount += row.flags.length;
  }

  return {
    periodId,
    rows,
    totals,
  };
}

export interface CalcMonthInput {
  year: number;
  month: number;
  employees: readonly Employee[];
  clients: readonly Client[];
  entries: readonly Entry[];
  reimbursements: readonly Reimbursement[];
  customColumns: readonly CustomColumn[];
  customValues: readonly CustomValue[];
  overrides: readonly Override[];
  holidays: readonly Holiday[];
  settings: Settings;
}

export function getPeriodWageEligibleForFloor(row: RowCalcResult): number {
  if (row.overrides.totalPay) {
    return row.totalPayCents;
  }
  const positiveExtras = Object.values(row.customColumnCents).reduce(
    (sum, c) => (c > 0 ? sum + c : sum),
    0,
  );
  return row.regPayCents + row.otPayCents + row.holidayPayCents + row.sickPayCents + positiveExtras;
}

export function calcMonth(input: CalcMonthInput): MonthCalcResult {
  const [periodAId, periodBId] = getMonthPeriods(input.year, input.month);
  const periodA = calcPeriod({
    ...input,
    periodId: periodAId,
    allEntriesForSickYtd: input.entries,
  });

  const periodATotalsByEmployee: Record<string, number> = {};
  for (const row of periodA.rows) {
    periodATotalsByEmployee[row.employeeId] = getPeriodWageEligibleForFloor(row);
  }

  const periodB = calcPeriod({
    ...input,
    periodId: periodBId,
    allEntriesForSickYtd: input.entries,
    periodATotalsByEmployee,
  });

  return {
    year: input.year,
    month: input.month,
    periodA,
    periodB,
    grandTotalCents: periodA.totals.totalPayCents + periodB.totals.totalPayCents,
    totalWorkedH: periodA.totals.workedH + periodB.totals.workedH,
  };
}
