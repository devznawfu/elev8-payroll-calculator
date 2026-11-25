import { useState, type FormEvent } from 'react';
import {
  formatMoney,
  parseDollarsToCents,
  type OverridableField,
  type RowCalcResult,
} from '../../domain';
import { Button, Input, Modal } from '../../ui/Components';
import { WarningIcon } from '../../ui/Icons';

const FIELD_LABELS: Record<OverridableField, string> = {
  regPay: 'Regular Pay',
  otPay: 'Overtime Pay',
  holidayPay: 'Holiday Pay',
  sickPay: 'Sick Pay',
  totalPay: 'Total Pay',
};

function getCalculatedCents(row: RowCalcResult, field: OverridableField): number {
  switch (field) {
    case 'regPay':
      return row.calculatedRegPayCents;
    case 'otPay':
      return row.calculatedOtPayCents;
    case 'holidayPay':
      return row.calculatedHolidayPayCents;
    case 'sickPay':
      return row.calculatedSickPayCents;
    case 'totalPay':
      return row.calculatedTotalPayBeforeTopUpCents + row.cmTopUpCents;
  }
}

export function OverrideModal({
  open,
  row,
  field,
  onClose,
  onSave,
  onClear,
}: {
  open: boolean;
  row: RowCalcResult | null;
  field: OverridableField | null;
  onClose: () => void;
  onSave: (cents: number, note: string) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const existing = row && field ? row.overrides[field] : undefined;
  const calcCents = existing
    ? existing.calculatedCents
    : row && field
      ? getCalculatedCents(row, field)
      : 0;

  const [amountStr, setAmountStr] = useState(() =>
    existing ? (existing.overriddenCents / 100).toFixed(2) : (calcCents / 100).toFixed(2),
  );
  const [note, setNote] = useState(() => existing?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open || !row || !field) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = parseDollarsToCents(amountStr, true);
    if (parsed === null) {
      setError('Enter a valid dollar amount (e.g. 520.00).');
      return;
    }
    if (note.trim().length < 2) {
      setError('A note is required when overriding a calculated amount.');
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed, note.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Override ${FIELD_LABELS[field]}`}
      subtitle={`${row.employeeName} · Calculated value: ${formatMoney(calcCents)}`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-sm border border-border bg-surface-2 px-3 py-2 text-sm text-muted">
          Formula amount:{' '}
          <span className="font-semibold text-text tabular-nums">{formatMoney(calcCents)}</span>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-text" htmlFor="ov-amount">
            Override Amount ($)
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setAmountStr((prev) => {
                  const t = prev.trim();
                  if (!t) return '-';
                  return t.startsWith('-') ? t.slice(1) : `-${t}`;
                })
              }
              title="Toggle positive / negative sign"
              aria-label="Toggle negative sign"
              className="font-num flex h-[44px] w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-2 text-sm font-bold text-muted hover:border-accent-text/50 hover:text-text cursor-pointer"
            >
              ±
            </button>
            <Input
              id="ov-amount"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-text" htmlFor="ov-note">
            Reason / Note (required)
          </label>
          <Input
            id="ov-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Retro adjustment approved by owner"
            required
          />
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-sm bg-danger-bg px-3 py-2 text-sm text-danger">
            <WarningIcon className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {existing ? (
            <Button
              type="button"
              variant="danger"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onClear();
                  onClose();
                } finally {
                  setSaving(false);
                }
              }}
            >
              Remove Override
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              Save Override
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
