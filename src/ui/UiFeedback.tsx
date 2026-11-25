import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from './Components';
import { CheckCircleIcon, CloseIcon, WarningIcon } from './Icons';

export type ThemeMode = 'dark' | 'light';
export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface UiFeedbackValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (next: ThemeMode) => void;
  showToast: (message: string, tone?: ToastTone) => void;
  confirmDialog: (options: ConfirmOptions) => Promise<boolean>;
}

const THEME_STORAGE_KEY = 'elev8-theme';

function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // ignore storage restrictions
  }
  return 'dark';
}

function applyThemeToDocument(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#f6f2e9' : '#101412');
  }
}

const UiFeedbackContext = createContext<UiFeedbackValue | null>(null);

export function UiFeedbackProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const initial = readStoredTheme();
    if (typeof document !== 'undefined') {
      applyThemeToDocument(initial);
    }
    return initial;
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextToastId = useRef(1);

  const [pendingConfirm, setPendingConfirm] = useState<
    (ConfirmOptions & { resolve: (accepted: boolean) => void }) | null
  >(null);

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (!pendingConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        pendingConfirm.resolve(false);
        setPendingConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingConfirm]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = nextToastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const confirmDialog = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setPendingConfirm({ ...options, resolve });
    });
  }, []);

  const finishConfirm = (accepted: boolean) => {
    if (!pendingConfirm) return;
    pendingConfirm.resolve(accepted);
    setPendingConfirm(null);
  };

  return (
    <UiFeedbackContext.Provider value={{ theme, toggleTheme, setTheme, showToast, confirmDialog }}>
      {children}

      {/* Subtle Bottom-Right Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="no-print pointer-events-none fixed bottom-5 right-5 z-[60] flex max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => {
            const toneStyle =
              t.tone === 'error'
                ? 'border-danger/45 bg-danger-bg text-danger'
                : t.tone === 'warning'
                  ? 'border-badge-fg/45 bg-badge-bg text-badge-fg'
                  : 'border-border bg-surface text-text';
            return (
              <div
                key={t.id}
                role="status"
                className={`toast-enter pointer-events-auto flex items-center gap-2.5 rounded-md border px-3.5 py-2.5 text-xs font-medium shadow-xl ${toneStyle}`}
              >
                {t.tone === 'error' || t.tone === 'warning' ? (
                  <WarningIcon className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />
                )}
                <span className="leading-snug">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="ml-1 text-muted hover:text-text cursor-pointer"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Styled In-App Confirmation Dialog (Replaces native window.confirm) */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-bg/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={pendingConfirm.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) finishConfirm(false);
          }}
        >
          <div className="card-elevated w-full max-w-md rounded-lg border border-border p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
                  pendingConfirm.tone === 'danger'
                    ? 'border-danger/35 bg-danger-bg/60 text-danger'
                    : 'border-accent/35 bg-accent-soft/70 text-accent-text'
                }`}
              >
                <WarningIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-semibold text-text">{pendingConfirm.title}</h3>
                <p className="text-xs leading-relaxed text-muted">{pendingConfirm.message}</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => finishConfirm(false)}
              >
                {pendingConfirm.cancelLabel ?? 'Cancel'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={pendingConfirm.tone === 'danger' ? 'danger' : 'primary'}
                autoFocus
                onClick={() => finishConfirm(true)}
              >
                {pendingConfirm.confirmLabel ?? 'Continue'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </UiFeedbackContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useUiFeedback(): UiFeedbackValue {
  const ctx = useContext(UiFeedbackContext);
  if (!ctx) {
    throw new Error('useUiFeedback must be used within UiFeedbackProvider');
  }
  return ctx;
}
