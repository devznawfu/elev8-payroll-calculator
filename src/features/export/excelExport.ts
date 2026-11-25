import ExcelJS from 'exceljs';
import {
  formatMonthLabel,
  formatPeriodLabel,
  hundredthsToHours,
  type Client,
  type CustomColumn,
  type MonthCalcResult,
  type PeriodCalcResult,
  type PeriodId,
  type Settings,
  type YearCalcResult,
  type YtdEmployeeSummary,
} from '../../domain';

const CURRENCY_FMT = '"$"#,##0.00_);[Red]("$"#,##0.00)';
const HOURS_FMT = '#,##0.##';

/** Prevent Excel formula injection if a user-typed name/label begins with =, +, -, or @ (#175) */
function safeExcelText(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function applyLandscapePrintSetup(ws: ExcelJS.Worksheet): void {
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

function colLetter(colNumber: number): string {
  let n = colNumber;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

interface SheetBlockOptions {
  worksheet: ExcelJS.Worksheet;
  startRow: number;
  title: string;
  periodResult: PeriodCalcResult;
  clients: Client[];
  customColumns: CustomColumn[];
  ytdByEmployee?: Record<string, YtdEmployeeSummary>;
  settings: Settings;
  forceCmTopUpCol?: boolean;
}

/**
 * Writes one payroll period table with live Excel formulas (wrapped in ROUND(...,2))
 * and returns the totals row index and Total Pay column letter.
 */
function writePeriodBlock(opts: SheetBlockOptions): {
  nextRow: number;
  totalsRow: number;
  totalPayColLetter: string;
} {
  const {
    worksheet,
    startRow,
    title,
    periodResult,
    clients,
    customColumns,
    ytdByEmployee,
    settings,
    forceCmTopUpCol = false,
  } = opts;

  const hasCmTopUp = forceCmTopUpCol || periodResult.rows.some((r) => r.cmTopUpCents > 0);
  const otThresholdHours = hundredthsToHours(settings.otThresholdHundredths);
  const otMult = settings.otMultiplierNum / settings.otMultiplierDen;
  const holMult = settings.holidayMultiplierNum / settings.holidayMultiplierDen;

  // Build column map in exact §7 sheet order
  const headers: string[] = [
    'Name of DSP',
    ...clients.map((c) => safeExcelText(c.code)),
    'Training Hrs',
    'Sick Hrs (Paid)',
    'Total Reg Hrs',
    'Rate/Hr',
    'Reg Pay',
    'OT Hrs',
    'OT Pay',
    'Holiday Hrs',
    'Holiday Pay',
    'Sick Pay',
    'Mileage/Misc/Reimb',
    ...customColumns.map((c) => safeExcelText(c.label)),
    ...(hasCmTopUp ? ['Salary Floor Top-Up'] : []),
    'Total Pay',
    ...(ytdByEmployee ? ['YTD'] : []),
  ];

  const totalCols = headers.length;
  const clientStartCol = 2;
  const clientEndCol = 1 + clients.length;
  const trainingCol = clientEndCol + 1;
  const sickHrsCol = trainingCol + 1;
  const regHrsCol = sickHrsCol + 1;
  const rateCol = regHrsCol + 1;
  const regPayCol = rateCol + 1;
  const otHrsCol = regPayCol + 1;
  const otPayCol = otHrsCol + 1;
  const holHrsCol = otPayCol + 1;
  const holPayCol = holHrsCol + 1;
  const sickPayCol = holPayCol + 1;
  const reimbCol = sickPayCol + 1;
  const customStartCol = reimbCol + 1;
  const customEndCol = reimbCol + customColumns.length;
  const cmTopUpCol = hasCmTopUp ? customEndCol + 1 : -1;
  const totalPayCol = hasCmTopUp ? cmTopUpCol + 1 : customEndCol + 1;
  const ytdCol = ytdByEmployee ? totalPayCol + 1 : -1;

  // Row 1: Title row
  const titleRow = worksheet.getRow(startRow);
  titleRow.getCell(1).value = title;
  titleRow.getCell(1).font = { name: 'Roboto', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleRow.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };
  titleRow.height = 24;
  worksheet.mergeCells(startRow, 1, startRow, totalCols);

  // Row 2: Group banner header (two-row header matching §10)
  const groupRowIdx = startRow + 1;
  const groupRow = worksheet.getRow(groupRowIdx);
  groupRow.getCell(1).value = 'Employee';
  if (clients.length > 0) {
    groupRow.getCell(clientStartCol).value = 'Hours Rendered to Individual';
    if (clients.length > 1) {
      worksheet.mergeCells(groupRowIdx, clientStartCol, groupRowIdx, clientEndCol);
    }
  }
  groupRow.getCell(trainingCol).value = 'Hours & Regular Pay';
  worksheet.mergeCells(groupRowIdx, trainingCol, groupRowIdx, regPayCol);
  groupRow.getCell(otHrsCol).value = 'Overtime & Holiday';
  worksheet.mergeCells(groupRowIdx, otHrsCol, groupRowIdx, holPayCol);
  groupRow.getCell(sickPayCol).value = 'Other & Totals';
  worksheet.mergeCells(groupRowIdx, sickPayCol, groupRowIdx, totalCols);

  for (let c = 1; c <= totalCols; c += 1) {
    const cell = groupRow.getCell(c);
    cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }

  // Row 3: Column headers
  const headerRowIdx = startRow + 2;
  const headerRow = worksheet.getRow(headerRowIdx);
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: i === 0 ? 'left' : 'right', vertical: 'middle', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
  headerRow.height = 24;

  // Data rows
  const firstDataRow = startRow + 3;
  periodResult.rows.forEach((r, idx) => {
    const rowIdx = firstDataRow + idx;
    const xlRow = worksheet.getRow(rowIdx);
    const isEven = idx % 2 === 1;

    xlRow.getCell(1).value = safeExcelText(r.employeeName);

    // Client hours (inputs)
    clients.forEach((c, cIdx) => {
      const h = hundredthsToHours(r.clientHours[c.id] ?? 0);
      const cell = xlRow.getCell(clientStartCol + cIdx);
      cell.value = h;
      cell.numFmt = HOURS_FMT;
    });

    // Training hrs (input)
    xlRow.getCell(trainingCol).value = hundredthsToHours(r.trainingH);
    xlRow.getCell(trainingCol).numFmt = HOURS_FMT;

    // Sick hrs paid (input)
    xlRow.getCell(sickHrsCol).value = hundredthsToHours(r.sickPaidH);
    xlRow.getCell(sickHrsCol).numFmt = HOURS_FMT;

    // Worked sum expression covering client columns + training column
    const workedRange =
      clients.length > 0
        ? `SUM(${colLetter(clientStartCol)}${rowIdx}:${colLetter(trainingCol)}${rowIdx})`
        : `${colLetter(trainingCol)}${rowIdx}`;
    const holRef = `${colLetter(holHrsCol)}${rowIdx}`;
    const otRef = `${colLetter(otHrsCol)}${rowIdx}`;
    const regHrsRef = `${colLetter(regHrsCol)}${rowIdx}`;
    const rateRef = `${colLetter(rateCol)}${rowIdx}`;
    const sickHrsRef = `${colLetter(sickHrsCol)}${rowIdx}`;

    // Holiday hrs (input)
    xlRow.getCell(holHrsCol).value = hundredthsToHours(r.holidayH);
    xlRow.getCell(holHrsCol).numFmt = HOURS_FMT;

    // OT Hrs formula (matches domain cap so hours are never double-paid #108, #173)
    if (r.employeeType === 'case_manager') {
      xlRow.getCell(otHrsCol).value = 0;
    } else {
      const otBasisExpr =
        settings.holidayCountsTowardOt && settings.trainingCountsTowardOt
          ? workedRange
          : `${workedRange}${settings.trainingCountsTowardOt ? '' : `-${colLetter(trainingCol)}${rowIdx}`}${settings.holidayCountsTowardOt ? '' : `-${holRef}`}`;
      xlRow.getCell(otHrsCol).value = {
        formula: `MIN(MAX(0,ROUND(${otBasisExpr}-${otThresholdHours},2)),MAX(0,ROUND(${workedRange}-${holRef},2)))`,
        result: hundredthsToHours(r.otH),
      };
    }
    xlRow.getCell(otHrsCol).numFmt = HOURS_FMT;

    // Total Reg Hrs formula
    xlRow.getCell(regHrsCol).value = {
      formula: `MAX(0,ROUND(${workedRange}-${otRef}-${holRef},2))`,
      result: hundredthsToHours(r.regH),
    };
    xlRow.getCell(regHrsCol).numFmt = HOURS_FMT;

    // Rate/Hr (input)
    xlRow.getCell(rateCol).value = r.rateCents / 100;
    xlRow.getCell(rateCol).numFmt = CURRENCY_FMT;

    // Reg Pay (formula unless overridden)
    const regPayCell = xlRow.getCell(regPayCol);
    if (r.overrides.regPay) {
      regPayCell.value = r.regPayCents / 100;
      regPayCell.note = `Override: ${r.overrides.regPay.note}`;
    } else {
      regPayCell.value = {
        formula: `ROUND(${regHrsRef}*${rateRef},2)`,
        result: r.regPayCents / 100,
      };
    }
    regPayCell.numFmt = CURRENCY_FMT;

    // OT Pay
    const otPayCell = xlRow.getCell(otPayCol);
    if (r.overrides.otPay) {
      otPayCell.value = r.otPayCents / 100;
      otPayCell.note = `Override: ${r.overrides.otPay.note}`;
    } else {
      otPayCell.value = {
        formula: `ROUND(${otRef}*${rateRef}*${otMult},2)`,
        result: r.otPayCents / 100,
      };
    }
    otPayCell.numFmt = CURRENCY_FMT;

    // Holiday Pay
    const holPayCell = xlRow.getCell(holPayCol);
    if (r.overrides.holidayPay) {
      holPayCell.value = r.holidayPayCents / 100;
      holPayCell.note = `Override: ${r.overrides.holidayPay.note}`;
    } else {
      holPayCell.value = {
        formula: `ROUND(${holRef}*${rateRef}*${holMult},2)`,
        result: r.holidayPayCents / 100,
      };
    }
    holPayCell.numFmt = CURRENCY_FMT;

    // Sick Pay
    const sickPayCell = xlRow.getCell(sickPayCol);
    if (r.overrides.sickPay) {
      sickPayCell.value = r.sickPayCents / 100;
      sickPayCell.note = `Override: ${r.overrides.sickPay.note}`;
    } else {
      sickPayCell.value = {
        formula: `ROUND(${sickHrsRef}*${rateRef},2)`,
        result: r.sickPayCents / 100,
      };
    }
    sickPayCell.numFmt = CURRENCY_FMT;

    // Reimb
    const reimbCell = xlRow.getCell(reimbCol);
    reimbCell.value = r.reimbCents / 100;
    reimbCell.numFmt = CURRENCY_FMT;

    // Custom columns
    customColumns.forEach((col, cIdx) => {
      const cell = xlRow.getCell(customStartCol + cIdx);
      cell.value = (r.customColumnCents[col.id] ?? 0) / 100;
      cell.numFmt = CURRENCY_FMT;
    });

    // CM Top-Up
    if (hasCmTopUp && cmTopUpCol > 0) {
      const topCell = xlRow.getCell(cmTopUpCol);
      topCell.value = r.cmTopUpCents / 100;
      topCell.numFmt = CURRENCY_FMT;
    }

    // Total Pay formula
    const payParts: string[] = [
      `${colLetter(regPayCol)}${rowIdx}`,
      `${colLetter(otPayCol)}${rowIdx}`,
      `${colLetter(holPayCol)}${rowIdx}`,
      `${colLetter(sickPayCol)}${rowIdx}`,
      `${colLetter(reimbCol)}${rowIdx}`,
    ];
    for (let c = customStartCol; c <= customEndCol; c += 1) {
      payParts.push(`${colLetter(c)}${rowIdx}`);
    }
    if (hasCmTopUp && cmTopUpCol > 0) {
      payParts.push(`${colLetter(cmTopUpCol)}${rowIdx}`);
    }

    const totalPayCell = xlRow.getCell(totalPayCol);
    if (r.overrides.totalPay) {
      totalPayCell.value = r.totalPayCents / 100;
      totalPayCell.note = `Override: ${r.overrides.totalPay.note}`;
    } else {
      totalPayCell.value = {
        formula: `ROUND(SUM(${payParts.join(',')}),2)`,
        result: r.totalPayCents / 100,
      };
    }
    totalPayCell.numFmt = CURRENCY_FMT;
    totalPayCell.font = { name: 'Roboto', size: 10, bold: true };

    if (ytdByEmployee && ytdCol > 0) {
      const ytdCell = xlRow.getCell(ytdCol);
      ytdCell.value = (ytdByEmployee[r.employeeId]?.totalPayCents ?? 0) / 100;
      ytdCell.numFmt = CURRENCY_FMT;
    }

    // Row styling
    for (let c = 1; c <= totalCols; c += 1) {
      const cell = xlRow.getCell(c);
      if (c !== totalPayCol) {
        cell.font = { name: 'Roboto', size: 10 };
      }
      if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }
  });

  // Totals row with =SUM(...) AND cached result values so iOS Quick Look / Numbers / Drive show totals (#169)
  const lastDataRow = firstDataRow + Math.max(0, periodResult.rows.length - 1);
  const totalsRowIdx = firstDataRow + periodResult.rows.length;
  const totalsRow = worksheet.getRow(totalsRowIdx);
  totalsRow.getCell(1).value = 'TOTALS';

  const getCachedTotalForCol = (c: number): number => {
    if (c >= clientStartCol && c <= clientEndCol) {
      const client = clients[c - clientStartCol];
      return hundredthsToHours(client ? (periodResult.totals.clientHours[client.id] ?? 0) : 0);
    }
    if (c === trainingCol) return hundredthsToHours(periodResult.totals.trainingH);
    if (c === sickHrsCol) return hundredthsToHours(periodResult.totals.sickPaidH);
    if (c === regHrsCol) return hundredthsToHours(periodResult.totals.regH);
    if (c === regPayCol) return periodResult.totals.regPayCents / 100;
    if (c === otHrsCol) return hundredthsToHours(periodResult.totals.otH);
    if (c === otPayCol) return periodResult.totals.otPayCents / 100;
    if (c === holHrsCol) return hundredthsToHours(periodResult.totals.holidayH);
    if (c === holPayCol) return periodResult.totals.holidayPayCents / 100;
    if (c === sickPayCol) return periodResult.totals.sickPayCents / 100;
    if (c === reimbCol) return periodResult.totals.reimbCents / 100;
    if (c >= customStartCol && c <= customEndCol) {
      const col = customColumns[c - customStartCol];
      return (col ? (periodResult.totals.customColumnCents[col.id] ?? 0) : 0) / 100;
    }
    if (hasCmTopUp && c === cmTopUpCol) return periodResult.totals.cmTopUpCents / 100;
    if (c === totalPayCol) return periodResult.totals.totalPayCents / 100;
    if (ytdByEmployee && c === ytdCol) {
      return (
        periodResult.rows.reduce(
          (sum, r) => sum + (ytdByEmployee[r.employeeId]?.totalPayCents ?? 0),
          0,
        ) / 100
      );
    }
    return 0;
  };

  for (let c = 2; c <= totalCols; c += 1) {
    const cell = totalsRow.getCell(c);
    if (c === rateCol) {
      cell.value = '';
    } else if (periodResult.rows.length > 0) {
      const letter = colLetter(c);
      const isHoursCol =
        (c >= clientStartCol && c <= regHrsCol) || c === otHrsCol || c === holHrsCol;
      cell.value = {
        formula: isHoursCol
          ? `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`
          : `ROUND(SUM(${letter}${firstDataRow}:${letter}${lastDataRow}),2)`,
        result: getCachedTotalForCol(c),
      };
      cell.numFmt = isHoursCol ? HOURS_FMT : CURRENCY_FMT;
    } else {
      cell.value = 0;
    }
  }

  for (let c = 1; c <= totalCols; c += 1) {
    const cell = totalsRow.getCell(c);
    cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF64748B' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
    };
  }

  // Auto-size columns cleanly
  worksheet.getColumn(1).width = 22;
  for (let c = 2; c <= totalCols; c += 1) {
    worksheet.getColumn(c).width = c === reimbCol || c === totalPayCol ? 16 : 12;
  }

  return {
    nextRow: totalsRowIdx + 2,
    totalsRow: totalsRowIdx,
    totalPayColLetter: colLetter(totalPayCol),
  };
}

export function buildPeriodWorkbook(params: {
  periodId: PeriodId;
  periodResult: PeriodCalcResult;
  clients: Client[];
  customColumns: CustomColumn[];
  ytdByEmployee?: Record<string, YtdEmployeeSummary>;
  settings: Settings;
}): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Elev8 SLS Payroll';
  wb.created = new Date();
  const ws = wb.addWorksheet(params.periodId);
  applyLandscapePrintSetup(ws);

  writePeriodBlock({
    worksheet: ws,
    startRow: 1,
    title: `Elev8 SLS Payroll for ${formatPeriodLabel(params.periodId, 'full')}`,
    periodResult: params.periodResult,
    clients: params.clients,
    customColumns: params.customColumns,
    ytdByEmployee: params.ytdByEmployee,
    settings: params.settings,
  });

  return wb;
}

export function buildMonthWorkbook(params: {
  monthResult: MonthCalcResult;
  clients: Client[];
  customColumns: CustomColumn[];
  settings: Settings;
}): ExcelJS.Workbook {
  const { monthResult, clients, customColumns, settings } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Elev8 SLS Payroll';
  wb.created = new Date();

  const monthLabel = formatMonthLabel(monthResult.year, monthResult.month, 'full');
  const ws = wb.addWorksheet(monthLabel);
  applyLandscapePrintSetup(ws);

  // Align columns vertically across Period A & Period B when either has a CM top-up (#177)
  const monthHasCmTopUp =
    monthResult.periodA.rows.some((r) => r.cmTopUpCents > 0) ||
    monthResult.periodB.rows.some((r) => r.cmTopUpCents > 0);

  const blockA = writePeriodBlock({
    worksheet: ws,
    startRow: 1,
    title: `Elev8 SLS Payroll for ${formatPeriodLabel(monthResult.periodA.periodId, 'full')}`,
    periodResult: monthResult.periodA,
    clients,
    customColumns,
    settings,
    forceCmTopUpCol: monthHasCmTopUp,
  });

  const blockB = writePeriodBlock({
    worksheet: ws,
    startRow: blockA.nextRow,
    title: `Elev8 SLS Payroll for ${formatPeriodLabel(monthResult.periodB.periodId, 'full')}`,
    periodResult: monthResult.periodB,
    clients,
    customColumns,
    settings,
    forceCmTopUpCol: monthHasCmTopUp,
  });

  // Grand Month Total row ("September 2026 Payroll") — merge B..C so $10,000+ never clips as ####### (#170)
  const monthRow = ws.getRow(blockB.nextRow);
  monthRow.getCell(1).value = `${monthLabel} Payroll`;
  monthRow.getCell(1).font = { name: 'Roboto', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  monthRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };

  const totalCell = monthRow.getCell(2);
  totalCell.value = {
    formula: `ROUND(${blockA.totalPayColLetter}${blockA.totalsRow}+${blockB.totalPayColLetter}${blockB.totalsRow},2)`,
    result: monthResult.grandTotalCents / 100,
  };
  totalCell.numFmt = CURRENCY_FMT;
  totalCell.font = { name: 'Roboto', size: 12, bold: true, color: { argb: 'FF0F172A' } };
  totalCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
  ws.mergeCells(blockB.nextRow, 2, blockB.nextRow, 3);

  return wb;
}

async function saveWorkbookFile(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const file = new File([buffer], filename, { type: mime });

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (
    typeof nav.share === 'function' &&
    typeof nav.canShare === 'function' &&
    nav.canShare({ files: [file] })
  ) {
    try {
      await nav.share({ title: filename, files: [file] });
      return;
    } catch (err) {
      // Do not force a duplicate download if user explicitly cancelled iOS Share sheet (#171)
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      // fall through to download
    }
  }

  const blob = new Blob([buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportPeriodExcel(params: {
  periodId: PeriodId;
  periodResult: PeriodCalcResult;
  clients: Client[];
  customColumns: CustomColumn[];
  ytdByEmployee?: Record<string, YtdEmployeeSummary>;
  settings: Settings;
}): Promise<void> {
  const wb = buildPeriodWorkbook(params);
  await saveWorkbookFile(wb, `Elev8_Payroll_${params.periodId}.xlsx`);
}

export function buildYearWorkbook(yearResult: YearCalcResult): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Elev8 SLS Payroll';
  wb.created = new Date();

  const ws = wb.addWorksheet(`${yearResult.year} YTD`);
  applyLandscapePrintSetup(ws);

  const headers = [
    'Employee',
    'Worked Hrs',
    'Reg Hrs',
    'OT Hrs',
    'Holiday Hrs',
    'Sick Paid Hrs',
    'Sick Rem Hrs',
    'Reimbursements',
    'CM Floor Top-Up',
    `${yearResult.year} YTD Pay`,
  ];

  const titleRow = ws.getRow(1);
  titleRow.getCell(1).value = `Elev8 SLS Payroll — ${yearResult.year} Annual YTD Summary`;
  titleRow.getCell(1).font = { name: 'Roboto', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleRow.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };
  titleRow.height = 24;
  ws.mergeCells(1, 1, 1, headers.length);

  const headerRow = ws.getRow(2);
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: i === 0 ? 'left' : 'right', vertical: 'middle' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  });
  headerRow.height = 22;

  const firstDataRow = 3;
  yearResult.byEmployee.forEach((emp, idx) => {
    const row = ws.getRow(firstDataRow + idx);
    row.getCell(1).value = safeExcelText(emp.employeeName);
    row.getCell(2).value = hundredthsToHours(emp.workedH);
    row.getCell(3).value = hundredthsToHours(emp.regH);
    row.getCell(4).value = hundredthsToHours(emp.otH);
    row.getCell(5).value = hundredthsToHours(emp.holidayH);
    row.getCell(6).value = hundredthsToHours(emp.sickPaidH);
    row.getCell(7).value = hundredthsToHours(emp.sickRemainingH);
    row.getCell(8).value = emp.reimbCents / 100;
    row.getCell(9).value = emp.cmTopUpCents / 100;
    row.getCell(10).value = emp.totalPayCents / 100;
    for (let c = 2; c <= 7; c += 1) row.getCell(c).numFmt = HOURS_FMT;
    for (let c = 8; c <= 10; c += 1) row.getCell(c).numFmt = CURRENCY_FMT;
    row.getCell(10).font = { name: 'Roboto', size: 10, bold: true };
  });

  const lastDataRow = firstDataRow + Math.max(0, yearResult.byEmployee.length - 1);
  const totalsRow = ws.getRow(firstDataRow + yearResult.byEmployee.length);
  totalsRow.getCell(1).value = 'TOTALS';

  const colSums = [
    hundredthsToHours(yearResult.byEmployee.reduce((s, e) => s + e.workedH, 0)),
    hundredthsToHours(yearResult.byEmployee.reduce((s, e) => s + e.regH, 0)),
    hundredthsToHours(yearResult.byEmployee.reduce((s, e) => s + e.otH, 0)),
    hundredthsToHours(yearResult.byEmployee.reduce((s, e) => s + e.holidayH, 0)),
    hundredthsToHours(yearResult.byEmployee.reduce((s, e) => s + e.sickPaidH, 0)),
    null,
    yearResult.byEmployee.reduce((s, e) => s + e.reimbCents, 0) / 100,
    yearResult.byEmployee.reduce((s, e) => s + e.cmTopUpCents, 0) / 100,
    yearResult.grandTotalCents / 100,
  ];

  colSums.forEach((cached, idx) => {
    const c = idx + 2;
    const cell = totalsRow.getCell(c);
    if (cached === null) {
      cell.value = '';
    } else if (yearResult.byEmployee.length > 0) {
      const letter = colLetter(c);
      const isHours = c <= 7;
      cell.value = {
        formula: isHours
          ? `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`
          : `ROUND(SUM(${letter}${firstDataRow}:${letter}${lastDataRow}),2)`,
        result: cached,
      };
      cell.numFmt = isHours ? HOURS_FMT : CURRENCY_FMT;
    } else {
      cell.value = 0;
    }
  });

  for (let c = 1; c <= headers.length; c += 1) {
    const cell = totalsRow.getCell(c);
    cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  }

  ws.getColumn(1).width = 24;
  for (let c = 2; c <= headers.length; c += 1) {
    ws.getColumn(c).width = c >= 8 ? 16 : 12;
  }

  return wb;
}

export async function exportYearExcel(yearResult: YearCalcResult): Promise<void> {
  const wb = buildYearWorkbook(yearResult);
  await saveWorkbookFile(wb, `Elev8_Payroll_${yearResult.year}_YTD.xlsx`);
}

export async function exportMonthExcel(params: {
  monthResult: MonthCalcResult;
  clients: Client[];
  customColumns: CustomColumn[];
  settings: Settings;
}): Promise<void> {
  const wb = buildMonthWorkbook(params);
  const mm = String(params.monthResult.month).padStart(2, '0');
  await saveWorkbookFile(wb, `Elev8_Payroll_${params.monthResult.year}-${mm}.xlsx`);
}
