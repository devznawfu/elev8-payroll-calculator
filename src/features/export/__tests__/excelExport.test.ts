import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calcMonth, calcPeriod, calcYear } from '../../../domain';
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
} from '../../../domain/__tests__/fixtures/sept-2026';
import { buildMonthWorkbook, buildPeriodWorkbook, buildYearWorkbook } from '../excelExport';

describe('ExcelJS formula export (§10)', () => {
  it('writes real ROUND and SUM formulas matching Sept A totals ($15,059.43)', async () => {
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

    const wb = buildPeriodWorkbook({
      periodId: '2026-09-A',
      periodResult: periodA,
      clients: SEPT_2026_CLIENTS,
      customColumns: SEPT_2026_CUSTOM_COLUMNS,
      settings: SEPT_2026_SETTINGS,
    });

    // Round-trip through xlsx buffer to ensure valid workbook serialization
    const buf = await wb.xlsx.writeBuffer();
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buf);

    const ws = reloaded.getWorksheet('2026-09-A')!;
    expect(ws).toBeDefined();
    expect(ws.getCell('A1').value).toBe('Elev8 SLS Payroll for September 1–15, 2026');

    // Alex Rivera is row 4 (row 1 title, row 2 group, row 3 headers, row 4 first employee)
    const alexRow = ws.getRow(4);
    expect(alexRow.getCell(1).value).toBe('Alex Rivera');

    // Check formulas exist for Total Reg Hrs, Reg Pay, OT Hrs, OT Pay, Holiday Pay, Sick Pay, Total Pay
    const regPayVal = alexRow.getCell(10).value as ExcelJS.CellFormulaValue;
    expect(regPayVal.formula).toMatch(/^ROUND\(/);
    expect(regPayVal.result).toBe(1356.65);

    const totalPayVal = alexRow.getCell(17).value as ExcelJS.CellFormulaValue;
    expect(totalPayVal.formula).toMatch(/^ROUND\(SUM\(/);
    expect(totalPayVal.result).toBe(2514.43);

    // Totals row is row 12 (4 + 8 employees) with cached result for iOS/Numbers preview (#169)
    const totalsRow = ws.getRow(12);
    expect(totalsRow.getCell(1).value).toBe('TOTALS');
    const grandTotalFormula = totalsRow.getCell(17).value as ExcelJS.CellFormulaValue;
    expect(grandTotalFormula.formula).toBe('ROUND(SUM(Q4:Q11),2)');
    expect(grandTotalFormula.result).toBe(15059.43);
  });

  it('stacks Period A + Period B with a live Month Payroll formula ($30,079.93)', async () => {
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

    const wb = buildMonthWorkbook({
      monthResult: septMonth,
      clients: SEPT_2026_CLIENTS,
      customColumns: SEPT_2026_CUSTOM_COLUMNS,
      settings: SEPT_2026_SETTINGS,
    });

    const ws = wb.getWorksheet('September 2026')!;
    expect(ws).toBeDefined();
    // Last row has "September 2026 Payroll" and formula summing both period total cells
    const lastRow = ws.getRow(ws.rowCount);
    expect(lastRow.getCell(1).value).toBe('September 2026 Payroll');
    const monthFormula = lastRow.getCell(2).value as ExcelJS.CellFormulaValue;
    expect(monthFormula.formula).toMatch(/^ROUND\(Q\d+\+Q\d+,2\)$/);
    expect(monthFormula.result).toBe(30079.93);
  });

  it('builds annual YTD workbook with cached Totals formulas and landscape print setup (#160, #174)', () => {
    const year2026 = calcYear({
      year: 2026,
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

    const wb = buildYearWorkbook(year2026);
    const ws = wb.getWorksheet('2026 YTD')!;
    expect(ws).toBeDefined();
    expect(ws.pageSetup.orientation).toBe('landscape');
    expect(ws.pageSetup.fitToWidth).toBe(1);

    const totalsRow = ws.getRow(3 + year2026.byEmployee.length);
    expect(totalsRow.getCell(1).value).toBe('TOTALS');
    const grandCell = totalsRow.getCell(10).value as ExcelJS.CellFormulaValue;
    expect(grandCell.formula).toMatch(/^ROUND\(SUM\(J3:J\d+\),2\)$/);
    expect(grandCell.result).toBe(30079.93);
  });
});
