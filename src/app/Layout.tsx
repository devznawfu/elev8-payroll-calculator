import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePayroll, type NavTab } from './PayrollContext';
import { useUiFeedback } from '../ui/UiFeedback';
import { DeskRail } from '../ui/DeskRail';
import {
  ChartIcon,
  ColumnsIcon,
  ConfettiIcon,
  GridIcon,
  HomeIcon,
  LockIcon,
  MoonIcon,
  ShieldCheckIcon,
  SlidersIcon,
  SunIcon,
  UsersIcon,
  WarningIcon,
} from '../ui/Icons';

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  renderIcon: (cls: string) => ReactNode;
}[] = [
  { id: 'payroll', label: 'Payroll', renderIcon: (c) => <GridIcon className={c} /> },
  { id: 'employees', label: 'Employees', renderIcon: (c) => <UsersIcon className={c} /> },
  { id: 'clients', label: 'Clients', renderIcon: (c) => <HomeIcon className={c} /> },
  { id: 'holidays', label: 'Holidays', renderIcon: (c) => <ConfettiIcon className={c} /> },
  { id: 'reports', label: 'Reports', renderIcon: (c) => <ChartIcon className={c} /> },
  { id: 'settings', label: 'Settings', renderIcon: (c) => <SlidersIcon className={c} /> },
];

function formatTimeShort(ts: number): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ts));
}

export function Layout({ children }: { children: ReactNode }) {
  const {
    activeTab,
    setActiveTab,
    syncStatus,
    autoBackupState,
    isOnline,
    appMeta,
    lockNow,
    triggerSyncNow,
  } = usePayroll();
  const { theme, toggleTheme } = useUiFeedback();
  const [statusOpen, setStatusOpen] = useState(false);
  const [deskOpen, setDeskOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('elev8-desk-open') !== 'false';
    } catch {
      return true;
    }
  });
  const statusPopoverRef = useRef<HTMLDivElement>(null);

  const toggleDesk = () => {
    setDeskOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('elev8-desk-open', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!statusOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (statusPopoverRef.current && !statusPopoverRef.current.contains(e.target as Node)) {
        setStatusOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatusOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [statusOpen]);

  const hasAlert =
    syncStatus.kind === 'error' ||
    Boolean(autoBackupState.lastError) ||
    Boolean(autoBackupState.needsReconnectFolder);

  const statusText = (() => {
    if (syncStatus.kind === 'syncing') return 'Syncing…';
    if (syncStatus.kind === 'error') {
      return syncStatus.errorMessage ? `Sync error: ${syncStatus.errorMessage}` : 'Sync paused';
    }
    if (autoBackupState.lastError) return `Auto-backup issue: ${autoBackupState.lastError}`;
    if (autoBackupState.needsReconnectFolder) {
      return `Reconnect auto-backup folder "${autoBackupState.needsReconnectFolder}" in Settings`;
    }
    if (syncStatus.kind === 'synced' && syncStatus.lastSyncedAt) {
      return `Synced ${formatTimeShort(syncStatus.lastSyncedAt)}`;
    }
    if (syncStatus.kind === 'offline' || (!isOnline && syncStatus.kind !== 'disabled')) {
      return 'Offline — will sync';
    }
    if (!isOnline) return 'Offline · Local encrypted';
    if (appMeta.lastBackupAt)
      return `Local encrypted · Backup ${formatTimeShort(appMeta.lastBackupAt)}`;
    return 'Encrypted · Offline Ready';
  })();

  const statusShortLabel = (() => {
    if (syncStatus.kind === 'syncing') return 'Syncing…';
    if (syncStatus.kind === 'error') return 'Sync Issue';
    if (autoBackupState.lastError || autoBackupState.needsReconnectFolder) return 'Backup Alert';
    if (syncStatus.kind === 'synced' && syncStatus.lastSyncedAt) {
      return `Synced ${formatTimeShort(syncStatus.lastSyncedAt)}`;
    }
    if (!isOnline) return 'Offline';
    return 'Vault Protected';
  })();

  const statusDotClass =
    syncStatus.kind === 'error' || autoBackupState.lastError
      ? 'bg-danger'
      : syncStatus.kind === 'offline' || !isOnline || autoBackupState.needsReconnectFolder
        ? 'bg-badge-fg'
        : 'bg-success';

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-dvh bg-transparent text-text flex flex-col">
      {/* Balanced 3-Zone App Header: Brand on Left, Centered Navigation, Status & Lock on Right */}
      <header className="no-print header-glass sticky top-0 z-30 border-b border-border/80 text-header-fg">
        <div className="mx-auto flex max-w-[1620px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-8 lg:px-10 md:flex-nowrap">
          {/* Left: Clean Editorial Elev8 Wordmark (No Sticker Box) */}
          <button
            type="button"
            onClick={() => setActiveTab('payroll')}
            aria-label="Elev8 SLS Payroll home"
            className="inline-flex items-center gap-3 rounded-sm py-0.5 text-left transition-opacity hover:opacity-85 focus:outline-none cursor-pointer shrink-0"
          >
            <span className="font-editorial inline-flex items-baseline leading-none text-[22px] font-normal tracking-[-0.025em]">
              <span className="text-text">Elev</span>
              <span className="brand-eight-gradient ml-[0.5px]">8</span>
            </span>
            <span className="hidden sm:inline-block h-3.5 w-px bg-border" aria-hidden="true" />
            <span className="hidden sm:inline text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
              Payroll
            </span>
          </button>

          {/* Center: Desktop/Tablet Primary Navigation */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-1 rounded-md border border-border/75 bg-surface-2/85 p-1"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  data-active={active ? 'true' : 'false'}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 lg:px-3 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-accent-soft text-accent-text font-semibold shadow-[inset_0_1px_0_rgba(94,234,212,0.18)]'
                      : 'text-muted hover:bg-surface hover:text-text'
                  }`}
                >
                  {item.renderIcon('h-3.5 w-3.5 shrink-0')}
                  <span className={active ? 'inline' : 'hidden lg:inline'}>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Desk Toggle + Theme Toggle + Live Vault Status Pill + Lock Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleDesk}
              title={deskOpen ? 'Hide desk mini-tools' : 'Show desk mini-tools'}
              aria-label={deskOpen ? 'Hide desk mini-tools' : 'Show desk mini-tools'}
              aria-pressed={deskOpen}
              className={`hidden xl:inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                deskOpen
                  ? 'border-accent/45 bg-accent-soft/60 text-accent-text'
                  : 'border-border/80 bg-surface-2 text-muted hover:border-accent-text/50 hover:text-text'
              }`}
            >
              <ColumnsIcon className="h-3.5 w-3.5" />
              <span>Desk</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border/80 bg-surface-2 text-muted transition-colors hover:border-accent-text/50 hover:text-text cursor-pointer"
            >
              {theme === 'dark' ? (
                <SunIcon className="h-4 w-4" />
              ) : (
                <MoonIcon className="h-4 w-4" />
              )}
            </button>

            <div ref={statusPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setStatusOpen((o) => !o)}
                title={statusText}
                aria-label={statusText}
                aria-expanded={statusOpen}
                className={`inline-flex h-9 items-center gap-2 rounded-md border bg-surface-2 px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  syncStatus.kind === 'error' || autoBackupState.lastError
                    ? 'border-danger/60 text-danger hover:border-danger'
                    : autoBackupState.needsReconnectFolder
                      ? 'border-badge-fg/50 text-badge-fg hover:border-badge-fg'
                      : 'border-border/80 text-text hover:border-accent-text/50'
                }`}
              >
                <span className="relative flex items-center justify-center">
                  {syncStatus.kind === 'error' || autoBackupState.lastError ? (
                    <WarningIcon className="h-3.5 w-3.5 text-danger" />
                  ) : (
                    <ShieldCheckIcon className="h-3.5 w-3.5 text-success" />
                  )}
                </span>
                <span className="hidden xl:inline font-num text-[11px] text-muted">
                  {statusShortLabel}
                </span>
                <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
              </button>

              {statusOpen && (
                <div
                  role="dialog"
                  aria-label="Vault and sync status"
                  className="card-elevated absolute right-0 top-[calc(100%+8px)] z-40 w-72 rounded border border-border p-3 text-xs shadow-2xl space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} />
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-text">
                        {syncStatus.kind === 'error'
                          ? 'Cloud Sync Needs Attention'
                          : hasAlert
                            ? 'Backup Needs Attention'
                            : 'Vault Protected'}
                      </div>
                      <p className="text-[11px] text-muted leading-snug break-words">
                        {statusText}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-2">
                    {syncStatus.kind !== 'disabled' && (
                      <button
                        type="button"
                        onClick={() => {
                          void triggerSyncNow();
                          setStatusOpen(false);
                        }}
                        className="rounded-sm border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text hover:border-accent-text/50 cursor-pointer"
                      >
                        Sync Now
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('settings');
                        setStatusOpen(false);
                      }}
                      className="rounded-sm bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent-text hover:bg-accent hover:text-accent-ink cursor-pointer"
                    >
                      Open Settings
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={lockNow}
              title="Lock app"
              aria-label="Lock app"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border/80 bg-surface-2 px-2.5 text-xs font-medium text-muted transition-colors hover:border-accent-text/50 hover:text-text cursor-pointer"
            >
              <LockIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>

          {/* Mobile Compact Navigation Row */}
          <nav
            aria-label="Mobile navigation"
            className="no-scrollbar flex w-full items-center justify-between gap-1 overflow-x-auto rounded border border-border/60 bg-surface-2/80 p-1 md:hidden"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  data-active={active ? 'true' : 'false'}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`nav-pill-btn inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-sm px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent-soft text-accent-text'
                      : 'text-muted hover:bg-surface hover:text-text'
                  }`}
                >
                  {item.renderIcon('h-4 w-4 shrink-0')}
                  <span className="nav-pill-label">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Workspace + Collapsible Left Desk Rail (xl+) */}
      <div className="mx-auto flex w-full max-w-[1620px] flex-1 items-start gap-7 px-4 py-6 sm:px-8 sm:py-8 lg:px-10">
        {deskOpen && <DeskRail onCollapse={toggleDesk} />}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Quiet Grounding App Footer */}
      <footer className="no-print mt-auto border-t border-border/70 bg-header-bg/60">
        <div className="mx-auto flex max-w-[1620px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5 text-[11px] text-muted/80 sm:px-8 lg:px-10">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-medium text-text/85">Elev8 Supported Living Services Inc.</span>
            <span className="text-border" aria-hidden="true">
              ·
            </span>
            <span>Semi-Monthly Gross Payroll</span>
            <span className="hidden sm:inline text-border" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline font-num text-[10.5px] text-muted/70">
              © {currentYear}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-3 font-num text-[10.5px] text-muted/70">
            <span>
              <kbd className="rounded border border-border/80 bg-surface-2 px-1 py-0.5 text-[10px] text-muted">
                Ctrl K
              </kbd>{' '}
              Filter
            </span>
            <span>
              <kbd className="rounded border border-border/80 bg-surface-2 px-1 py-0.5 text-[10px] text-muted">
                E
              </kbd>{' '}
              Log hours
            </span>
            <span>Auto-locks 15m</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-num text-[10.5px] text-muted/80">
              <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
              <span>{statusShortLabel}</span>
            </span>
            <span className="text-border" aria-hidden="true">
              ·
            </span>
            <a
              href="https://www.withelev8.com/services"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted hover:text-accent-text transition-colors"
            >
              withelev8.com ↗
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
