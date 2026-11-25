import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PlusIcon } from './Icons';

type ToolTab = 'calc' | 'notes' | 'tasks';

interface DeskTask {
  id: string;
  text: string;
  done: boolean;
}

const NOTES_KEY = 'elev8-desk-notes';
const TASKS_KEY = 'elev8-desk-tasks';
const TAB_KEY = 'elev8-desk-tab';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const MONTH_NAMES = [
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
] as const;

function formatCalcResult(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  const rounded = Math.round(n * 1e9) / 1e9;
  const str = String(rounded);
  if (str.length > 12) return rounded.toPrecision(8);
  return str;
}

function applyOperator(a: number, b: number, op: string): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? Number.NaN : a / b;
    default:
      return b;
  }
}

function opSymbol(op: string | null): string {
  if (op === '*') return '×';
  if (op === '/') return '÷';
  if (op === '-') return '−';
  return op ?? '';
}

function MiniClockCalendar() {
  const [now, setNow] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const timeStr = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }).format(now),
    [now],
  );

  const dateStr = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(now),
    [now],
  );

  const calendarCells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDow; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const isViewingCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth();
  const todayDay = now.getDate();

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div className="card-elevated rounded-lg border border-border/80 p-3.5 space-y-3">
      {/* Live Clock Header */}
      <div className="flex items-baseline justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="font-num text-xl font-bold tracking-tight text-text leading-none">
          {timeStr}
        </div>
        <div className="text-[11px] font-medium text-muted">{dateStr}</div>
      </div>

      {/* Month Switcher */}
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          aria-label="Previous calendar month"
          className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
        >
          <ChevronLeftIcon className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            setViewYear(now.getFullYear());
            setViewMonth(now.getMonth());
          }}
          title="Jump to current month"
          className="text-xs font-semibold text-text hover:text-accent-text transition-colors cursor-pointer"
        >
          {MONTH_NAMES[viewMonth]} {viewYear}
        </button>

        <button
          type="button"
          onClick={() => shiftMonth(1)}
          aria-label="Next calendar month"
          className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
        >
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 7-Column Calendar Grid */}
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {WEEKDAYS.map((w, i) => (
          <div key={i} className="text-[10px] font-semibold text-muted/70 pb-0.5">
            {w}
          </div>
        ))}
        {calendarCells.map((day, idx) => {
          if (day === null) {
            return <div key={`empty-${idx}`} className="h-6" />;
          }
          const isToday = isViewingCurrentMonth && day === todayDay;
          return (
            <div key={day} className="flex items-center justify-center">
              <span
                className={`font-num flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                  isToday
                    ? 'bg-accent text-accent-ink font-bold'
                    : 'text-text/85 hover:bg-surface-2'
                }`}
              >
                {day}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MiniCalculator() {
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [waitingNext, setWaitingNext] = useState(false);

  const inputDigit = (digit: string) => {
    if (display === 'Error') {
      setDisplay(digit);
      setStored(null);
      setOp(null);
      setWaitingNext(false);
      return;
    }
    if (waitingNext) {
      setDisplay(digit);
      setWaitingNext(false);
      return;
    }
    setDisplay((prev) => {
      if (prev === '0') return digit;
      if (prev.length >= 12) return prev;
      return prev + digit;
    });
  };

  const inputDot = () => {
    if (waitingNext || display === 'Error') {
      setDisplay('0.');
      setWaitingNext(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay((prev) => `${prev}.`);
    }
  };

  const clearAll = () => {
    setDisplay('0');
    setStored(null);
    setOp(null);
    setWaitingNext(false);
  };

  const backspace = () => {
    if (waitingNext || display === 'Error') {
      setDisplay('0');
      setWaitingNext(false);
      return;
    }
    setDisplay((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
  };

  const toggleSign = () => {
    const val = Number.parseFloat(display);
    if (!Number.isFinite(val) || val === 0) return;
    setDisplay(formatCalcResult(-val));
  };

  const percent = () => {
    const val = Number.parseFloat(display);
    if (!Number.isFinite(val)) return;
    setDisplay(formatCalcResult(val / 100));
  };

  const chooseOp = (nextOp: string) => {
    const curr = Number.parseFloat(display);
    if (!Number.isFinite(curr)) return;
    if (stored !== null && op && !waitingNext) {
      const result = applyOperator(stored, curr, op);
      const formatted = formatCalcResult(result);
      setDisplay(formatted);
      setStored(Number.isFinite(result) ? result : null);
    } else {
      setStored(curr);
    }
    setOp(nextOp);
    setWaitingNext(true);
  };

  const evaluate = () => {
    if (stored === null || !op) return;
    const curr = Number.parseFloat(display);
    if (!Number.isFinite(curr)) return;
    const result = applyOperator(stored, curr, op);
    setDisplay(formatCalcResult(result));
    setStored(null);
    setOp(null);
    setWaitingNext(true);
  };

  const numBtn =
    'font-num flex h-8 items-center justify-center rounded-sm border border-border/70 bg-bg/80 text-xs font-medium text-text hover:bg-surface hover:border-border transition-colors cursor-pointer select-none';
  const fnBtn =
    'font-num flex h-8 items-center justify-center rounded-sm border border-border/60 bg-surface-2 text-[11px] font-semibold text-muted hover:text-text hover:bg-surface transition-colors cursor-pointer select-none';
  const opBtn = (active: boolean) =>
    `font-num flex h-8 items-center justify-center rounded-sm border text-xs font-bold transition-colors cursor-pointer select-none ${
      active
        ? 'border-accent-text/50 bg-accent-soft text-accent-text'
        : 'border-border/70 bg-surface-2 text-accent-text hover:bg-accent-soft/60'
    }`;

  return (
    <div className="space-y-2.5">
      <div className="rounded-sm border border-border/80 bg-bg px-2.5 py-2 text-right">
        <div className="font-num h-3.5 text-[10px] text-muted truncate">
          {stored !== null && op ? `${formatCalcResult(stored)} ${opSymbol(op)}` : ''}
        </div>
        <div className="font-num text-lg font-bold text-text leading-tight truncate">{display}</div>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" onClick={clearAll} className={fnBtn}>
          C
        </button>
        <button type="button" onClick={toggleSign} className={fnBtn}>
          ±
        </button>
        <button type="button" onClick={percent} className={fnBtn}>
          %
        </button>
        <button
          type="button"
          onClick={() => chooseOp('/')}
          className={opBtn(op === '/' && waitingNext)}
        >
          ÷
        </button>

        {['7', '8', '9'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numBtn}>
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => chooseOp('*')}
          className={opBtn(op === '*' && waitingNext)}
        >
          ×
        </button>

        {['4', '5', '6'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numBtn}>
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => chooseOp('-')}
          className={opBtn(op === '-' && waitingNext)}
        >
          −
        </button>

        {['1', '2', '3'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numBtn}>
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => chooseOp('+')}
          className={opBtn(op === '+' && waitingNext)}
        >
          +
        </button>

        <button type="button" onClick={() => inputDigit('0')} className={numBtn}>
          0
        </button>
        <button type="button" onClick={inputDot} className={numBtn}>
          .
        </button>
        <button type="button" onClick={backspace} aria-label="Backspace" className={fnBtn}>
          ⌫
        </button>
        <button
          type="button"
          onClick={evaluate}
          className="btn-primary-elevated font-num flex h-8 items-center justify-center rounded-sm border border-accent-text/20 text-xs font-bold text-accent-ink hover:brightness-110 cursor-pointer select-none"
        >
          =
        </button>
      </div>
    </div>
  );
}

function DeskScratchpad() {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(NOTES_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_KEY, text);
    } catch {
      // ignore quota errors
    }
  }, [text]);

  return (
    <div className="space-y-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Jot down reminders, phone numbers, or quick notes…"
        aria-label="Desk scratchpad"
        rows={7}
        className="w-full resize-none rounded-sm border border-border/80 bg-bg px-2.5 py-2 text-xs leading-relaxed text-text placeholder:text-muted/50 focus:border-accent-text focus:outline-none"
      />
      <div className="flex items-center justify-between text-[10.5px] text-muted">
        <span className="font-num">
          {text.length > 0 ? `${text.length} chars · Saved` : 'Saved locally'}
        </span>
        {text.length > 0 && (
          <button
            type="button"
            onClick={() => setText('')}
            className="text-muted hover:text-danger transition-colors cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

function DeskTodoList() {
  const [tasks, setTasks] = useState<DeskTask[]>(() => {
    try {
      const raw = localStorage.getItem(TASKS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as DeskTask[]) : [];
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    } catch {
      // ignore quota errors
    }
  }, [tasks]);

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setTasks((prev) => [
      { id: `${Date.now()}-${Math.random()}`, text: trimmed, done: false },
      ...prev,
    ]);
    setDraft('');
  };

  const toggleTask = (id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const removeTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const doneCount = tasks.filter((t) => t.done).length;

  return (
    <div className="space-y-2.5">
      <form onSubmit={handleAdd} className="flex items-center gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a task…"
          aria-label="New task"
          className="h-8 flex-1 min-w-0 rounded-sm border border-border/80 bg-bg px-2.5 text-xs text-text placeholder:text-muted/50 focus:border-accent-text focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Add task"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border/80 bg-surface-2 text-accent-text hover:bg-accent-soft transition-colors cursor-pointer"
        >
          <PlusIcon className="h-3.5 w-3.5" />
        </button>
      </form>

      <div className="max-h-[168px] space-y-1 overflow-y-auto pr-0.5">
        {tasks.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted/70">No tasks yet.</p>
        ) : (
          tasks.map((t) => (
            <div
              key={t.id}
              className="group flex items-start gap-2 rounded-sm px-1.5 py-1 hover:bg-surface-2/80 transition-colors"
            >
              <input
                type="checkbox"
                checked={t.done}
                onChange={() => toggleTask(t.id)}
                aria-label={t.text}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent)] cursor-pointer"
              />
              <span
                className={`flex-1 min-w-0 text-xs leading-snug break-words ${
                  t.done ? 'line-through text-muted/65' : 'text-text'
                }`}
              >
                {t.text}
              </span>
              <button
                type="button"
                onClick={() => removeTask(t.id)}
                aria-label={`Delete ${t.text}`}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted hover:text-danger transition-opacity cursor-pointer"
              >
                <CloseIcon className="h-3 w-3" />
              </button>
            </div>
          ))
        )}
      </div>

      {doneCount > 0 && (
        <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[10.5px] text-muted">
          <span className="font-num">{doneCount} completed</span>
          <button
            type="button"
            onClick={() => setTasks((prev) => prev.filter((t) => !t.done))}
            className="text-muted hover:text-text transition-colors cursor-pointer"
          >
            Clear done
          </button>
        </div>
      )}
    </div>
  );
}

export function DeskRail({ onCollapse }: { onCollapse: () => void }) {
  const [activeTool, setActiveTool] = useState<ToolTab>(() => {
    try {
      const raw = localStorage.getItem(TAB_KEY);
      if (raw === 'calc' || raw === 'notes' || raw === 'tasks') return raw;
    } catch {
      // ignore
    }
    return 'calc';
  });

  useEffect(() => {
    try {
      localStorage.setItem(TAB_KEY, activeTool);
    } catch {
      // ignore
    }
  }, [activeTool]);

  return (
    <aside
      aria-label="Desk mini-tools"
      className="no-print hidden xl:flex w-[252px] shrink-0 flex-col gap-3.5 sticky top-[76px] self-start"
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
          Desk
        </span>
        <button
          type="button"
          onClick={onCollapse}
          className="text-[11px] text-muted hover:text-text transition-colors cursor-pointer"
        >
          Hide
        </button>
      </div>

      {/* 1. Mini Clock + Calendar */}
      <MiniClockCalendar />

      {/* 2. Switchable Mini-Tool Card: Calc / Notes / Tasks */}
      <div className="card-elevated rounded-lg border border-border/80 p-3.5 space-y-3">
        <div className="grid grid-cols-3 gap-1 rounded-sm border border-border/70 bg-bg/70 p-0.5 text-[11px]">
          {(
            [
              ['calc', 'Calc'],
              ['notes', 'Notes'],
              ['tasks', 'Tasks'],
            ] as const
          ).map(([id, label]) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTool(id)}
                className={`rounded-sm py-1 font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent-soft text-accent-text font-semibold'
                    : 'text-muted hover:text-text'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div key={activeTool} className="tab-enter">
          {activeTool === 'calc' && <MiniCalculator />}
          {activeTool === 'notes' && <DeskScratchpad />}
          {activeTool === 'tasks' && <DeskTodoList />}
        </div>
      </div>
    </aside>
  );
}
