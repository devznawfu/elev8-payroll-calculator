import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { PayrollProvider, usePayroll } from './app/PayrollContext';
import { Layout } from './app/Layout';
import { UiFeedbackProvider } from './ui/UiFeedback';
import { CheckCircleIcon } from './ui/Icons';
import { OnboardingScreen, UnlockScreen } from './features/auth/AuthScreens';
import { PayrollPage } from './features/period/PayrollPage';
import { EmployeesPage } from './features/employees/EmployeesPage';
import { ClientsPage } from './features/clients/ClientsPage';
import { HolidaysPage } from './features/holidays/HolidaysPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally do not log payroll data to console
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-bg px-4 text-text">
          <div className="card-elevated w-full max-w-md space-y-4 rounded-md border border-danger/45 p-6 text-center">
            <h1 className="text-lg font-bold text-danger">Something went wrong</h1>
            <p className="text-xs text-muted leading-relaxed">
              Your local payroll vault is safe in device storage. Reload the app to recover cleanly.
            </p>
            <div className="rounded-sm border border-border bg-bg/80 px-3 py-2 font-num text-[11px] text-muted break-words">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary-elevated inline-flex min-h-[40px] items-center justify-center rounded border border-accent-text/20 px-4 text-xs font-semibold text-accent-ink cursor-pointer"
            >
              Reload Elev8 Payroll
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppShell() {
  const { ready, needsOnboarding, unlocked, activeTab } = usePayroll();
  const prevUnlockedRef = useRef(unlocked);
  const wasOnboardingRef = useRef(needsOnboarding);
  const [revealBanner, setRevealBanner] = useState<'unlocked' | 'created' | null>(null);

  useEffect(() => {
    if (!unlocked) {
      wasOnboardingRef.current = needsOnboarding;
    }
    if (!prevUnlockedRef.current && unlocked) {
      setRevealBanner(wasOnboardingRef.current ? 'created' : 'unlocked');
      const id = window.setTimeout(() => setRevealBanner(null), 680);
      prevUnlockedRef.current = unlocked;
      return () => window.clearTimeout(id);
    }
    prevUnlockedRef.current = unlocked;
    return undefined;
  }, [unlocked, needsOnboarding]);

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg text-muted">
        Loading Elev8 SLS Payroll…
      </div>
    );
  }

  if (needsOnboarding) {
    return <OnboardingScreen />;
  }

  if (!unlocked) {
    return <UnlockScreen />;
  }

  return (
    <>
      <div className="workspace-enter">
        <Layout>
          <div key={activeTab} className="tab-enter">
            {activeTab === 'payroll' && <PayrollPage />}
            {activeTab === 'employees' && <EmployeesPage />}
            {activeTab === 'clients' && <ClientsPage />}
            {activeTab === 'holidays' && <HolidaysPage />}
            {activeTab === 'reports' && <ReportsPage />}
            {activeTab === 'settings' && <SettingsPage />}
          </div>
        </Layout>
      </div>

      {revealBanner && (
        <div
          aria-hidden="true"
          className="vault-veil-overlay pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-bg/92 backdrop-blur-md"
        >
          <div className="vault-veil-badge flex flex-col items-center gap-3 text-center">
            <div className="font-editorial inline-flex items-baseline leading-none text-3xl font-normal tracking-[-0.025em]">
              <span className="text-text">Elev</span>
              <span className="brand-eight-gradient ml-[1px]">8</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-surface px-3.5 py-1.5 text-xs font-medium text-text shadow-lg">
              <CheckCircleIcon className="h-3.5 w-3.5 text-success" />
              <span>{revealBanner === 'created' ? 'Vault created' : 'Vault unlocked'}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <UiFeedbackProvider>
        <PayrollProvider>
          <AppShell />
        </PayrollProvider>
      </UiFeedbackProvider>
    </AppErrorBoundary>
  );
}

export default App;
