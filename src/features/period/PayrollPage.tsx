import { useEffect, useMemo, useRef, useState } from 'react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import {
  calcPeriod,
  formatHours,
  formatMoney,
  formatPeriodLabel,
  getPeriodRange,
  prevPeriodId,
  type Client,
  type CustomColumn,
  type Employee,
  type OverridableField,
  type RowCalcResult,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import { generateId, saveOverride, saveSettings } from '../../data/repo/payrollRepo';
import {
  Button,
  Card,
  EmployeeAvatar,
  FlagBadge,
  IconActionButton,
  MoneyText,
} from '../../ui/Components';
import { PeriodBar } from '../../ui/PeriodBar';
import {
  CheckCircleIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  SpreadsheetIcon,
  WarningIcon,
} from '../../ui/Icons';
import { useUiFeedback } from '../../ui/UiFeedback';
import { DayEntryPanel } from './DayEntryPanel';
import { OverrideModal } from './OverrideModal';

export function PayrollPage() {
  const {
    activePeriodId,
    setActivePeriodId,
    searchQuery,
    setSearchQuery,
    dataset,
    periodResult,
    ytdByEmployee,
    setActiveTab,
  } = usePayroll();
  const { showToast } = useUiFeedback();

  const searchInputRef = useRef<HTMLInputElement>(null);

  const [inspectedEmployeeId, setInspectedEmployeeId] = useState<string | null>(null);
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<{
    row: RowCalcResult;
    field: OverridableField;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showReviewPanel, setShowReviewPanel] = useState(false);

  const activeMonths = useMemo(() => {
    const set = new Set<string>();
    for (const e of dataset.entries) {
      if (!e.deleted && e.hundredths > 0) set.add(e.periodId.slice(0, 7));
    }
    for (const r of dataset.reimbursements) {
      if (!r.deleted && r.cents !== 0) set.add(r.periodId.slice(0, 7));
    }
    for (const o of dataset.overrides) {
      if (!o.deleted) set.add(o.periodId.slice(0, 7));
    }
    return set;
  }, [dataset.entries, dataset.reimbursements, dataset.overrides]);

  const otMultLabel = `${(dataset.settings.otMultiplierNum / dataset.settings.otMultiplierDen).toFixed(1).replace(/\.0$/, '')}×`;
  const holMultLabel = `${(dataset.settings.holidayMultiplierNum / dataset.settings.holidayMultiplierDen).toFixed(1).replace(/\.0$/, '')}×`;
  const premiumLabel =
    otMultLabel === holMultLabel ? otMultLabel : `${otMultLabel}/${holMultLabel}`;

  const flaggedRows = useMemo(
    () => periodResult.rows.filter((r) => r.flags.length > 0),
    [periodResult.rows],
  );

  const orderedEmployees = useMemo(() => {
    const byId = new Map(dataset.employees.map((e) => [e.id, e]));
    return periodResult.rows
      .map((r) => byId.get(r.employeeId))
      .filter((e): e is Employee => e !== undefined);
  }, [dataset.employees, periodResult.rows]);

  // Include active clients PLUS any hidden/deleted client with non-zero historical hours in this
  // period so both Payroll grid and Excel formulas sum 100% accurately (#45, #123).
  const activeClients = useMemo<Client[]>(
    () =>
      dataset.clients
        .filter((c) => (!c.deleted && c.active) || (periodResult.totals.clientHours[c.id] ?? 0) > 0)
        .sort((a, b) => a.order - b.order),
    [dataset.clients, periodResult.totals.clientHours],
  );

  // Include active custom columns PLUS any deactivated custom column with historical values (#123, #172)
  const activeCustomCols = useMemo<CustomColumn[]>(
    () =>
      dataset.customColumns
        .filter(
          (c) =>
            (!c.deleted && c.active) || (periodResult.totals.customColumnCents[c.id] ?? 0) !== 0,
        )
        .sort((a, b) => a.order - b.order),
    [dataset.customColumns, periodResult.totals.customColumnCents],
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return periodResult.rows;
    return periodResult.rows.filter((r) => r.employeeName.toLowerCase().includes(q));
  }, [periodResult.rows, searchQuery]);

  // Keep inspected row valid for the live fx bar
  const inspectedRow: RowCalcResult | null = useMemo(() => {
    if (filteredRows.length === 0) return null;
    if (inspectedEmployeeId) {
      const found = filteredRows.find((r) => r.employeeId === inspectedEmployeeId);
      if (found) return found;
    }
    return filteredRows[0] ?? null;
  }, [filteredRows, inspectedEmployeeId]);

  const hasAnyCmTopUp = useMemo(
    () => periodResult.rows.some((r) => r.cmTopUpCents > 0),
    [periodResult.rows],
  );

  const periodHolidays = useMemo(() => {
    const { start, end } = getPeriodRange(activePeriodId);
    return dataset.holidays
      .filter((h) => !h.deleted && h.date >= start && h.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [dataset.holidays, activePeriodId]);

  const editingEmployee: Employee | null = useMemo(
    () => dataset.employees.find((e) => e.id === editingEmployeeId) ?? null,
    [dataset.employees, editingEmployeeId],
  );

  // Keyboard shortcuts: Ctrl/Cmd+K focuses Filter DSP (when no modal is open #127); 'E' opens Day Entry
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (editingEmployeeId || overrideTarget) return;
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === 'e' && !editingEmployeeId && !overrideTarget && inspectedRow) {
        e.preventDefault();
        setEditingEmployeeId(inspectedRow.employeeId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingEmployeeId, overrideTarget, inspectedRow]);

  const handleAcknowledgeRow = async (row: RowCalcResult) => {
    if (!row.flagFingerprint) return;
    const key = `${activePeriodId}:${row.employeeId}`;
    await saveSettings({
      ...dataset.settings,
      acknowledgedFlags: {
        ...(dataset.settings.acknowledgedFlags ?? {}),
        [key]: row.flagFingerprint,
      },
    });
    showToast(`Marked ${row.employeeName} as reviewed`);
  };

  const handleExportPeriodExcel = async () => {
    setExporting(true);
    try {
      const { exportPeriodExcel } = await import('../export/excelExport');
      await exportPeriodExcel({
        periodId: activePeriodId,
        periodResult,
        clients: activeClients,
        customColumns: activeCustomCols,
        ytdByEmployee,
        settings: dataset.settings,
      });
      showToast(`Exported ${activePeriodId}.xlsx`);
    } finally {
      setExporting(false);
    }
  };

  // TanStack Table columns in exact Excel sheet order (§7) with 2C icon-reduced headers
  const columns = useMemo<ColumnDef<RowCalcResult>[]>(() => {
    const renderPayCell = (
      row: RowCalcResult,
      field: OverridableField,
      cents: number,
      deemphasizeUnits = false,
    ) => {
      const ov = row.overrides[field];
      const fieldFlag = row.flags.find((f) => f.field === field && f.kind !== 'override');
      const isZero = cents === 0 && !ov;
      const anomalyCls =
        fieldFlag?.severity === 'error'
          ? 'anomaly-cell-error'
          : fieldFlag?.severity === 'warning'
            ? 'anomaly-cell-warning'
            : ov
              ? 'flag-cell font-semibold'
              : isZero
                ? 'text-muted/25'
                : '';
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOverrideTarget({ row, field });
          }}
          title={
            fieldFlag
              ? `Take a close look: ${fieldFlag.message}`
              : ov
                ? `Overridden: ${ov.note} (Calculated: ${formatMoney(ov.calculatedCents)})`
                : 'Click to override amount'
          }
          className={`inline-flex w-full items-center justify-end gap-1 rounded-sm px-1 py-0.5 text-right transition-colors hover:bg-accent-soft ${anomalyCls}`}
        >
          {(ov || fieldFlag) && <WarningIcon className="h-3.5 w-3.5 shrink-0 not-italic" />}
          {isZero ? (
            <span className="font-num">·</span>
          ) : (
            <MoneyText
              cents={cents}
              formatted={formatMoney(cents)}
              deemphasizeUnits={deemphasizeUnits && !ov && !fieldFlag}
            />
          )}
        </button>
      );
    };

    const cols: ColumnDef<RowCalcResult>[] = [
      {
        id: 'name',
        header: () => <span>Name</span>,
        cell: ({ row }) => {
          const r = row.original;
          const zeroFlag = r.flags.some((f) => f.kind === 'zero_hours');
          return (
            <div className="flex items-center gap-2 min-w-[165px]">
              <EmployeeAvatar
                name={r.employeeName}
                isCaseManager={r.employeeType === 'case_manager'}
              />
              <span className="font-medium text-text">{r.employeeName}</span>
              {r.employeeType === 'case_manager' && (
                <span
                  title="Case Manager (No OT · Monthly Floor)"
                  className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent-text"
                >
                  CM
                </span>
              )}
              {r.hasFlags && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowReviewPanel(true);
                  }}
                  className="cursor-pointer"
                >
                  <FlagBadge
                    severity={
                      r.flags.some((f) => f.severity === 'error')
                        ? 'error'
                        : r.flags.some((f) => f.severity === 'warning' || !f.severity)
                          ? 'warning'
                          : 'info'
                    }
                    label={zeroFlag && r.flags.length === 1 ? '0h' : `${r.flags.length}`}
                    title={`Click to review: ${r.flags.map((f) => f.message).join(' · ')}`}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingEmployeeId(r.employeeId);
                }}
                aria-label={`Edit hours for ${r.employeeName}`}
                title={`Edit daily hours for ${r.employeeName}`}
                className="no-print ml-auto inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-accent-soft hover:text-accent-text cursor-pointer"
              >
                <EditIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        },
        footer: () => (
          <span className="font-bold uppercase text-[11px] tracking-wider">Totals</span>
        ),
      },
      ...activeClients.map<ColumnDef<RowCalcResult>>((client, idx) => ({
        id: `client-${client.id}`,
        header: () => (
          <div className="text-right" title={client.name ?? client.code}>
            {client.code}
          </div>
        ),
        meta: { groupStart: idx === 0 },
        cell: ({ row }) => {
          const h = row.original.clientHours[client.id] ?? 0;
          return (
            <div className="font-num text-right text-text">
              {h > 0 ? formatHours(h) : <span className="text-muted/25">·</span>}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.clientHours[client.id] ?? 0)}
          </div>
        ),
      })),
      {
        id: 'training',
        header: () => (
          <div className="text-right" title="Training Hours">
            Trn
          </div>
        ),
        meta: { groupStart: true },
        cell: ({ row }) => (
          <div className="font-num text-right">
            {row.original.trainingH > 0 ? (
              formatHours(row.original.trainingH)
            ) : (
              <span className="text-muted/25">·</span>
            )}
          </div>
        ),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.trainingH)}
          </div>
        ),
      },
      {
        id: 'sickHrs',
        header: () => (
          <div className="text-right" title="Sick Hours">
            Sick
          </div>
        ),
        cell: ({ row }) => {
          const r = row.original;
          const unpaid = r.sickUnpaidH > 0;
          return (
            <div
              className={`font-num text-right rounded-sm px-1 py-0.5 ${
                unpaid ? 'flag-cell font-semibold' : ''
              }`}
              title={
                unpaid
                  ? `${formatHours(r.sickPaidH)} h paid · ${formatHours(r.sickUnpaidH)} h unpaid (cap reached)`
                  : `Sick remaining after period: ${formatHours(r.sickRemainingAfterH)} h`
              }
            >
              {r.sickEnteredH > 0 ? (
                <span className="inline-flex items-center gap-1">
                  {unpaid && <WarningIcon className="h-3.5 w-3.5 shrink-0" />}
                  {formatHours(r.sickEnteredH)}
                </span>
              ) : (
                <span className="text-muted/25">·</span>
              )}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.sickEnteredH)}
          </div>
        ),
      },
      {
        id: 'regHrs',
        header: () => (
          <div className="text-right" title="Total Regular Hours">
            Reg H
          </div>
        ),
        cell: ({ row }) => {
          const hrsFlag = row.original.flags.find(
            (f) => f.field === 'hours' && f.kind !== 'zero_hours',
          );
          return (
            <div
              title={hrsFlag ? `Take a close look: ${hrsFlag.message}` : undefined}
              className={`font-num text-right rounded-sm px-1 py-0.5 ${
                hrsFlag?.severity === 'error'
                  ? 'anomaly-cell-error'
                  : hrsFlag
                    ? 'anomaly-cell-warning'
                    : 'font-medium'
              }`}
            >
              {formatHours(row.original.regH)}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.regH)}
          </div>
        ),
      },
      {
        id: 'rate',
        header: () => (
          <div className="text-right" title="Hourly Rate">
            Rate
          </div>
        ),
        cell: ({ row }) => {
          const rateFlag = row.original.flags.find((f) => f.field === 'rate');
          return (
            <div
              title={rateFlag ? `Take a close look: ${rateFlag.message}` : undefined}
              className={`font-num text-right rounded-sm px-1 py-0.5 ${
                rateFlag ? 'anomaly-cell-error' : 'text-muted'
              }`}
            >
              {formatMoney(row.original.rateCents)}
            </div>
          );
        },
        footer: () => <div className="font-num text-right text-muted/30">·</div>,
      },
      {
        id: 'regPay',
        header: () => (
          <div className="text-right" title="Regular Pay">
            Reg $
          </div>
        ),
        cell: ({ row }) => renderPayCell(row.original, 'regPay', row.original.regPayCents),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.regPayCents)}
          </div>
        ),
      },
      {
        id: 'otHrs',
        header: () => (
          <div className="text-right" title={`Overtime Hours (${otMultLabel})`}>
            OT H
          </div>
        ),
        meta: { groupStart: true },
        cell: ({ row }) => {
          const otFlag = row.original.flags.find((f) => f.kind === 'high_ot_hours');
          return (
            <div
              title={otFlag ? `Take a close look: ${otFlag.message}` : undefined}
              className={`font-num text-right rounded-sm px-1 py-0.5 ${
                otFlag ? 'anomaly-cell-warning' : ''
              }`}
            >
              {row.original.otH > 0 ? (
                formatHours(row.original.otH)
              ) : (
                <span className="text-muted/25">·</span>
              )}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.otH)}
          </div>
        ),
      },
      {
        id: 'otPay',
        header: () => (
          <div className="text-right" title={`Overtime Pay (${otMultLabel})`}>
            OT $
          </div>
        ),
        cell: ({ row }) => renderPayCell(row.original, 'otPay', row.original.otPayCents),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.otPayCents)}
          </div>
        ),
      },
      {
        id: 'holHrs',
        header: () => (
          <div className="text-right" title={`Holiday Hours (${holMultLabel})`}>
            Hol H
          </div>
        ),
        cell: ({ row }) => (
          <div className="font-num text-right">
            {row.original.holidayH > 0 ? (
              formatHours(row.original.holidayH)
            ) : (
              <span className="text-muted/25">·</span>
            )}
          </div>
        ),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatHours(periodResult.totals.holidayH)}
          </div>
        ),
      },
      {
        id: 'holPay',
        header: () => (
          <div className="text-right" title={`Holiday Pay (${holMultLabel})`}>
            Hol $
          </div>
        ),
        cell: ({ row }) => renderPayCell(row.original, 'holidayPay', row.original.holidayPayCents),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.holidayPayCents)}
          </div>
        ),
      },
      {
        id: 'sickPay',
        header: () => (
          <div className="text-right" title="Sick Pay">
            Sick $
          </div>
        ),
        meta: { groupStart: true },
        cell: ({ row }) => renderPayCell(row.original, 'sickPay', row.original.sickPayCents),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.sickPayCents)}
          </div>
        ),
      },
      {
        id: 'reimb',
        header: () => (
          <div className="text-right" title="Mileage / Misc / Reimbursement">
            Reimb
          </div>
        ),
        cell: ({ row }) => (
          <div className="font-num text-right">
            {row.original.reimbCents !== 0 ? (
              <MoneyText
                cents={row.original.reimbCents}
                formatted={formatMoney(row.original.reimbCents)}
              />
            ) : (
              <span className="text-muted/25">·</span>
            )}
          </div>
        ),
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.reimbCents)}
          </div>
        ),
      },
      ...activeCustomCols.map<ColumnDef<RowCalcResult>>((col) => ({
        id: `custom-${col.id}`,
        header: () => <div className="text-right">{col.label}</div>,
        cell: ({ row }) => {
          const val = row.original.customColumnCents[col.id] ?? 0;
          return (
            <div className="font-num text-right">
              {val !== 0 ? (
                <MoneyText cents={val} formatted={formatMoney(val)} />
              ) : (
                <span className="text-muted/25">·</span>
              )}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold">
            {formatMoney(periodResult.totals.customColumnCents[col.id] ?? 0)}
          </div>
        ),
      })),
      ...(hasAnyCmTopUp
        ? [
            {
              id: 'cmTopUp',
              header: () => (
                <div className="text-right" title="Case Manager Salary Floor Top-Up">
                  CM Floor
                </div>
              ),
              cell: ({ row }) => {
                const topUp = row.original.cmTopUpCents;
                return (
                  <div
                    className={`font-num text-right rounded-sm px-1 py-0.5 ${
                      topUp > 0 ? 'flag-cell font-semibold' : ''
                    }`}
                  >
                    {topUp > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <WarningIcon className="h-3.5 w-3.5 shrink-0" />
                        {formatMoney(topUp)}
                      </span>
                    ) : (
                      <span className="text-muted/25">·</span>
                    )}
                  </div>
                );
              },
              footer: () => (
                <div className="font-num text-right font-bold">
                  {formatMoney(periodResult.totals.cmTopUpCents)}
                </div>
              ),
            } satisfies ColumnDef<RowCalcResult>,
          ]
        : []),
      {
        id: 'totalPay',
        header: () => <div className="text-right text-text">Total</div>,
        meta: { isTotalCol: true },
        cell: ({ row }) => {
          const r = row.original;
          const parts: string[] = [];
          if (r.regPayCents !== 0) parts.push(`Reg ${formatMoney(r.regPayCents)}`);
          if (r.otPayCents !== 0) parts.push(`OT ${formatMoney(r.otPayCents)}`);
          if (r.holidayPayCents !== 0) parts.push(`Hol ${formatMoney(r.holidayPayCents)}`);
          if (r.sickPayCents !== 0) parts.push(`Sick ${formatMoney(r.sickPayCents)}`);
          if (r.reimbCents !== 0) parts.push(`Reimb ${formatMoney(r.reimbCents)}`);
          if (r.extrasCents !== 0) parts.push(`Extras ${formatMoney(r.extrasCents)}`);
          if (r.cmTopUpCents !== 0) parts.push(`CM Floor ${formatMoney(r.cmTopUpCents)}`);
          return (
            <div
              className="font-bold"
              title={
                parts.length > 0
                  ? `${parts.join(' + ')} = ${formatMoney(r.totalPayCents)}`
                  : undefined
              }
            >
              {renderPayCell(r, 'totalPay', r.totalPayCents, true)}
            </div>
          );
        },
        footer: () => (
          <div className="font-num text-right font-bold text-accent-text">
            {formatMoney(periodResult.totals.totalPayCents)}
          </div>
        ),
      },
      {
        id: 'ytd',
        header: () => <div className="text-right">YTD</div>,
        cell: ({ row }) => {
          const ytd = ytdByEmployee[row.original.employeeId];
          return (
            <div
              className="font-num text-right text-muted"
              title={
                ytd
                  ? `YTD Hours: ${formatHours(ytd.workedH)} h · Sick used: ${formatHours(
                      ytd.sickPaidH,
                    )} / ${formatHours(ytd.sickCapH)} h`
                  : undefined
              }
            >
              {formatMoney(ytd?.totalPayCents ?? 0)}
            </div>
          );
        },
        footer: () => {
          // Company-wide YTD across ALL employees (including those who left earlier in the year #132)
          const totalYtd = Object.values(ytdByEmployee).reduce(
            (sum, y) => sum + y.totalPayCents,
            0,
          );
          return (
            <div className="font-num text-right font-bold text-muted">{formatMoney(totalYtd)}</div>
          );
        },
      },
    ];

    return cols;
  }, [
    activeClients,
    activeCustomCols,
    hasAnyCmTopUp,
    periodResult,
    ytdByEmployee,
    otMultLabel,
    holMultLabel,
  ]);

  const table = useReactTable({
    data: filteredRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const { totals } = periodResult;
  const premiumAndReimbCents = totals.otPayCents + totals.holidayPayCents + totals.reimbCents;
  const otherAndTotalsSpan = 2 + activeCustomCols.length + (hasAnyCmTopUp ? 1 : 0) + 2;

  // Real prior-period comparison for the Gross Total KPI card (zero fake numbers)
  const priorPeriodComparison = useMemo(() => {
    const prevId = prevPeriodId(activePeriodId);
    const prevResult = calcPeriod({
      periodId: prevId,
      employees: dataset.employees,
      clients: dataset.clients,
      entries: dataset.entries,
      allEntriesForSickYtd: dataset.entries,
      reimbursements: dataset.reimbursements,
      customColumns: dataset.customColumns,
      customValues: dataset.customValues,
      overrides: dataset.overrides,
      holidays: dataset.holidays,
      settings: dataset.settings,
    });
    const prevTotal = prevResult.totals.totalPayCents;
    if (prevTotal <= 0) return null;
    const diff = totals.totalPayCents - prevTotal;
    return {
      prevLabel: formatPeriodLabel(prevId, 'short').replace(/,\s*\d{4}$/, ''),
      diffCents: diff,
    };
  }, [activePeriodId, dataset, totals.totalPayCents]);

  const grossComposition = useMemo(() => {
    const denom = Math.max(1, totals.regPayCents + totals.otPayCents + totals.holidayPayCents);
    return {
      regPct: (totals.regPayCents / denom) * 100,
      otPct: (totals.otPayCents / denom) * 100,
      holPct: (totals.holidayPayCents / denom) * 100,
    };
  }, [totals.regPayCents, totals.otPayCents, totals.holidayPayCents]);

  // Build interactive fx formula breakdown pills for the inspected DSP
  const fxTerms = useMemo(() => {
    if (!inspectedRow) return [];
    const list: { label: string; value: string; tone: 'teal' | 'amber' | 'sky' | 'green' }[] = [];
    if (inspectedRow.regPayCents !== 0 || inspectedRow.regH > 0) {
      list.push({
        label: `REG ${formatHours(inspectedRow.regH)}h`,
        value: formatMoney(inspectedRow.regPayCents),
        tone: 'teal',
      });
    }
    if (inspectedRow.otPayCents !== 0) {
      list.push({
        label: `OT ${otMultLabel} ${formatHours(inspectedRow.otH)}h`,
        value: formatMoney(inspectedRow.otPayCents),
        tone: 'amber',
      });
    }
    if (inspectedRow.holidayPayCents !== 0) {
      list.push({
        label: `HOL ${holMultLabel} ${formatHours(inspectedRow.holidayH)}h`,
        value: formatMoney(inspectedRow.holidayPayCents),
        tone: 'sky',
      });
    }
    if (inspectedRow.sickPayCents !== 0) {
      list.push({
        label: `SICK ${formatHours(inspectedRow.sickPaidH)}h`,
        value: formatMoney(inspectedRow.sickPayCents),
        tone: 'teal',
      });
    }
    if (inspectedRow.reimbCents !== 0) {
      list.push({
        label: 'REIMB',
        value: formatMoney(inspectedRow.reimbCents),
        tone: 'green',
      });
    }
    if (inspectedRow.extrasCents !== 0) {
      list.push({
        label: 'EXTRAS',
        value: formatMoney(inspectedRow.extrasCents),
        tone: 'green',
      });
    }
    if (inspectedRow.cmTopUpCents !== 0) {
      list.push({
        label: 'CM FLOOR',
        value: formatMoney(inspectedRow.cmTopUpCents),
        tone: 'amber',
      });
    }
    if (inspectedRow.overrides.totalPay) {
      list.push({
        label: 'OVERRIDE',
        value: inspectedRow.overrides.totalPay.note,
        tone: 'amber',
      });
    }
    return list;
  }, [inspectedRow, otMultLabel, holMultLabel]);

  return (
    <div className="space-y-6">
      {/* Print-only official Elev8 header (§9) */}
      <div className="print-only mb-4">
        <div className="flex items-center gap-4">
          <img
            src="/elev8-logo-full.png"
            alt="Elev8 Supported Living Services Inc."
            className="h-12 w-auto object-contain"
          />
          <div>
            <h1 className="text-xl font-bold">
              Elev8 SLS Payroll for {formatPeriodLabel(activePeriodId, 'full')}
            </h1>
            <p className="text-xs text-muted">
              Gross pay summary · Generated from Elev8 SLS Payroll
              {searchQuery.trim()
                ? ` · FILTERED VIEW ("${searchQuery.trim()}" — ${filteredRows.length} of ${periodResult.rows.length} DSPs)`
                : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Zone 1: Clean Page Header + Period Controls + Primary Actions */}
      <div className="no-print flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
              {formatPeriodLabel(activePeriodId, 'full')}
            </h1>
            <span className="font-num text-xs font-medium text-muted">
              Period {activePeriodId.endsWith('-A') ? 'A' : 'B'} · Gross Payroll
            </span>
          </div>
          <PeriodBar
            periodId={activePeriodId}
            activeMonths={activeMonths}
            holidayCount={periodHolidays.length}
            holidayTooltip={
              periodHolidays.length === 0
                ? 'No holidays in this period — click to manage'
                : `Holidays: ${periodHolidays.map((h) => h.name).join(', ')}`
            }
            onChange={setActivePeriodId}
            onHolidayClick={() => setActiveTab('holidays')}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPeriodExcel}
            disabled={exporting}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface-2 px-3.5 text-xs font-medium text-text transition-colors hover:border-accent-text/45 hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <SpreadsheetIcon className="h-4 w-4 text-accent-text" />
            <span>{exporting ? 'Exporting…' : 'Export Excel'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface-2 px-3.5 text-xs font-medium text-muted transition-colors hover:border-accent-text/45 hover:bg-surface hover:text-text cursor-pointer"
          >
            <PrinterIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Print</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (inspectedRow) {
                setEditingEmployeeId(inspectedRow.employeeId);
              } else {
                setActiveTab('employees');
              }
            }}
            title={
              inspectedRow
                ? `Enter daily hours for ${inspectedRow.employeeName} (Shortcut: E)`
                : 'Add employees'
            }
            className="btn-primary-elevated inline-flex h-10 items-center gap-1.5 rounded-md border border-accent-text/20 px-4 text-xs font-semibold text-accent-ink transition-all hover:brightness-110 cursor-pointer"
          >
            <PlusIcon className="h-4 w-4" />
            <span>{inspectedRow ? 'Log Hours' : 'Add DSP'}</span>
            {inspectedRow && (
              <kbd className="font-num hidden sm:inline rounded bg-bg/30 px-1.5 py-0.5 text-[10px] text-accent-ink/90">
                E
              </kbd>
            )}
          </button>
        </div>
      </div>

      {/* Zone 2: 4 Real-Data Financial KPI Cards (Zero Fake Mini-Charts) */}
      <section aria-label="Period summary" className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="card-hero rounded-lg border border-accent/45 px-4 py-3.5 flex flex-col justify-between gap-2.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-accent-text">
                Gross Total
              </span>
              {priorPeriodComparison && (
                <span
                  className={`font-num text-[10.5px] font-medium ${
                    priorPeriodComparison.diffCents >= 0 ? 'text-accent-text' : 'text-muted'
                  }`}
                >
                  {priorPeriodComparison.diffCents >= 0 ? '+' : ''}
                  {formatMoney(priorPeriodComparison.diffCents)} vs{' '}
                  {priorPeriodComparison.prevLabel}
                </span>
              )}
            </div>
            <div
              data-testid="summary-grand-total"
              className="mt-1.5 text-xl sm:text-2xl font-bold text-text leading-none"
            >
              <MoneyText
                cents={totals.totalPayCents}
                formatted={formatMoney(totals.totalPayCents)}
                deemphasizeUnits
              />
            </div>
          </div>
          {/* Proportional Reg / OT / Hol composition bar */}
          <div
            className="flex h-1.5 w-full overflow-hidden rounded-full bg-bg/80"
            title={`Regular ${formatMoney(totals.regPayCents)} · OT ${formatMoney(totals.otPayCents)} · Holiday ${formatMoney(totals.holidayPayCents)}`}
          >
            <span
              className="h-full bg-accent-bright transition-all duration-300"
              style={{ width: `${totals.totalPayCents > 0 ? grossComposition.regPct : 0}%` }}
            />
            <span
              className="h-full bg-badge-fg transition-all duration-300"
              style={{ width: `${totals.totalPayCents > 0 ? grossComposition.otPct : 0}%` }}
            />
            <span
              className="h-full bg-success transition-all duration-300"
              style={{ width: `${totals.totalPayCents > 0 ? grossComposition.holPct : 0}%` }}
            />
          </div>
        </div>

        <div
          className="card-elevated rounded-lg border border-border/80 px-4 py-3.5 flex flex-col justify-between gap-2"
          title="Worked hours + paid sick leave hours"
        >
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
              Paid Hours
            </div>
            <div className="font-num mt-1.5 text-xl sm:text-2xl font-bold text-text leading-none">
              {formatHours(totals.workedH + totals.sickPaidH)}h
            </div>
          </div>
          <div className="font-num text-[11px] text-muted truncate">
            {formatHours(totals.regH)}h reg
            {totals.otH > 0 ? ` · ${formatHours(totals.otH)}h OT` : ''}
            {totals.holidayH > 0 ? ` · ${formatHours(totals.holidayH)}h hol` : ''}
            {totals.sickPaidH > 0 ? ` · ${formatHours(totals.sickPaidH)}h sick` : ''}
          </div>
        </div>

        <div className="card-elevated rounded-lg border border-border/80 px-4 py-3.5 flex flex-col justify-between gap-2">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
              {premiumLabel} / Reimb
            </div>
            <div className="font-num mt-1.5 text-xl sm:text-2xl font-bold text-text leading-none">
              {formatMoney(premiumAndReimbCents)}
            </div>
          </div>
          <div className="font-num text-[11px] text-muted truncate">
            {formatMoney(totals.otPayCents)} OT · {formatMoney(totals.holidayPayCents)} hol
            {totals.reimbCents !== 0 ? ` · ${formatMoney(totals.reimbCents)} reimb` : ''}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (totals.flagCount > 0) setShowReviewPanel((s) => !s);
          }}
          className={`card-elevated rounded-lg border border-border/80 px-4 py-3.5 flex flex-col justify-between gap-2.5 text-left transition-colors ${
            totals.flagCount > 0 ? 'hover:border-badge-fg/50 cursor-pointer' : 'cursor-default'
          }`}
          title={
            totals.flagCount > 0
              ? 'Click to review flagged irregularities'
              : 'All entries look clean'
          }
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
                Readiness
              </span>
              <span className="font-num text-[10.5px] text-muted">
                {totals.paidEmployeeCount}/{periodResult.rows.length} logged
              </span>
            </div>
            <div
              className={`mt-1.5 text-lg sm:text-xl font-bold leading-none ${
                flaggedRows.some((r) => r.flags.some((f) => f.severity === 'error'))
                  ? 'italic text-danger'
                  : totals.flagCount > 0
                    ? 'italic text-badge-fg'
                    : 'text-success'
              }`}
            >
              {totals.flagCount === 0
                ? totals.paidEmployeeCount === periodResult.rows.length &&
                  periodResult.rows.length > 0
                  ? 'Ready to export'
                  : '0 flags'
                : `${totals.flagCount} to review`}
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg/80">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                flaggedRows.some((r) => r.flags.some((f) => f.severity === 'error'))
                  ? 'bg-danger'
                  : totals.flagCount > 0
                    ? 'bg-badge-fg'
                    : 'bg-success'
              }`}
              style={{
                width: `${
                  periodResult.rows.length > 0
                    ? Math.round((totals.paidEmployeeCount / periodResult.rows.length) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </button>
      </section>

      {/* Collapsible "Take a Close Look" Abnormality Review Strip (only when flags exist) */}
      {flaggedRows.length > 0 && showReviewPanel && (
        <section
          aria-label="Irregularities to review"
          className="no-print rounded-lg border border-border bg-surface-2/95 px-4 py-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-text">
              <WarningIcon
                className={`h-4 w-4 ${
                  flaggedRows.some((r) => r.flags.some((f) => f.severity === 'error'))
                    ? 'text-danger'
                    : 'text-badge-fg'
                }`}
              />
              <span>
                Take a close look — <span className="font-num">{totals.flagCount}</span>{' '}
                {totals.flagCount === 1 ? 'item' : 'items'}
              </span>
              <span className="hidden sm:inline text-[11px] font-normal text-muted">
                · Click ✓ Looks good to dismiss accurate special cases
              </span>
            </span>
            <button
              type="button"
              onClick={() => setShowReviewPanel(false)}
              className="text-[11px] text-muted hover:text-text cursor-pointer"
            >
              Hide
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {flaggedRows.map((r) => {
              const hasErr = r.flags.some((f) => f.severity === 'error');
              const hasSoftWarning = r.flags.some((f) => f.severity === 'warning' || !f.severity);
              return (
                <div
                  key={r.employeeId}
                  className={`flex items-center justify-between gap-2 rounded-sm border px-2.5 py-1.5 text-xs ${
                    hasErr ? 'border-danger/40 bg-danger-bg/30' : 'border-badge-fg/25 bg-bg/60'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-text">{r.employeeName}: </span>
                    <span
                      className={`italic ${hasErr ? 'text-danger font-medium' : 'text-badge-fg'}`}
                    >
                      {r.flags.map((f) => f.message).join(' · ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!hasErr && hasSoftWarning && (
                      <IconActionButton
                        icon={<CheckCircleIcon className="h-3.5 w-3.5" />}
                        label="Looks good"
                        tone="success"
                        onClick={() => void handleAcknowledgeRow(r)}
                        className="h-7"
                      />
                    )}
                    <IconActionButton
                      icon={<EditIcon className="h-3.5 w-3.5" />}
                      label={hasErr ? 'Fix' : 'Review'}
                      tone={hasErr ? 'danger' : 'neutral'}
                      onClick={() => setEditingEmployeeId(r.employeeId)}
                      className="h-7"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Mobile-only Search Bar */}
      {periodResult.rows.length > 0 && (
        <div className="no-print md:hidden flex h-10 items-center gap-2 rounded-md border border-border bg-surface-2 px-3 focus-within:border-accent-text transition-colors">
          <SearchIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter DSP…"
            aria-label="Filter DSPs mobile"
            className="w-full bg-transparent text-xs text-text placeholder:text-muted focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
              className="text-muted hover:text-text cursor-pointer"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Clear filter banner when search is active (#48, #126) */}
      {searchQuery.trim() !== '' && periodResult.rows.length > 0 && (
        <div className="no-print flex items-center justify-between gap-2 rounded-md border border-accent/35 bg-accent-soft/30 px-3.5 py-2 text-xs">
          <span className="text-text">
            Showing <strong className="font-num">{filteredRows.length}</strong> of{' '}
            <strong className="font-num">{periodResult.rows.length}</strong> DSPs matching &ldquo;
            {searchQuery.trim()}&rdquo;
          </span>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="font-semibold text-accent-text hover:underline cursor-pointer"
          >
            Clear filter
          </button>
        </div>
      )}

      {/* Empty state if no employees */}
      {periodResult.rows.length === 0 ? (
        <Card className="py-12 text-center space-y-3">
          <h2 className="text-lg font-semibold text-text">No employees yet</h2>
          <p className="text-sm text-muted">
            Add your DSPs and Case Managers in the Employees tab, or load the September 2026
            reference fixture in Settings.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <Button variant="primary" onClick={() => setActiveTab('employees')}>
              <PlusIcon className="h-4 w-4" />
              <span>Add Employee</span>
            </Button>
            <Button variant="secondary" onClick={() => setActiveTab('settings')}>
              Open Settings
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* Mobile Card Layout (< 768px — NO wide table, §7) */}
          <div className="no-print space-y-2.5 md:hidden" data-testid="mobile-payroll-cards">
            {filteredRows.map((row) => {
              const ytd = ytdByEmployee[row.employeeId];
              return (
                <button
                  key={row.employeeId}
                  type="button"
                  onClick={() => setEditingEmployeeId(row.employeeId)}
                  className="card-elevated w-full rounded border border-border/85 p-3.5 text-left transition-all hover:border-accent-text/60 active:scale-[0.995]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <EmployeeAvatar
                        name={row.employeeName}
                        isCaseManager={row.employeeType === 'case_manager'}
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-text">{row.employeeName}</span>
                          {row.employeeType === 'case_manager' && (
                            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-accent-text">
                              CM
                            </span>
                          )}
                        </div>
                        <div className="font-num mt-0.5 text-xs text-muted">
                          {formatHours(row.workedH)}h
                          {row.otH > 0 ? ` · ${formatHours(row.otH)} OT` : ''}
                          {row.holidayH > 0 ? ` · ${formatHours(row.holidayH)} Hol` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-text">
                        <MoneyText
                          cents={row.totalPayCents}
                          formatted={formatMoney(row.totalPayCents)}
                          deemphasizeUnits
                        />
                      </div>
                      <div className="font-num text-xs text-muted">
                        YTD {formatMoney(ytd?.totalPayCents ?? 0)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs text-muted">
                    <span className="font-num">
                      Sick left: {formatHours(row.sickRemainingAfterH)} /{' '}
                      {formatHours(ytd?.sickCapH ?? dataset.settings.sickCapHundredths)}h
                    </span>
                    <div className="flex items-center gap-2">
                      {!row.flags.some((f) => f.severity === 'error') &&
                        row.flags.some((f) => f.severity === 'warning' || !f.severity) && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAcknowledgeRow(row);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleAcknowledgeRow(row);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-sm border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success"
                          >
                            <CheckCircleIcon className="h-3 w-3" />
                            Looks good
                          </span>
                        )}
                      <span className="inline-flex items-center gap-1 text-accent-text font-medium">
                        <EditIcon className="h-3.5 w-3.5" />
                        Edit days
                      </span>
                    </div>
                  </div>

                  {row.flags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {row.flags.map((f, idx) => (
                        <FlagBadge key={idx} severity={f.severity} label={f.message} />
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Zone 3: Unified Payroll Sheet Container (Docked fx Formula + Search Header + Table) */}
          <div className="hidden md:block print:block rounded-lg border border-border/85 bg-surface-2 shadow-lg overflow-hidden">
            {/* Integrated Sheet Toolbar: Live fx Breakdown + Filter DSP */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-bg/60 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {inspectedRow ? (
                  <>
                    <span className="font-num rounded bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent-text">
                      fx
                    </span>
                    <EmployeeAvatar
                      name={inspectedRow.employeeName}
                      isCaseManager={inspectedRow.employeeType === 'case_manager'}
                    />
                    <span className="font-semibold text-text">{inspectedRow.employeeName}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {fxTerms.length === 0 ? (
                        <span className="text-muted">No hours entered yet</span>
                      ) : (
                        fxTerms.map((t, idx) => (
                          <span key={t.label} className="inline-flex items-center gap-1.5">
                            {idx > 0 && <span className="font-num text-muted">+</span>}
                            <span className="inline-flex items-center gap-1.5 rounded-sm border border-border/80 bg-surface-2 px-2 py-0.5">
                              <span
                                className={`text-[9px] font-bold uppercase tracking-wider ${
                                  t.tone === 'amber'
                                    ? 'text-badge-fg'
                                    : t.tone === 'green'
                                      ? 'text-success'
                                      : 'text-accent-text'
                                }`}
                              >
                                {t.label}
                              </span>
                              <span className="font-num font-semibold text-text">{t.value}</span>
                            </span>
                          </span>
                        ))
                      )}
                      <span className="font-num text-muted">=</span>
                      <span className="font-num font-bold text-accent-text">
                        {formatMoney(inspectedRow.totalPayCents)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingEmployeeId(inspectedRow.employeeId)}
                      className="inline-flex items-center gap-1 rounded-sm border border-accent/35 bg-accent-soft/50 px-2 py-0.5 text-[11px] font-semibold text-accent-text hover:bg-accent hover:text-accent-ink transition-colors cursor-pointer"
                    >
                      <EditIcon className="h-3 w-3" />
                      <span>Edit Days</span>
                    </button>
                  </>
                ) : (
                  <span className="text-muted">Click any row to inspect pay math</span>
                )}
              </div>

              <div className="flex h-8 w-52 shrink-0 items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 focus-within:border-accent-text transition-colors">
                <SearchIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter DSP…"
                  aria-label="Filter DSPs"
                  className="w-full bg-transparent text-xs text-text placeholder:text-muted focus:outline-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear filter"
                    className="text-muted hover:text-text cursor-pointer"
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <kbd className="font-num rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted border border-border/60 whitespace-nowrap">
                    Ctrl K
                  </kbd>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs" data-testid="payroll-grid-table">
                <thead>
                  {/* Compact Excel-Familiar Group Banner Row */}
                  <tr className="border-b border-border/80 bg-bg/90 text-[10px] font-semibold uppercase tracking-wider text-muted">
                    <th className="px-3 py-1.5 text-left">DSP</th>
                    {activeClients.length > 0 && (
                      <th
                        colSpan={activeClients.length}
                        className="border-l border-border/60 px-2 py-1.5 text-center text-accent-text"
                        title="Number of Hours Rendered to Individual"
                      >
                        Individual Hours
                      </th>
                    )}
                    <th colSpan={5} className="border-l border-border/60 px-2 py-1.5 text-center">
                      Regular
                    </th>
                    <th
                      colSpan={4}
                      className="border-l border-border/60 px-2 py-1.5 text-center text-badge-fg"
                    >
                      {premiumLabel} Premium
                    </th>
                    <th
                      colSpan={otherAndTotalsSpan}
                      className="border-l border-border/60 px-2 py-1.5 text-center text-accent-text"
                    >
                      Totals
                    </th>
                  </tr>

                  {table.getHeaderGroups().map((hg) => (
                    <tr
                      key={hg.id}
                      className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wide text-muted"
                    >
                      {hg.headers.map((header) => {
                        const meta = header.column.columnDef.meta as
                          { groupStart?: boolean; isTotalCol?: boolean } | undefined;
                        return (
                          <th
                            key={header.id}
                            className={`density-cell whitespace-nowrap text-left ${
                              meta?.groupStart ? 'border-l border-border/60' : ''
                            } ${meta?.isTotalCol ? 'total-col-tint' : ''}`}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </th>
                        );
                      })}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.length === 0 ? (
                    <tr>
                      <td colSpan={columns.length} className="py-8 text-center text-xs text-muted">
                        No DSP matches &ldquo;{searchQuery.trim()}&rdquo;.{' '}
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="font-semibold text-accent-text hover:underline cursor-pointer"
                        >
                          Clear filter
                        </button>
                      </td>
                    </tr>
                  ) : (
                    table.getRowModel().rows.map((row) => {
                      const isSelected = inspectedRow?.employeeId === row.original.employeeId;
                      const hasErr = row.original.flags.some((f) => f.severity === 'error');
                      const hasWarn =
                        !hasErr &&
                        row.original.flags.some((f) => f.severity === 'warning' || !f.severity);
                      return (
                        <tr
                          key={row.id}
                          onClick={() => setInspectedEmployeeId(row.original.employeeId)}
                          onDoubleClick={() => setEditingEmployeeId(row.original.employeeId)}
                          className={`group zebra-row row-rail cursor-pointer border-b border-border/40 transition-colors duration-100 hover:bg-accent-soft/45 ${
                            hasErr ? 'row-flag-error' : hasWarn ? 'row-flag-warning' : ''
                          } ${isSelected ? 'row-selected' : ''}`}
                        >
                          {row.getVisibleCells().map((cell) => {
                            const meta = cell.column.columnDef.meta as
                              { groupStart?: boolean; isTotalCol?: boolean } | undefined;
                            return (
                              <td
                                key={cell.id}
                                className={`density-cell whitespace-nowrap ${
                                  meta?.groupStart ? 'border-l border-border/40' : ''
                                } ${meta?.isTotalCol ? 'total-col-tint' : ''}`}
                              >
                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  {table.getFooterGroups().map((fg) => (
                    <tr key={fg.id} className="border-t-2 border-accent bg-bg/95 text-text">
                      {fg.headers.map((header) => {
                        const meta = header.column.columnDef.meta as
                          { groupStart?: boolean; isTotalCol?: boolean } | undefined;
                        return (
                          <td
                            key={header.id}
                            className={`density-cell whitespace-nowrap ${
                              meta?.groupStart ? 'border-l border-border/50' : ''
                            } ${meta?.isTotalCol ? 'total-col-tint' : ''}`}
                          >
                            {flexRender(header.column.columnDef.footer, header.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Day Entry Panel */}
      <DayEntryPanel
        open={editingEmployee !== null}
        employee={editingEmployee}
        employees={orderedEmployees}
        periodId={activePeriodId}
        onSelectEmployee={(empId) => {
          setEditingEmployeeId(empId);
          setInspectedEmployeeId(empId);
        }}
        onClose={() => setEditingEmployeeId(null)}
      />

      {/* Quick Inline Override Modal */}
      <OverrideModal
        key={overrideTarget ? `${overrideTarget.row.employeeId}-${overrideTarget.field}` : 'closed'}
        open={overrideTarget !== null}
        row={overrideTarget?.row ?? null}
        field={overrideTarget?.field ?? null}
        onClose={() => setOverrideTarget(null)}
        onSave={async (cents, note) => {
          if (!overrideTarget) return;
          const existing = dataset.overrides.find(
            (o) =>
              !o.deleted &&
              o.periodId === activePeriodId &&
              o.employeeId === overrideTarget.row.employeeId &&
              o.field === overrideTarget.field,
          );
          await saveOverride({
            id: existing?.id ?? generateId('ov'),
            periodId: activePeriodId,
            employeeId: overrideTarget.row.employeeId,
            field: overrideTarget.field,
            cents,
            note,
            updatedAt: Date.now(),
            deleted: false,
          });
        }}
        onClear={async () => {
          if (!overrideTarget) return;
          const existing = dataset.overrides.find(
            (o) =>
              !o.deleted &&
              o.periodId === activePeriodId &&
              o.employeeId === overrideTarget.row.employeeId &&
              o.field === overrideTarget.field,
          );
          if (existing) {
            await saveOverride({ ...existing, deleted: true, updatedAt: Date.now() });
          }
        }}
      />
    </div>
  );
}
