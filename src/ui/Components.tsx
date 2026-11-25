import {
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { CloseIcon, WarningIcon } from './Icons';

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none';
  const sizes = {
    sm: 'min-h-[38px] px-3 py-1.5 text-sm',
    md: 'min-h-[44px] px-4 py-2 text-sm',
  };
  const variants = {
    primary:
      'btn-primary-elevated text-accent-ink hover:brightness-110 border border-accent-text/20',
    secondary: 'bg-surface-2 text-text hover:bg-surface border border-border/90',
    ghost: 'bg-transparent text-muted hover:text-text hover:bg-surface-2 border border-transparent',
    danger: 'bg-danger-bg text-danger hover:opacity-90 border border-danger/40',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`min-h-[44px] w-full rounded-sm bg-bg border border-border px-3 py-2 text-text placeholder:text-muted focus:border-accent-text focus:outline-none transition-colors ${className}`}
      {...props}
    />
  );
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`min-h-[44px] rounded-sm bg-bg border border-border px-3 py-2 text-text focus:border-accent-text focus:outline-none transition-colors ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Card({
  className = '',
  hero = false,
  children,
}: {
  className?: string;
  hero?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded border p-4 ${
        hero ? 'card-hero border-accent/60' : 'card-elevated border-border/80'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function FlagBadge({
  label,
  title,
  severity = 'warning',
}: {
  label: string;
  title?: string;
  severity?: 'error' | 'warning' | 'info';
}) {
  const tone =
    severity === 'error'
      ? 'bg-danger-bg/90 text-danger border border-danger/45'
      : severity === 'info'
        ? 'bg-accent-soft/80 text-accent-text border border-accent-text/30'
        : 'flag-badge';
  return (
    <span
      title={title ?? label}
      className={`${tone} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold italic`}
    >
      <WarningIcon className="h-3 w-3 shrink-0 not-italic" />
      <span>{label}</span>
    </span>
  );
}

/** Minimal icon-first action button that smoothly glides open to reveal its label on hover/focus */
export function IconActionButton({
  icon,
  label,
  tone = 'neutral',
  expanded = false,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode;
  label: string;
  tone?: 'neutral' | 'accent' | 'danger' | 'warning' | 'success';
  expanded?: boolean;
}) {
  const tones = {
    neutral: 'border-border bg-surface text-muted hover:border-accent-text/45 hover:text-text',
    accent:
      'border-accent/40 bg-accent-soft/60 text-accent-text hover:bg-accent hover:text-accent-ink hover:border-accent-text/40',
    danger:
      'border-danger/35 bg-danger-bg/35 text-danger hover:bg-danger-bg/80 hover:border-danger/60',
    warning:
      'border-badge-fg/35 bg-badge-bg/40 text-badge-fg hover:bg-badge-bg/75 hover:border-badge-fg/60',
    success:
      'border-success/35 bg-success/10 text-success hover:bg-success/20 hover:border-success/60',
  };
  return (
    <button
      type="button"
      data-expanded={expanded ? 'true' : 'false'}
      aria-label={label}
      className={`action-pill-btn inline-flex h-8 items-center justify-center rounded-sm border px-2 text-xs font-semibold transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${tones[tone]} ${className}`}
      {...props}
    >
      <span className="shrink-0">{icon}</span>
      <span className="action-pill-label">{label}</span>
    </button>
  );
}

/** Clean dark-UI toggle switch (replaces native browser checkboxes) */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-sm px-2 py-2 text-left transition-colors hover:bg-surface/60 cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-text">{label}</div>
        {description && <div className="text-[11px] text-muted">{description}</div>}
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked ? 'border-accent-text/50 bg-accent' : 'border-border bg-bg'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
            checked ? 'translate-x-[18px] bg-accent-ink' : 'translate-x-[2px] bg-muted'
          }`}
        />
      </span>
    </button>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-2xl',
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80 p-3 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`card-elevated flex max-h-[92dvh] w-full flex-col rounded border border-border shadow-2xl ${maxWidthClass}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/80 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-text">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function MoneyText({
  cents,
  formatted,
  deemphasizeUnits = false,
  className = '',
}: {
  cents: number;
  formatted: string;
  deemphasizeUnits?: boolean;
  className?: string;
}) {
  const colorClass = cents < 0 ? 'text-danger' : '';
  if (deemphasizeUnits) {
    const match = /^(-?\$)([\d,]+)(\.\d{2})$/.exec(formatted);
    if (match) {
      return (
        <span className={`font-num ${colorClass} ${className}`}>
          <span className="text-muted font-normal text-[0.76em] mr-0.5">{match[1]}</span>
          <span>{match[2]}</span>
          <span className="text-muted font-normal text-[0.76em]">{match[3]}</span>
        </span>
      );
    }
  }
  return <span className={`font-num ${colorClass} ${className}`}>{formatted}</span>;
}

export function EmployeeAvatar({ name, isCaseManager }: { name: string; isCaseManager: boolean }) {
  const parts = name.trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
      : name.slice(0, 2).toUpperCase();

  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % 997;
  }
  const toneIdx = Math.abs(hash) % 6;

  return (
    <span
      aria-hidden="true"
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-sm border text-[11px] font-bold tracking-tight avatar-tone-${toneIdx} ${
        isCaseManager ? 'ring-1 ring-badge-fg/45' : ''
      }`}
    >
      {initials}
    </span>
  );
}

export function Elev8Logo({
  compact = false,
  fullLockup = false,
}: {
  compact?: boolean;
  fullLockup?: boolean;
}) {
  if (fullLockup) {
    return (
      <div className="inline-flex flex-col items-center select-none">
        <div className="flex items-baseline leading-none">
          <span className="text-4xl sm:text-5xl font-bold tracking-[0.06em] text-text">ELEV</span>
          <span className="font-num brand-eight-gradient text-4xl sm:text-5xl font-bold">8</span>
        </div>
        <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.26em] text-muted">
          <span className="h-px w-5 bg-accent-text/40" />
          <span>SLS Payroll</span>
          <span className="h-px w-5 bg-accent-text/40" />
        </div>
      </div>
    );
  }
  return (
    <div className="inline-flex items-baseline gap-2 select-none">
      <span className="inline-flex items-baseline leading-none">
        <span className="text-sm font-bold tracking-[0.08em] text-text">ELEV</span>
        <span className="font-num brand-eight-gradient text-[15px] font-bold">8</span>
      </span>
      {!compact && (
        <>
          <span className="h-3 w-px bg-border" aria-hidden="true" />
          <span className="font-num text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            SLS Payroll
          </span>
        </>
      )}
    </div>
  );
}
