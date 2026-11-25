import { useMemo, useState, type FormEvent } from 'react';
import {
  formatMoney,
  formatPeriodLabel,
  getEffectiveRateCents,
  makePeriodId,
  nextPeriodId,
  parseDollarsToCents,
  parsePeriodId,
  type Employee,
  type EmployeeType,
  type ISODate,
  type PeriodHalf,
  type PeriodId,
  type RateScheduleEntry,
} from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import { generateId, saveEmployee, saveEmployeesBatch } from '../../data/repo/payrollRepo';
import {
  Button,
  Card,
  EmployeeAvatar,
  IconActionButton,
  Input,
  Modal,
  MoneyText,
  Select,
} from '../../ui/Components';
import {
  EditIcon,
  PlusIcon,
  ShieldCheckIcon,
  TrashIcon,
  UserCheckIcon,
  UserMinusIcon,
  UsersIcon,
  WarningIcon,
} from '../../ui/Icons';
import { useUiFeedback } from '../../ui/UiFeedback';
import { useFlipListAnimation } from '../../ui/useFlipListAnimation';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function safeFormatPeriodLabel(periodId: PeriodId): string {
  try {
    return formatPeriodLabel(periodId, 'short');
  } catch {
    return String(periodId);
  }
}

export function EmployeesPage() {
  const { dataset, activePeriodId } = usePayroll();
  const { confirmDialog, showToast } = useUiFeedback();
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [type, setType] = useState<EmployeeType>('regular');
  const [hireDate, setHireDate] = useState('');
  const [rateInput, setRateInput] = useState('20.00');
  const [effectiveFrom, setEffectiveFrom] = useState<PeriodId>(activePeriodId);
  const [rates, setRates] = useState<RateScheduleEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const allNonDeleted = useMemo(
    () => dataset.employees.filter((e) => !e.deleted),
    [dataset.employees],
  );

  const employeesWithHistory = useMemo(() => {
    const ids = new Set<string>();
    for (const e of dataset.entries) if (!e.deleted && e.hundredths > 0) ids.add(e.employeeId);
    for (const r of dataset.reimbursements) if (!r.deleted && r.cents !== 0) ids.add(r.employeeId);
    for (const cv of dataset.customValues)
      if (!cv.deleted && cv.cents !== 0) ids.add(cv.employeeId);
    for (const ov of dataset.overrides) if (!ov.deleted) ids.add(ov.employeeId);
    return ids;
  }, [dataset.entries, dataset.reimbursements, dataset.customValues, dataset.overrides]);

  // Match Payroll tab ordering (order then name) so roster order is consistent (#142)
  const employees = useMemo(() => {
    return allNonDeleted
      .filter((e) => showInactive || e.active)
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        const orderDiff = (a.order ?? 9999) - (b.order ?? 9999);
        return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
      });
  }, [allNonDeleted, showInactive]);

  const stats = useMemo(() => {
    const active = allNonDeleted.filter((e) => e.active);
    const cms = active.filter((e) => e.type === 'case_manager').length;
    const regs = active.length - cms;
    const avgRateCents =
      active.length > 0
        ? Math.round(
            active.reduce((sum, e) => sum + getEffectiveRateCents(e, activePeriodId), 0) /
              active.length,
          )
        : 0;
    return {
      activeCount: active.length,
      totalCount: allNonDeleted.length,
      cms,
      regs,
      avgRateCents,
    };
  }, [allNonDeleted, activePeriodId]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setType('regular');
    setHireDate('');
    setRateInput('20.00');
    setEffectiveFrom(activePeriodId);
    setRates([]);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (emp: Employee) => {
    setEditing(emp);
    setName(emp.name);
    setType(emp.type);
    setHireDate(emp.hireDate ?? '');
    setRates([...emp.rates]);
    const currentRate = getEffectiveRateCents(emp, activePeriodId);
    setRateInput((currentRate / 100).toFixed(2));
    setEffectiveFrom(nextPeriodId(activePeriodId));
    setError(null);
    setModalOpen(true);
  };

  const handleAddRateChange = async () => {
    setError(null);
    const cents = parseDollarsToCents(rateInput, false);
    if (cents === null || cents <= 0) {
      setError('Enter a valid hourly rate (e.g. 21.50).');
      return;
    }
    if (cents > 25000) {
      const ok = await confirmDialog({
        title: 'Confirm high hourly rate',
        message: `Hourly rate is ${formatMoney(cents)}/hr — double-check if you meant ${(cents / 10000).toFixed(2)}. Add this rate anyway?`,
        confirmLabel: 'Add Rate',
      });
      if (!ok) return;
    }
    try {
      parsePeriodId(effectiveFrom);
    } catch {
      setError('Select a valid effective pay period.');
      return;
    }
    setRates((prev) => {
      const filtered = prev.filter((r) => r.effectiveFromPeriodId !== effectiveFrom);
      return [...filtered, { effectiveFromPeriodId: effectiveFrom, rateCents: cents }].sort(
        (a, b) => a.effectiveFromPeriodId.localeCompare(b.effectiveFromPeriodId),
      );
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Employee name is required.');
      return;
    }

    // Warn before creating a duplicate employee name (#139)
    const duplicate = allNonDeleted.find(
      (emp) => emp.name.trim().toLowerCase() === trimmed.toLowerCase() && emp.id !== editing?.id,
    );
    if (duplicate) {
      const ok = await confirmDialog({
        title: 'Duplicate employee name',
        message: `An employee named "${duplicate.name}" already exists. Adding a duplicate can split shifts and break overtime. Save anyway?`,
        confirmLabel: 'Save Anyway',
      });
      if (!ok) return;
    }

    // Warn before changing role (Regular DSP <-> Case Manager) on an employee with history (#155)
    if (editing && editing.type !== type) {
      const hasHistory = dataset.entries.some(
        (ent) => !ent.deleted && ent.employeeId === editing.id && ent.hundredths > 0,
      );
      if (hasHistory) {
        const ok = await confirmDialog({
          title: `Change ${editing.name}'s pay role?`,
          message: `Changing ${editing.name}'s role between Regular DSP and Case Manager will recalculate OT and salary floor across all past periods. Continue?`,
          confirmLabel: 'Change Role',
        });
        if (!ok) return;
      }
    }

    if (hireDate) {
      const yr = Number.parseInt(hireDate.slice(0, 4), 10);
      const maxYr = new Date().getFullYear() + 1;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate) || yr < 1950 || yr > maxYr) {
        setError(`Enter a valid hire date between 1950 and ${maxYr}.`);
        return;
      }
    }

    try {
      parsePeriodId(effectiveFrom);
    } catch {
      setError('Select a valid effective pay period.');
      return;
    }

    let finalRates = [...rates];
    if (finalRates.length === 0) {
      const cents = parseDollarsToCents(rateInput, false);
      if (cents === null || cents <= 0) {
        setError('Enter a valid starting hourly rate.');
        return;
      }
      if (cents > 25000) {
        const ok = await confirmDialog({
          title: 'Confirm high hourly rate',
          message: `Starting hourly rate is ${formatMoney(cents)}/hr — double-check for missing decimal. Save anyway?`,
          confirmLabel: 'Save Anyway',
        });
        if (!ok) return;
      }
      finalRates = [{ effectiveFromPeriodId: effectiveFrom, rateCents: cents }];
    } else if (editing) {
      // Auto-apply a modified rate input even if the user clicked Save Changes without clicking
      // "Add Rate Change" first (#20)
      const typedCents = parseDollarsToCents(rateInput, false);
      const currentEffective = getEffectiveRateCents(
        { ...editing, rates: finalRates },
        activePeriodId,
      );
      const alreadyScheduled = finalRates.some(
        (r) => r.effectiveFromPeriodId === effectiveFrom && r.rateCents === typedCents,
      );
      if (
        typedCents !== null &&
        typedCents > 0 &&
        typedCents !== currentEffective &&
        !alreadyScheduled
      ) {
        if (typedCents > 25000) {
          const ok = await confirmDialog({
            title: 'Confirm high hourly rate',
            message: `New hourly rate is ${formatMoney(typedCents)}/hr — double-check for missing decimal. Save anyway?`,
            confirmLabel: 'Save Anyway',
          });
          if (!ok) return;
        }
        finalRates = [
          ...finalRates.filter((r) => r.effectiveFromPeriodId !== effectiveFrom),
          { effectiveFromPeriodId: effectiveFrom, rateCents: typedCents },
        ].sort((a, b) => a.effectiveFromPeriodId.localeCompare(b.effectiveFromPeriodId));
      }
    }

    const record: Employee = editing
      ? {
          ...editing,
          name: trimmed,
          type,
          hireDate: hireDate ? (hireDate as ISODate) : undefined,
          rates: finalRates,
          updatedAt: Date.now(),
        }
      : {
          id: generateId('emp'),
          name: trimmed,
          type,
          active: true,
          hireDate: hireDate ? (hireDate as ISODate) : undefined,
          rates: finalRates,
          order: dataset.employees.length,
          updatedAt: Date.now(),
          deleted: false,
        };

    setSubmitting(true);
    try {
      await saveEmployee(record);
      setModalOpen(false);
      showToast(editing ? `Saved ${trimmed}` : `Added ${trimmed}`);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (emp: Employee) => {
    if (emp.active) {
      const ok = await confirmDialog({
        title: `Deactivate ${emp.name}?`,
        message: `Deactivate ${emp.name}? Past payroll history stays intact and you can reactivate anytime.`,
        confirmLabel: 'Deactivate',
        tone: 'danger',
      });
      if (!ok) return;
    }
    await saveEmployee({ ...emp, active: !emp.active, updatedAt: Date.now() });
    showToast(emp.active ? `Deactivated ${emp.name}` : `Reactivated ${emp.name}`, 'info');
  };

  // Safe delete strictly for 0-history typo employees (#22)
  const handleDeleteTypoEmployee = async (emp: Employee) => {
    if (employeesWithHistory.has(emp.id)) return;
    const ok = await confirmDialog({
      title: `Delete ${emp.name}?`,
      message: `Permanently delete "${emp.name}" (0 logged shifts)?`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    await saveEmployee({ ...emp, active: false, deleted: true, updatedAt: Date.now() });
    showToast(`Deleted ${emp.name}`, 'info');
  };

  const { registerNode, capturePositions, movedId } = useFlipListAnimation(
    employees.map((e) => e.id),
  );

  const handleMoveEmployee = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= employees.length) return;
    const moved = employees[idx]!;
    capturePositions(moved.id);
    const reordered = [...employees];
    reordered.splice(idx, 1);
    reordered.splice(target, 0, moved);
    await saveEmployeesBatch(reordered.map((e, i) => ({ ...e, order: i })));
  };

  return (
    <div className="space-y-6">
      {/* Unified Editorial Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2.5">
          <div>
            <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
              Employees
            </h1>
            <p className="mt-0.5 text-xs text-muted">
              Manage Direct Support Professionals, Case Managers, and effective-dated pay rates.
            </p>
          </div>

          <div className="inline-flex h-9 items-center rounded border border-border bg-surface-2 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setShowInactive(false)}
              className={`h-full rounded-sm px-3 font-semibold transition-colors cursor-pointer ${
                !showInactive ? 'bg-accent-soft text-accent-text' : 'text-muted hover:text-text'
              }`}
            >
              Active ({stats.activeCount})
            </button>
            <button
              type="button"
              onClick={() => setShowInactive(true)}
              className={`h-full rounded-sm px-3 font-semibold transition-colors cursor-pointer ${
                showInactive ? 'bg-accent-soft text-accent-text' : 'text-muted hover:text-text'
              }`}
            >
              All ({stats.totalCount})
            </button>
          </div>
        </div>

        <Button variant="primary" size="sm" onClick={openCreate}>
          <PlusIcon className="h-4 w-4" />
          <span>Add Employee</span>
        </Button>
      </div>

      {/* 2C Telemetry Strip with Subtle Visual Icons */}
      <section className="telemetry-strip rounded border border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded bg-accent-soft/70 text-accent-text">
            <UsersIcon className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-accent-text">
              Active Roster
            </div>
            <div className="font-num text-lg font-bold text-text leading-tight">
              {stats.activeCount} DSPs
            </div>
          </div>
        </div>
        <div className="hidden sm:block h-7 w-px bg-border/80" />
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded bg-surface text-accent-text border border-border/70">
            <ShieldCheckIcon className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Case Managers
            </div>
            <div className="font-num text-base font-bold text-text leading-tight">{stats.cms}</div>
          </div>
        </div>
        <div className="hidden sm:block h-7 w-px bg-border/80" />
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Regular DSPs
          </div>
          <div className="font-num text-base font-bold text-text leading-tight">{stats.regs}</div>
        </div>
        <div className="hidden sm:block h-7 w-px bg-border/80" />
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Avg Rate ({formatPeriodLabel(activePeriodId, 'short')})
          </div>
          <div className="font-num text-base font-bold text-accent-text leading-tight">
            {formatMoney(stats.avgRateCents)}/hr
          </div>
        </div>
      </section>

      {employees.length === 0 ? (
        <Card className="py-10 text-center text-sm text-muted">
          No employees found. Click <strong>Add Employee</strong> to add your first DSP.
        </Card>
      ) : (
        <>
          {/* Mobile Compact Cards */}
          <div className="space-y-2.5 md:hidden">
            {employees.map((emp) => {
              const rate = getEffectiveRateCents(emp, activePeriodId);
              const missingRate = rate <= 0;
              return (
                <Card key={emp.id} className={!emp.active ? 'opacity-60' : ''}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <EmployeeAvatar name={emp.name} isCaseManager={emp.type === 'case_manager'} />
                      <div>
                        <div className="font-semibold text-text">{emp.name}</div>
                        <div className="text-xs text-muted">
                          {emp.type === 'case_manager' ? 'Case Manager' : 'Regular DSP'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`font-num text-base font-bold ${
                          missingRate ? 'italic text-danger' : 'text-text'
                        }`}
                      >
                        {formatMoney(rate)}
                      </div>
                      <div className="text-[10px] text-muted">/hr</div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-2.5">
                    <IconActionButton
                      icon={<EditIcon className="h-3.5 w-3.5" />}
                      label="Edit"
                      tone="accent"
                      expanded
                      onClick={() => openEdit(emp)}
                    />
                    <IconActionButton
                      icon={
                        emp.active ? (
                          <UserMinusIcon className="h-3.5 w-3.5" />
                        ) : (
                          <UserCheckIcon className="h-3.5 w-3.5" />
                        )
                      }
                      label={emp.active ? 'Deactivate' : 'Reactivate'}
                      tone={emp.active ? 'danger' : 'success'}
                      expanded
                      onClick={() => void toggleActive(emp)}
                    />
                    {!employeesWithHistory.has(emp.id) && (
                      <IconActionButton
                        icon={<TrashIcon className="h-3.5 w-3.5" />}
                        label="Delete"
                        tone="danger"
                        expanded
                        onClick={() => void handleDeleteTypoEmployee(emp)}
                      />
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Desktop 2C Roster Table with Hover-Expand Semantic Icon Actions */}
          <div className="hidden md:block overflow-x-auto rounded border border-border bg-surface-2 shadow-lg">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
                  <th className="density-cell text-left">Employee</th>
                  <th className="density-cell text-left">Pay Type</th>
                  <th className="density-cell text-right">Effective Rate</th>
                  <th className="density-cell text-right">Rate Schedule</th>
                  <th className="density-cell text-right">Hire Date</th>
                  <th className="density-cell text-left">Status</th>
                  <th className="density-cell text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((emp, idx) => {
                  const effectiveRate = getEffectiveRateCents(emp, activePeriodId);
                  const missingRate = effectiveRate <= 0;
                  const canDelete = !employeesWithHistory.has(emp.id);
                  return (
                    <tr
                      key={emp.id}
                      ref={registerNode(emp.id)}
                      className={`zebra-row row-rail border-b border-border/40 transition-colors hover:bg-accent-soft/30 ${
                        missingRate ? 'row-flag-error' : ''
                      } ${!emp.active ? 'opacity-60' : ''} ${
                        movedId === emp.id ? 'bg-accent-soft/55' : ''
                      }`}
                    >
                      <td className="density-cell">
                        <div className="flex items-center gap-2.5">
                          <EmployeeAvatar
                            name={emp.name}
                            isCaseManager={emp.type === 'case_manager'}
                          />
                          <span className="font-medium text-text">{emp.name}</span>
                        </div>
                      </td>
                      <td className="density-cell">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                            emp.type === 'case_manager'
                              ? 'border-accent-text/30 bg-accent-soft/75 text-accent-text'
                              : 'border-border bg-surface text-muted'
                          }`}
                        >
                          {emp.type === 'case_manager' && (
                            <ShieldCheckIcon className="h-3 w-3 shrink-0" />
                          )}
                          <span>
                            {emp.type === 'case_manager' ? 'Case Manager' : 'Regular DSP'}
                          </span>
                        </span>
                      </td>
                      <td className="density-cell text-right font-bold text-text">
                        {missingRate ? (
                          <span
                            title="Rate is $0.00 — edit employee to set rate"
                            className="anomaly-cell-error inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-num"
                          >
                            <WarningIcon className="h-3 w-3 not-italic" />
                            {formatMoney(effectiveRate)}
                          </span>
                        ) : (
                          <MoneyText
                            cents={effectiveRate}
                            formatted={formatMoney(effectiveRate)}
                            deemphasizeUnits
                          />
                        )}
                      </td>
                      <td className="font-num density-cell text-right text-muted">
                        {emp.rates.length === 1
                          ? `from ${emp.rates[0]!.effectiveFromPeriodId}`
                          : `${emp.rates.length} entries`}
                      </td>
                      <td className="font-num density-cell text-right text-muted">
                        {emp.hireDate ?? <span className="text-muted/30">·</span>}
                      </td>
                      <td className="density-cell">
                        <span className="inline-flex items-center gap-1.5 text-[11px]">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              emp.active ? 'bg-success' : 'bg-danger/70'
                            }`}
                          />
                          <span className={emp.active ? 'text-success font-medium' : 'text-muted'}>
                            {emp.active ? 'Active' : 'Inactive'}
                          </span>
                        </span>
                      </td>
                      <td className="density-cell text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {employees.length > 1 && (
                            <div className="inline-flex items-center gap-0.5 mr-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => void handleMoveEmployee(idx, -1)}
                                title="Move up on Payroll sheet"
                                aria-label={`Move ${emp.name} up`}
                                className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === employees.length - 1}
                                onClick={() => void handleMoveEmployee(idx, 1)}
                                title="Move down on Payroll sheet"
                                aria-label={`Move ${emp.name} down`}
                                className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                              >
                                ↓
                              </button>
                            </div>
                          )}
                          <IconActionButton
                            icon={<EditIcon className="h-3.5 w-3.5" />}
                            label="Edit"
                            tone="accent"
                            onClick={() => openEdit(emp)}
                          />
                          <IconActionButton
                            icon={
                              emp.active ? (
                                <UserMinusIcon className="h-3.5 w-3.5" />
                              ) : (
                                <UserCheckIcon className="h-3.5 w-3.5" />
                              )
                            }
                            label={emp.active ? 'Deactivate' : 'Reactivate'}
                            tone={emp.active ? 'danger' : 'success'}
                            onClick={() => void toggleActive(emp)}
                          />
                          {canDelete && (
                            <IconActionButton
                              icon={<TrashIcon className="h-3.5 w-3.5" />}
                              label="Delete"
                              tone="danger"
                              title="Delete unused typo employee (0 shifts)"
                              onClick={() => void handleDeleteTypoEmployee(emp)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add Employee'}
        subtitle="Rate changes apply from the effective period onward."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <label className="mb-1 block text-[11px] font-medium text-muted" htmlFor="emp-name">
                Full Name
              </label>
              <Input
                id="emp-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Alex Rivera"
                required
                className="min-h-0 h-9 py-1.5 text-xs"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="mb-1 block text-[11px] font-medium text-muted" htmlFor="emp-hire">
                Hire Date (optional)
              </label>
              <Input
                id="emp-hire"
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
                className="font-num min-h-0 h-9 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-muted" htmlFor="emp-type">
              Role / Pay Type
            </label>
            <Select
              id="emp-type"
              value={type}
              onChange={(e) => setType(e.target.value as EmployeeType)}
              className="min-h-0 h-9 w-full py-1.5 text-xs"
            >
              <option value="regular">Regular DSP (OT over threshold)</option>
              <option value="case_manager">Case Manager (No OT · Monthly floor)</option>
            </Select>
          </div>

          <div className="space-y-2.5 rounded border border-border bg-surface-2 p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Hourly Rate Schedule
            </div>

            {rates.length > 0 && (
              <div className="space-y-1">
                {rates.map((r) => (
                  <div
                    key={r.effectiveFromPeriodId}
                    className="flex items-center justify-between rounded-sm border border-border/60 bg-bg px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-muted">
                      From{' '}
                      <strong className="text-text">
                        {safeFormatPeriodLabel(r.effectiveFromPeriodId)}
                      </strong>{' '}
                      <span className="font-num text-[11px]">({r.effectiveFromPeriodId})</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-num font-semibold text-text">
                        {formatMoney(r.rateCents)}/hr
                      </span>
                      {rates.length > 1 && (
                        <IconActionButton
                          icon={<TrashIcon className="h-3.5 w-3.5" />}
                          label="Remove"
                          tone="danger"
                          className="h-6"
                          onClick={() =>
                            setRates((prev) =>
                              prev.filter(
                                (item) => item.effectiveFromPeriodId !== r.effectiveFromPeriodId,
                              ),
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-12 items-end">
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] text-muted" htmlFor="emp-rate">
                  {rates.length === 0 ? 'Starting Rate ($/hr)' : 'New Rate ($/hr)'}
                </label>
                <Input
                  id="emp-rate"
                  inputMode="decimal"
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                  placeholder="20.00"
                  className="font-num min-h-0 h-9 py-1.5 text-xs"
                />
              </div>
              <div className={editing ? 'sm:col-span-5' : 'sm:col-span-8'}>
                <span className="mb-1 block text-[11px] text-muted">Effective Period</span>
                {(() => {
                  const parsed = (() => {
                    try {
                      return parsePeriodId(effectiveFrom);
                    } catch {
                      return parsePeriodId(activePeriodId);
                    }
                  })();
                  const baseYr = new Date().getFullYear();
                  const yrs = Array.from(
                    new Set([parsed.year, baseYr - 1, baseYr, baseYr + 1, baseYr + 2]),
                  ).sort((a, b) => a - b);
                  return (
                    <div className="grid grid-cols-3 gap-1.5">
                      <Select
                        aria-label="Effective month"
                        value={parsed.month}
                        onChange={(e) =>
                          setEffectiveFrom(
                            makePeriodId(
                              parsed.year,
                              Number.parseInt(e.target.value, 10),
                              parsed.half,
                            ),
                          )
                        }
                        className="min-h-0 h-9 px-2 py-1 text-xs"
                      >
                        {SHORT_MONTHS.map((m, i) => (
                          <option key={m} value={i + 1}>
                            {m}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label="Effective year"
                        value={parsed.year}
                        onChange={(e) =>
                          setEffectiveFrom(
                            makePeriodId(
                              Number.parseInt(e.target.value, 10),
                              parsed.month,
                              parsed.half,
                            ),
                          )
                        }
                        className="font-num min-h-0 h-9 px-2 py-1 text-xs"
                      >
                        {yrs.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label="Effective half"
                        value={parsed.half}
                        onChange={(e) =>
                          setEffectiveFrom(
                            makePeriodId(parsed.year, parsed.month, e.target.value as PeriodHalf),
                          )
                        }
                        className="font-num min-h-0 h-9 px-2 py-1 text-xs"
                      >
                        <option value="A">1–15</option>
                        <option value="B">16–End</option>
                      </Select>
                    </div>
                  );
                })()}
              </div>
              {editing && (
                <div className="sm:col-span-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleAddRateChange}
                    className="min-h-0 h-9 w-full text-xs"
                  >
                    Add Rate
                  </Button>
                </div>
              )}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-sm bg-danger-bg px-3 py-2 text-xs text-danger">
              <WarningIcon className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setModalOpen(false)}
              disabled={submitting}
              className="min-h-[36px] text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={submitting}
              className="min-h-[36px] text-xs"
            >
              {submitting ? 'Saving…' : editing ? 'Save Changes' : 'Add Employee'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
