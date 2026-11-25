import { useEffect, useMemo, useState } from 'react';
import {
  calcMonth,
  calcYear,
  formatHours,
  formatMoney,
  formatMonthLabel,
  formatPeriodLabel,
  parseDollarsToCents,
  parsePeriodId,
  type Client,
  type CustomColumn,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import { Card, Input, MoneyText, Select } from '../../ui/Components';
import { useUiFeedback } from '../../ui/UiFeedback';
import { CheckCircleIcon, PrinterIcon, SpreadsheetIcon } from '../../ui/Icons';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function ReportsPage() {
  const { activePeriodId, dataset, setActivePeriodId, setActiveTab } = usePayroll();
  const { showToast } = useUiFeedback();
  const initial = parsePeriodId(activePeriodId);
  const [view, setView] = useState<'month' | 'year'>('month');
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [exporting, setExporting] = useState(false);

  const [sheetTotalAInput, setSheetTotalAInput] = useState('');
  const [sheetTotalBInput, setSheetTotalBInput] = useState('');

  // Clear parallel-run diff inputs when switching month/year (#161)
  useEffect(() => {
    setSheetTotalAInput('');
    setSheetTotalBInput('');
  }, [year, month]);

  const monthResult = useMemo(
    () =>
      calcMonth({
        year,
        month,
        employees: dataset.employees,
        clients: dataset.clients,
        entries: dataset.entries,
        reimbursements: dataset.reimbursements,
        customColumns: dataset.customColumns,
        customValues: dataset.customValues,
        overrides: dataset.overrides,
        holidays: dataset.holidays,
        settings: dataset.settings,
      }),
    [year, month, dataset],
  );

  // Include active clients/columns PLUS any hidden historical ones with non-zero month data (#45, #172)
  const activeClients = useMemo<Client[]>(
    () =>
      dataset.clients
        .filter(
          (c) =>
            (!c.deleted && c.active) ||
            (monthResult.periodA.totals.clientHours[c.id] ?? 0) > 0 ||
            (monthResult.periodB.totals.clientHours[c.id] ?? 0) > 0,
        )
        .sort((a, b) => a.order - b.order),
    [dataset.clients, monthResult],
  );

  const activeCustomCols = useMemo<CustomColumn[]>(
    () =>
      dataset.customColumns
        .filter(
          (c) =>
            (!c.deleted && c.active) ||
            (monthResult.periodA.totals.customColumnCents[c.id] ?? 0) !== 0 ||
            (monthResult.periodB.totals.customColumnCents[c.id] ?? 0) !== 0,
        )
        .sort((a, b) => a.order - b.order),
    [dataset.customColumns, monthResult],
  );

  // Union Period A and Period B employees so Period-B-only employees are never omitted (#156)
  const monthRows = useMemo(() => {
    const byId = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        rowA?: (typeof monthResult.periodA.rows)[number];
        rowB?: (typeof monthResult.periodB.rows)[number];
      }
    >();
    for (const r of monthResult.periodA.rows) {
      byId.set(r.employeeId, { employeeId: r.employeeId, employeeName: r.employeeName, rowA: r });
    }
    for (const r of monthResult.periodB.rows) {
      const existing = byId.get(r.employeeId);
      if (existing) {
        existing.rowB = r;
      } else {
        byId.set(r.employeeId, { employeeId: r.employeeId, employeeName: r.employeeName, rowB: r });
      }
    }
    return Array.from(byId.values());
  }, [monthResult]);

  const yearResult = useMemo(
    () =>
      calcYear({
        year,
        employees: dataset.employees,
        clients: dataset.clients,
        entries: dataset.entries,
        reimbursements: dataset.reimbursements,
        customColumns: dataset.customColumns,
        customValues: dataset.customValues,
        overrides: dataset.overrides,
        holidays: dataset.holidays,
        settings: dataset.settings,
      }),
    [year, dataset],
  );

  const handleExportMonth = async () => {
    setExporting(true);
    try {
      const { exportMonthExcel } = await import('../export/excelExport');
      await exportMonthExcel({
        monthResult,
        clients: activeClients,
        customColumns: activeCustomCols,
        settings: dataset.settings,
      });
      showToast(`Exported ${formatMonthLabel(year, month, 'full')} workbook`);
    } finally {
      setExporting(false);
    }
  };

  const handleExportYear = async () => {
    setExporting(true);
    try {
      const { exportYearExcel } = await import('../export/excelExport');
      await exportYearExcel(yearResult);
      showToast(`Exported ${year} YTD workbook`);
    } finally {
      setExporting(false);
    }
  };

  const sheetACents = parseDollarsToCents(sheetTotalAInput, true);
  const sheetBCents = parseDollarsToCents(sheetTotalBInput, true);

  // Include all years present in payroll entries plus surrounding years (#163)
  const yearChoices = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const set = new Set<number>([
      year,
      currentYear + 1,
      currentYear,
      currentYear - 1,
      currentYear - 2,
    ]);
    for (const e of dataset.entries) {
      if (!e.deleted) {
        const y = Number.parseInt(e.periodId.slice(0, 4), 10);
        if (Number.isInteger(y)) set.add(y);
      }
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [dataset.entries, year]);

  const yearColTotals = useMemo(() => {
    return yearResult.byEmployee.reduce(
      (acc, e) => ({
        regH: acc.regH + e.regH,
        otH: acc.otH + e.otH,
        holidayH: acc.holidayH + e.holidayH,
        sickPaidH: acc.sickPaidH + e.sickPaidH,
        reimbCents: acc.reimbCents + e.reimbCents,
        cmTopUpCents: acc.cmTopUpCents + e.cmTopUpCents,
      }),
      { regH: 0, otH: 0, holidayH: 0, sickPaidH: 0, reimbCents: 0, cmTopUpCents: 0 },
    );
  }, [yearResult.byEmployee]);

  const activePeriodsCount = yearResult.periods.filter((p) => p.totals.totalPayCents > 0).length;

  return (
    <div className="space-y-6">
      <div className="print-only mb-4">
        <div className="flex items-center gap-4">
          <img
            src="/elev8-logo-full.png"
            alt="Elev8 Supported Living Services Inc."
            className="h-12 w-auto object-contain"
          />
          <div>
            <h1 className="text-xl font-bold">
              Elev8 SLS Payroll —{' '}
              {view === 'month' ? formatMonthLabel(year, month, 'full') : `${year} Annual Summary`}
            </h1>
          </div>
        </div>
      </div>

      {/* Unified Editorial Page Header */}
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2.5">
          <div>
            <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
              Reports
            </h1>
            <p className="mt-0.5 text-xs text-muted">
              Combined monthly (Period A + B) and full-year payroll summaries with Excel export.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex h-9 items-center rounded border border-border bg-surface-2 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setView('month')}
                className={`h-full rounded-sm px-3 font-semibold transition-colors cursor-pointer ${
                  view === 'month'
                    ? 'btn-primary-elevated text-accent-ink'
                    : 'text-muted hover:text-text'
                }`}
              >
                Month View
              </button>
              <button
                type="button"
                onClick={() => setView('year')}
                className={`h-full rounded-sm px-3 font-semibold transition-colors cursor-pointer ${
                  view === 'year'
                    ? 'btn-primary-elevated text-accent-ink'
                    : 'text-muted hover:text-text'
                }`}
              >
                Year / YTD View
              </button>
            </div>

            {view === 'month' && (
              <Select
                aria-label="Report month"
                value={month}
                onChange={(e) => setMonth(Number.parseInt(e.target.value, 10))}
                className="min-h-[36px] h-9 py-1 text-xs font-semibold"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1} className="bg-surface text-text">
                    {m}
                  </option>
                ))}
              </Select>
            )}

            <Select
              aria-label="Report year"
              value={year}
              onChange={(e) => setYear(Number.parseInt(e.target.value, 10))}
              className="font-num min-h-[36px] h-9 py-1 text-xs font-semibold"
            >
              {yearChoices.map((y) => (
                <option key={y} value={y} className="bg-surface text-text">
                  {y}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {view === 'month' ? (
            <button
              type="button"
              onClick={handleExportMonth}
              disabled={exporting}
              title="Export full month Excel workbook with stacked Period A + B formulas"
              className="btn-primary-elevated inline-flex h-9 items-center gap-1.5 rounded border border-accent-text/20 px-3 text-xs font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50 cursor-pointer"
            >
              <SpreadsheetIcon className="h-4 w-4" />
              <span className="font-num">{exporting ? '…' : 'Month .xlsx'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExportYear}
              disabled={exporting}
              title={`Export ${year} Annual YTD summary to Excel`}
              className="btn-primary-elevated inline-flex h-9 items-center gap-1.5 rounded border border-accent-text/20 px-3 text-xs font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50 cursor-pointer"
            >
              <SpreadsheetIcon className="h-4 w-4" />
              <span className="font-num">{exporting ? '…' : 'Year .xlsx'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            title="Print / Save PDF"
            aria-label="Print / PDF"
            className="flex h-9 w-9 items-center justify-center rounded border border-border bg-surface-2 text-text hover:border-accent-text/50 cursor-pointer"
          >
            <PrinterIcon className="h-4 w-4" />
          </button>
        </div>
      </div>

      {view === 'month' ? (
        <div className="space-y-3">
          {/* 2C Single-Row Telemetry Strip */}
          <section className="telemetry-strip rounded border border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-accent-text">
                {formatMonthLabel(year, month, 'full')} Payroll
              </div>
              <div
                data-testid="report-month-total"
                className="text-xl font-bold text-text leading-tight"
              >
                <MoneyText
                  cents={monthResult.grandTotalCents}
                  formatted={formatMoney(monthResult.grandTotalCents)}
                  deemphasizeUnits
                />
              </div>
            </div>

            <div className="hidden sm:block h-7 w-px bg-border/80" />

            <div>
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                <span>{formatPeriodLabel(monthResult.periodA.periodId, 'short')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePeriodId(monthResult.periodA.periodId);
                    setActiveTab('payroll');
                  }}
                  className="no-print text-accent-text hover:underline normal-case"
                >
                  Open
                </button>
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {formatMoney(monthResult.periodA.totals.totalPayCents)}
              </div>
            </div>

            <div className="hidden sm:block h-7 w-px bg-border/80" />

            <div>
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                <span>{formatPeriodLabel(monthResult.periodB.periodId, 'short')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePeriodId(monthResult.periodB.periodId);
                    setActiveTab('payroll');
                  }}
                  className="no-print text-accent-text hover:underline normal-case"
                >
                  Open
                </button>
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {formatMoney(monthResult.periodB.totals.totalPayCents)}
              </div>
            </div>

            <div className="hidden sm:block h-7 w-px bg-border/80" />

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Worked Hours
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {formatHours(monthResult.totalWorkedH)}h
              </div>
            </div>
          </section>

          {/* Mobile Month Cards (< 768px #164) */}
          <div className="no-print space-y-2 md:hidden">
            {monthRows.map(({ employeeId, employeeName, rowA, rowB }) => {
              const monthPay = (rowA?.totalPayCents ?? 0) + (rowB?.totalPayCents ?? 0);
              const cmTopUpTotal = (rowA?.cmTopUpCents ?? 0) + (rowB?.cmTopUpCents ?? 0);
              return (
                <Card key={employeeId} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-text text-sm">{employeeName}</span>
                    <MoneyText
                      cents={monthPay}
                      formatted={formatMoney(monthPay)}
                      deemphasizeUnits
                      className="text-base font-bold text-text"
                    />
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-2 border-t border-border/50 pt-1.5 text-[11px] font-num text-muted">
                    <div>
                      1–15: {formatHours(rowA?.workedH ?? 0)}h ·{' '}
                      {formatMoney(rowA?.totalPayCents ?? 0)}
                    </div>
                    <div className="text-right">
                      16–End: {formatHours(rowB?.workedH ?? 0)}h ·{' '}
                      {formatMoney(rowB?.totalPayCents ?? 0)}
                    </div>
                  </div>
                  {cmTopUpTotal > 0 && (
                    <div className="mt-1 font-num text-[11px] text-badge-fg">
                      CM Floor Top-Up: {formatMoney(cmTopUpTotal)}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {/* 2C Month Table */}
          <div className="hidden md:block print:block overflow-x-auto rounded border border-border bg-surface-2 shadow-lg">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
                  <th className="density-cell text-left">Employee</th>
                  <th className="density-cell text-right">1–15 Hrs</th>
                  <th className="density-cell text-right">1–15 Pay</th>
                  <th className="density-cell text-right">16–End Hrs</th>
                  <th className="density-cell text-right">16–End Pay</th>
                  <th className="density-cell text-right">CM Floor</th>
                  <th className="density-cell text-right text-text total-col-tint">Month Total</th>
                </tr>
              </thead>
              <tbody>
                {monthRows.map(({ employeeId, employeeName, rowA, rowB }) => {
                  const monthPay = (rowA?.totalPayCents ?? 0) + (rowB?.totalPayCents ?? 0);
                  const cmTopUpTotal = (rowA?.cmTopUpCents ?? 0) + (rowB?.cmTopUpCents ?? 0);
                  return (
                    <tr
                      key={employeeId}
                      className="zebra-row row-rail border-b border-border/40 transition-colors hover:bg-accent-soft/35"
                    >
                      <td className="density-cell font-medium text-text">{employeeName}</td>
                      <td className="font-num density-cell text-right text-muted">
                        {(rowA?.workedH ?? 0) > 0 ? (
                          formatHours(rowA!.workedH)
                        ) : (
                          <span className="text-muted/25">·</span>
                        )}
                      </td>
                      <td className="font-num density-cell text-right">
                        {formatMoney(rowA?.totalPayCents ?? 0)}
                      </td>
                      <td className="font-num density-cell text-right text-muted">
                        {(rowB?.workedH ?? 0) > 0 ? (
                          formatHours(rowB!.workedH)
                        ) : (
                          <span className="text-muted/25">·</span>
                        )}
                      </td>
                      <td className="font-num density-cell text-right">
                        {formatMoney(rowB?.totalPayCents ?? 0)}
                      </td>
                      <td className="font-num density-cell text-right text-muted">
                        {cmTopUpTotal > 0 ? (
                          formatMoney(cmTopUpTotal)
                        ) : (
                          <span className="text-muted/25">·</span>
                        )}
                      </td>
                      <td className="density-cell text-right font-bold text-text total-col-tint">
                        <MoneyText
                          cents={monthPay}
                          formatted={formatMoney(monthPay)}
                          deemphasizeUnits
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-accent bg-bg/95 font-bold">
                  <td className="density-cell uppercase text-[11px] tracking-wider">Totals</td>
                  <td className="font-num density-cell text-right">
                    {formatHours(monthResult.periodA.totals.workedH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatMoney(monthResult.periodA.totals.totalPayCents)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatHours(monthResult.periodB.totals.workedH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatMoney(monthResult.periodB.totals.totalPayCents)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatMoney(
                      monthResult.periodA.totals.cmTopUpCents +
                        monthResult.periodB.totals.cmTopUpCents,
                    )}
                  </td>
                  <td className="font-num density-cell text-right text-accent-text total-col-tint">
                    {formatMoney(monthResult.grandTotalCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Compact Parallel-Run Check Strip (§12 #11) */}
          <div className="no-print fx-bar rounded border px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-num rounded bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase text-accent-text">
              Diff Check
            </span>
            <span className="text-muted">Compare Excel sheet:</span>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Sheet Total 1-15"
                inputMode="decimal"
                value={sheetTotalAInput}
                onChange={(e) => setSheetTotalAInput(e.target.value)}
                placeholder="Sheet 1–15 $"
                className="font-num min-h-[34px] h-8 w-32 text-xs py-1"
              />
              {sheetACents !== null &&
                (monthResult.periodA.totals.totalPayCents - sheetACents === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-semibold text-success">
                    <CheckCircleIcon className="h-3.5 w-3.5" />
                    Exact match
                  </span>
                ) : (
                  <MoneyText
                    cents={monthResult.periodA.totals.totalPayCents - sheetACents}
                    formatted={formatMoney(monthResult.periodA.totals.totalPayCents - sheetACents)}
                    className="font-semibold"
                  />
                ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Sheet Total 16-End"
                inputMode="decimal"
                value={sheetTotalBInput}
                onChange={(e) => setSheetTotalBInput(e.target.value)}
                placeholder="Sheet 16–End $"
                className="font-num min-h-[34px] h-8 w-32 text-xs py-1"
              />
              {sheetBCents !== null &&
                (monthResult.periodB.totals.totalPayCents - sheetBCents === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-semibold text-success">
                    <CheckCircleIcon className="h-3.5 w-3.5" />
                    Exact match
                  </span>
                ) : (
                  <MoneyText
                    cents={monthResult.periodB.totals.totalPayCents - sheetBCents}
                    formatted={formatMoney(monthResult.periodB.totals.totalPayCents - sheetBCents)}
                    className="font-semibold"
                  />
                ))}
            </div>
            {sheetACents !== null && sheetBCents !== null && (
              <div className="ml-auto flex items-center gap-1.5">
                <span className="text-muted">Month Δ:</span>
                {monthResult.grandTotalCents - (sheetACents + sheetBCents) === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-bold text-success">
                    <CheckCircleIcon className="h-3.5 w-3.5" />
                    $0.00 Exact match
                  </span>
                ) : (
                  <MoneyText
                    cents={monthResult.grandTotalCents - (sheetACents + sheetBCents)}
                    formatted={formatMoney(
                      monthResult.grandTotalCents - (sheetACents + sheetBCents),
                    )}
                    className="font-bold"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 2C Year Telemetry Strip */}
          <section className="telemetry-strip rounded border border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-accent-text">
                {year} Grand Total
              </div>
              <div className="text-xl font-bold text-text leading-tight">
                <MoneyText
                  cents={yearResult.grandTotalCents}
                  formatted={formatMoney(yearResult.grandTotalCents)}
                  deemphasizeUnits
                />
              </div>
            </div>
            <div className="hidden sm:block h-7 w-px bg-border/80" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Active Periods
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {activePeriodsCount} / 24
              </div>
            </div>
            <div className="hidden sm:block h-7 w-px bg-border/80" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Total Worked Hours
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {formatHours(yearResult.totalWorkedH)}h
              </div>
            </div>
            <div className="hidden sm:block h-7 w-px bg-border/80" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Employees Tracked
              </div>
              <div className="font-num text-base font-bold text-text leading-tight">
                {yearResult.byEmployee.length}
              </div>
            </div>
          </section>

          {/* Mobile Year/YTD Cards (< 768px #164) */}
          <div className="no-print space-y-2 md:hidden">
            {yearResult.byEmployee.map((emp) => (
              <Card key={emp.employeeId} className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-text text-sm">{emp.employeeName}</span>
                  <MoneyText
                    cents={emp.totalPayCents}
                    formatted={formatMoney(emp.totalPayCents)}
                    deemphasizeUnits
                    className="text-base font-bold text-text"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-1.5 font-num text-[11px] text-muted">
                  <span>
                    {formatHours(emp.workedH)}h{emp.otH > 0 ? ` · ${formatHours(emp.otH)} OT` : ''}
                    {emp.holidayH > 0 ? ` · ${formatHours(emp.holidayH)} Hol` : ''}
                  </span>
                  <span>
                    Sick: {formatHours(emp.sickPaidH)} / {formatHours(emp.sickRemainingH)}h left
                  </span>
                </div>
              </Card>
            ))}
          </div>

          {/* 2C Annual YTD Table */}
          <div className="hidden md:block print:block overflow-x-auto rounded border border-border bg-surface-2 shadow-lg">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
                  <th className="density-cell text-left">Employee</th>
                  <th className="density-cell text-right">Worked H</th>
                  <th className="density-cell text-right">Reg H</th>
                  <th className="density-cell text-right">OT H</th>
                  <th className="density-cell text-right">Hol H</th>
                  <th className="density-cell text-right">Sick Used / Rem</th>
                  <th className="density-cell text-right">Reimb</th>
                  <th className="density-cell text-right">CM Floor</th>
                  <th className="density-cell text-right text-text total-col-tint">
                    {year} YTD Pay
                  </th>
                </tr>
              </thead>
              <tbody>
                {yearResult.byEmployee.map((emp) => (
                  <tr
                    key={emp.employeeId}
                    className="zebra-row row-rail border-b border-border/40 transition-colors hover:bg-accent-soft/35"
                  >
                    <td className="density-cell font-medium text-text">{emp.employeeName}</td>
                    <td className="font-num density-cell text-right">{formatHours(emp.workedH)}</td>
                    <td className="font-num density-cell text-right text-muted">
                      {formatHours(emp.regH)}
                    </td>
                    <td className="font-num density-cell text-right text-muted">
                      {emp.otH > 0 ? (
                        formatHours(emp.otH)
                      ) : (
                        <span className="text-muted/25">·</span>
                      )}
                    </td>
                    <td className="font-num density-cell text-right text-muted">
                      {emp.holidayH > 0 ? (
                        formatHours(emp.holidayH)
                      ) : (
                        <span className="text-muted/25">·</span>
                      )}
                    </td>
                    <td className="font-num density-cell text-right">
                      {formatHours(emp.sickPaidH)} / {formatHours(emp.sickRemainingH)}h
                    </td>
                    <td className="font-num density-cell text-right text-muted">
                      {emp.reimbCents !== 0 ? (
                        <MoneyText cents={emp.reimbCents} formatted={formatMoney(emp.reimbCents)} />
                      ) : (
                        <span className="text-muted/25">·</span>
                      )}
                    </td>
                    <td className="font-num density-cell text-right text-muted">
                      {emp.cmTopUpCents > 0 ? (
                        formatMoney(emp.cmTopUpCents)
                      ) : (
                        <span className="text-muted/25">·</span>
                      )}
                    </td>
                    <td className="density-cell text-right font-bold text-text total-col-tint">
                      <MoneyText
                        cents={emp.totalPayCents}
                        formatted={formatMoney(emp.totalPayCents)}
                        deemphasizeUnits
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-accent bg-bg/95 font-bold">
                  <td className="density-cell uppercase text-[11px] tracking-wider">Totals</td>
                  <td className="font-num density-cell text-right">
                    {formatHours(yearResult.totalWorkedH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatHours(yearColTotals.regH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatHours(yearColTotals.otH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatHours(yearColTotals.holidayH)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatHours(yearColTotals.sickPaidH)}h used
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatMoney(yearColTotals.reimbCents)}
                  </td>
                  <td className="font-num density-cell text-right">
                    {formatMoney(yearColTotals.cmTopUpCents)}
                  </td>
                  <td className="font-num density-cell text-right text-accent-text total-col-tint">
                    {formatMoney(yearResult.grandTotalCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
