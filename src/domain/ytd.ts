import { calcPeriod, getPeriodWageEligibleForFloor } from './payroll';
import { getPeriodIdsUpToInYear, getYearPeriods, parsePeriodId } from './periods';
import { getSickCapForEmployee } from './sickLeave';
import type {
  Client,
  CustomColumn,
  CustomValue,
  Employee,
  Entry,
  Holiday,
  Override,
  PeriodCalcResult,
  PeriodId,
  Reimbursement,
  Settings,
  YearCalcResult,
  YtdEmployeeSummary,
} from './types';

export interface CalcYtdInput {
  upToPeriodId: PeriodId;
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

/**
 * Computes YTD totals per employee across all periods in the same calendar year
 * up to and including `upToPeriodId`.
 */
export function calcYtdByEmployee(input: CalcYtdInput): Record<string, YtdEmployeeSummary> {
  const periodIds = getPeriodIdsUpToInYear(input.upToPeriodId);
  const summaryMap: Record<string, YtdEmployeeSummary> = {};

  for (const emp of input.employees) {
    if (emp.deleted) continue;
    const capH = getSickCapForEmployee(emp, input.settings);
    summaryMap[emp.id] = {
      employeeId: emp.id,
      employeeName: emp.name,
      employeeType: emp.type,
      totalPayCents: 0,
      workedH: 0,
      regH: 0,
      otH: 0,
      holidayH: 0,
      sickPaidH: 0,
      sickUnpaidH: 0,
      sickCapH: capH,
      sickRemainingH: capH,
      reimbCents: 0,
      cmTopUpCents: 0,
    };
  }

  let prevPeriodATotals: Record<string, number> = {};

  for (const periodId of periodIds) {
    const { half } = parsePeriodId(periodId);
    const periodResult = calcPeriod({
      periodId,
      employees: input.employees,
      clients: input.clients,
      entries: input.entries,
      allEntriesForSickYtd: input.entries,
      reimbursements: input.reimbursements,
      customColumns: input.customColumns,
      customValues: input.customValues,
      overrides: input.overrides,
      holidays: input.holidays,
      settings: input.settings,
      periodATotalsByEmployee: half === 'B' ? prevPeriodATotals : undefined,
    });

    if (half === 'A') {
      prevPeriodATotals = {};
      for (const row of periodResult.rows) {
        prevPeriodATotals[row.employeeId] = getPeriodWageEligibleForFloor(row);
      }
    }

    for (const row of periodResult.rows) {
      const acc = summaryMap[row.employeeId]!;
      acc.totalPayCents += row.totalPayCents;
      acc.workedH += row.workedH;
      acc.regH += row.regH;
      acc.otH += row.otH;
      acc.holidayH += row.holidayH;
      acc.sickPaidH += row.sickPaidH;
      acc.sickUnpaidH += row.sickUnpaidH;
      acc.sickRemainingH = row.sickRemainingAfterH;
      acc.reimbCents += row.reimbCents;
      acc.cmTopUpCents += row.cmTopUpCents;
    }
  }

  return summaryMap;
}

export interface CalcYearInput {
  year: number;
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

export function calcYear(input: CalcYearInput): YearCalcResult {
  const periodIds = getYearPeriods(input.year);
  const periods: PeriodCalcResult[] = [];
  const summaryMap: Record<string, YtdEmployeeSummary> = {};

  for (const emp of input.employees) {
    if (emp.deleted) continue;
    const capH = getSickCapForEmployee(emp, input.settings);
    summaryMap[emp.id] = {
      employeeId: emp.id,
      employeeName: emp.name,
      employeeType: emp.type,
      totalPayCents: 0,
      workedH: 0,
      regH: 0,
      otH: 0,
      holidayH: 0,
      sickPaidH: 0,
      sickUnpaidH: 0,
      sickCapH: capH,
      sickRemainingH: capH,
      reimbCents: 0,
      cmTopUpCents: 0,
    };
  }

  let prevPeriodATotals: Record<string, number> = {};
  let grandTotalCents = 0;
  let totalWorkedH = 0;

  for (const periodId of periodIds) {
    const { half } = parsePeriodId(periodId);
    const periodResult = calcPeriod({
      periodId,
      employees: input.employees,
      clients: input.clients,
      entries: input.entries,
      allEntriesForSickYtd: input.entries,
      reimbursements: input.reimbursements,
      customColumns: input.customColumns,
      customValues: input.customValues,
      overrides: input.overrides,
      holidays: input.holidays,
      settings: input.settings,
      periodATotalsByEmployee: half === 'B' ? prevPeriodATotals : undefined,
    });

    if (half === 'A') {
      prevPeriodATotals = {};
      for (const row of periodResult.rows) {
        prevPeriodATotals[row.employeeId] = row.totalPayCents;
      }
    }

    periods.push(periodResult);
    grandTotalCents += periodResult.totals.totalPayCents;
    totalWorkedH += periodResult.totals.workedH;

    for (const row of periodResult.rows) {
      const acc = summaryMap[row.employeeId]!;
      acc.totalPayCents += row.totalPayCents;
      acc.workedH += row.workedH;
      acc.regH += row.regH;
      acc.otH += row.otH;
      acc.holidayH += row.holidayH;
      acc.sickPaidH += row.sickPaidH;
      acc.sickUnpaidH += row.sickUnpaidH;
      acc.sickRemainingH = Math.max(0, acc.sickCapH - acc.sickPaidH);
      acc.reimbCents += row.reimbCents;
      acc.cmTopUpCents += row.cmTopUpCents;
    }
  }

  const byEmployee = Object.values(summaryMap).sort((a, b) =>
    a.employeeName.localeCompare(b.employeeName),
  );

  return {
    year: input.year,
    periods,
    byEmployee,
    grandTotalCents,
    totalWorkedH,
  };
}
