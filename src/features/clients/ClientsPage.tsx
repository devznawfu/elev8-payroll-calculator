import { useMemo, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import type { Client } from '../../domain';
import { usePayroll } from '../../app/PayrollContext';
import { generateId, saveClient, saveClientsBatch } from '../../data/repo/payrollRepo';
import { Button, IconActionButton } from '../../ui/Components';
import { useUiFeedback } from '../../ui/UiFeedback';
import { useFlipListAnimation } from '../../ui/useFlipListAnimation';
import {
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  GripVerticalIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
} from '../../ui/Icons';

export function ClientsPage() {
  const { dataset } = usePayroll();
  const { confirmDialog, showToast } = useUiFeedback();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [dragArmedIdx, setDragArmedIdx] = useState<number | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const clients = useMemo<Client[]>(
    () => dataset.clients.filter((c) => !c.deleted).sort((a, b) => a.order - b.order),
    [dataset.clients],
  );

  const activeCount = clients.filter((c) => c.active).length;

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (adding) return;
    setError(null);
    const trimmedCode = code.trim().toUpperCase();
    if (!trimmedCode || trimmedCode.length > 10) {
      setError('Enter a short client code (e.g. C1, C2, C3, C4 — max 10 characters).');
      return;
    }
    const dup = clients.find((c) => c.code.toUpperCase() === trimmedCode);
    if (dup) {
      setError(
        dup.active
          ? `Client code "${trimmedCode}" already exists.`
          : `Client code "${trimmedCode}" already exists (hidden — click Show below to unhide it).`,
      );
      return;
    }
    setAdding(true);
    try {
      await saveClient({
        id: generateId('client'),
        code: trimmedCode,
        name: name.trim() || undefined,
        active: true,
        order: clients.length,
        updatedAt: Date.now(),
        deleted: false,
      });
      setCode('');
      setName('');
      showToast(`Added client ${trimmedCode}`);
    } finally {
      setAdding(false);
    }
  };

  const { registerNode, capturePositions, movedId } = useFlipListAnimation(
    clients.map((c) => c.id),
  );

  const reorderClients = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= clients.length) return;
    const moved = clients[fromIdx]!;
    capturePositions(moved.id);
    const reordered = [...clients];
    reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    const updated = reordered.map((c, idx) => ({ ...c, order: idx }));
    await saveClientsBatch(updated);
  };

  const handleDragStart = (e: DragEvent<HTMLTableRowElement>, idx: number) => {
    if (dragArmedIdx !== idx) {
      e.preventDefault();
      return;
    }
    setDragIndex(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(idx));
  };

  const handleSaveEdit = async (client: Client) => {
    setError(null);
    const trimmedCode = editCode.trim().toUpperCase();
    if (!trimmedCode || trimmedCode.length > 10) {
      setError('Client code must be 1–10 characters.');
      return;
    }
    const dup = clients.find((c) => c.id !== client.id && c.code.toUpperCase() === trimmedCode);
    if (dup) {
      setError(`Client code "${trimmedCode}" already exists.`);
      return;
    }
    await saveClient({
      ...client,
      code: trimmedCode,
      name: editName.trim() || undefined,
      updatedAt: Date.now(),
    });
    setEditingId(null);
    showToast(`Saved client ${trimmedCode}`);
  };

  const handleDragOver = (e: DragEvent<HTMLTableRowElement>, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropIndex !== idx) setDropIndex(idx);
  };

  const handleDrop = async (e: DragEvent<HTMLTableRowElement>, targetIdx: number) => {
    e.preventDefault();
    const fromIdx = dragIndex;
    setDragIndex(null);
    setDropIndex(null);
    if (fromIdx !== null && fromIdx !== targetIdx) {
      await reorderClients(fromIdx, targetIdx);
    }
  };

  const handleGripKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowUp' && idx > 0) {
      e.preventDefault();
      void reorderClients(idx, idx - 1);
    } else if (e.key === 'ArrowDown' && idx < clients.length - 1) {
      e.preventDefault();
      void reorderClients(idx, idx + 1);
    }
  };

  const toggleActive = async (client: Client) => {
    await saveClient({ ...client, active: !client.active, updatedAt: Date.now() });
  };

  const handleDelete = async (client: Client) => {
    const loggedCount = dataset.entries.filter(
      (e) => !e.deleted && e.kind === 'client' && e.clientId === client.id && e.hundredths > 0,
    ).length;
    const msg =
      loggedCount > 0
        ? `"${client.code}" has ${loggedCount} logged shift(s) in payroll history. Past pay totals stay intact, or you can use Hide instead. Delete "${client.code}" anyway?`
        : `Delete client "${client.code}"?`;
    const ok = await confirmDialog({
      title: `Delete client ${client.code}?`,
      message: msg,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    await saveClient({ ...client, active: false, deleted: true, updatedAt: Date.now() });
    showToast(`Deleted client ${client.code}`, 'info');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Unified Editorial Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[28px] font-normal tracking-[-0.015em] text-text leading-tight">
            Clients
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Manage client columns shown in payroll sheets and drag to set column order.
          </p>
        </div>
        <span className="font-num text-xs text-muted">
          <strong className="text-success">{activeCount}</strong> shown ·{' '}
          {clients.length - activeCount} hidden
        </span>
      </div>

      {/* Compact Single-Row Inline Add Bar */}
      <div className="telemetry-strip rounded border border-border px-3 py-2.5">
        <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2">
          <input
            id="cl-code"
            aria-label="Client code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code (e.g. C1)"
            maxLength={10}
            required
            className="font-num h-9 w-28 rounded-sm border border-border bg-bg px-2.5 text-xs uppercase text-text placeholder:text-muted/50 focus:border-accent-text focus:outline-none"
          />
          <input
            id="cl-name"
            aria-label="Display label (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Display label (optional)"
            className="h-9 min-w-[160px] flex-1 rounded-sm border border-border bg-bg px-2.5 text-xs text-text placeholder:text-muted/50 focus:border-accent-text focus:outline-none"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={adding}
            className="min-h-[36px]"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add</span>
          </Button>
        </form>
        {error && (
          <div className="mt-2 flex items-center gap-2 rounded-sm bg-danger-bg px-2.5 py-1.5 text-xs text-danger">
            <WarningIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* 2C Draggable Client Columns Table */}
      <div className="overflow-x-auto rounded border border-border bg-surface-2 shadow-lg">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border bg-surface text-[10px] font-semibold uppercase tracking-wider text-muted">
              <th className="density-cell w-10 text-center">#</th>
              <th className="density-cell text-left">Code</th>
              <th className="density-cell text-left">Label</th>
              <th className="density-cell text-left">Status</th>
              <th className="density-cell text-right">Actions</th>
              <th className="density-cell w-12 text-center" title="Drag rows to reorder columns">
                Drag
              </th>
            </tr>
          </thead>
          <tbody>
            {clients.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted">
                  No clients added yet.
                </td>
              </tr>
            ) : (
              clients.map((client, idx) => {
                const isDragging = dragIndex === idx;
                const isDropTarget = dropIndex === idx && dragIndex !== null && dragIndex !== idx;
                const isEditing = editingId === client.id;
                return (
                  <tr
                    key={client.id}
                    ref={registerNode(client.id)}
                    draggable={dragArmedIdx === idx}
                    onDragStart={(e) => handleDragStart(e, idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={(e) => void handleDrop(e, idx)}
                    onDragEnd={() => {
                      setDragArmedIdx(null);
                      setDragIndex(null);
                      setDropIndex(null);
                    }}
                    className={`zebra-row row-rail border-b border-border/40 transition-colors hover:bg-accent-soft/30 ${
                      !client.active ? 'opacity-55' : ''
                    } ${isDragging ? 'opacity-40 bg-accent-soft/20' : ''} ${
                      isDropTarget ? 'border-t-2 border-t-accent-text' : ''
                    } ${movedId === client.id ? 'bg-accent-soft/55' : ''}`}
                  >
                    <td className="font-num density-cell text-center text-muted">{idx + 1}</td>
                    <td className="density-cell">
                      {isEditing ? (
                        <input
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          maxLength={10}
                          aria-label="Edit client code"
                          className="font-num h-8 w-20 rounded-sm border border-accent-text bg-bg px-2 text-xs uppercase text-text focus:outline-none"
                        />
                      ) : (
                        <span className="font-num inline-flex h-7 min-w-[42px] items-center justify-center rounded-sm bg-accent-soft px-2 font-bold text-accent-text">
                          {client.code}
                        </span>
                      )}
                    </td>
                    <td className="density-cell font-medium text-text">
                      {isEditing ? (
                        <input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="Edit client label"
                          placeholder={`Client ${client.code}`}
                          className="h-8 w-full min-w-[120px] rounded-sm border border-accent-text bg-bg px-2 text-xs text-text focus:outline-none"
                        />
                      ) : (
                        client.name || `Client ${client.code}`
                      )}
                    </td>
                    <td className="density-cell">
                      <span className="inline-flex items-center gap-1.5 text-[11px]">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            client.active ? 'bg-success' : 'bg-muted'
                          }`}
                        />
                        <span className={client.active ? 'text-text' : 'text-muted'}>
                          {client.active ? 'Shown' : 'Hidden'}
                        </span>
                      </span>
                    </td>
                    <td className="density-cell text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            className="min-h-[30px] px-2.5 py-1 text-xs"
                            onClick={() => void handleSaveEdit(client)}
                          >
                            Save
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="min-h-[30px] px-2.5 py-1 text-xs"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <IconActionButton
                            icon={<EditIcon className="h-3.5 w-3.5" />}
                            label="Edit"
                            tone="accent"
                            onClick={() => {
                              setEditingId(client.id);
                              setEditCode(client.code);
                              setEditName(client.name ?? '');
                              setError(null);
                            }}
                          />
                          <IconActionButton
                            icon={
                              client.active ? (
                                <EyeIcon className="h-3.5 w-3.5" />
                              ) : (
                                <EyeOffIcon className="h-3.5 w-3.5" />
                              )
                            }
                            label={client.active ? 'Hide' : 'Show'}
                            tone={client.active ? 'neutral' : 'warning'}
                            onClick={() => void toggleActive(client)}
                          />
                          <IconActionButton
                            icon={<TrashIcon className="h-3.5 w-3.5" />}
                            label="Delete"
                            tone="danger"
                            onClick={() => void handleDelete(client)}
                          />
                        </div>
                      )}
                    </td>
                    <td className="density-cell text-center">
                      <div className="inline-flex items-center justify-center gap-0.5">
                        {/* Mobile touch-friendly reorder arrows (#25) */}
                        <div className="inline-flex items-center gap-0.5 md:hidden">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void reorderClients(idx, idx - 1)}
                            aria-label={`Move ${client.code} up`}
                            className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === clients.length - 1}
                            onClick={() => void reorderClients(idx, idx + 1)}
                            aria-label={`Move ${client.code} down`}
                            className="h-7 w-7 rounded-sm border border-border bg-bg text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                          >
                            ↓
                          </button>
                        </div>
                        {/* Desktop drag handle (armed on pointerdown so text/buttons don't drag #149) */}
                        <button
                          type="button"
                          onPointerDown={() => setDragArmedIdx(idx)}
                          onPointerUp={() => setDragArmedIdx(null)}
                          onKeyDown={(e) => handleGripKeyDown(e, idx)}
                          aria-label={`Reorder ${client.code} (drag or use up/down arrow keys)`}
                          title="Drag to reorder (or press ↑ / ↓)"
                          className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-accent-text cursor-grab active:cursor-grabbing"
                        >
                          <GripVerticalIcon className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
