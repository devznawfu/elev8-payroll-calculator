import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { formatPeriodLabel, getCurrentPeriodId, parsePeriodId } from '../../domain/periods';
import { usePayroll } from '../../app/PayrollContext';
import { resetLocalVaultCompletely } from '../../data/repo/payrollRepo';
import { Button, Modal, ToggleSwitch } from '../../ui/Components';
import { CheckCircleIcon, EyeIcon, EyeOffIcon, LockIcon, WarningIcon } from '../../ui/Icons';

function detectPlatform(): 'ios-safari' | 'ios-other' | 'edge-desktop' | 'other' {
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  if (isIos) {
    const isCriOSOrFxiOS = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !isCriOSOrFxiOS;
    return isSafari ? 'ios-safari' : 'ios-other';
  }
  if (/Edg\//i.test(ua)) return 'edge-desktop';
  return 'other';
}

function getGreeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Subtle geometric architectural contour graphic sitting behind the vault container.
 * Uses Elev8's olive-gold and deep-teal palette at restrained editorial opacity.
 */
function VaultStageGraphic() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 800 900"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      className="pointer-events-none absolute inset-0 h-full w-full select-none"
    >
      <defs>
        <linearGradient
          id="vault-arc-warm"
          x1="0"
          y1="0"
          x2="800"
          y2="900"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#e6c373" stopOpacity="0.32" />
          <stop offset="48%" stopColor="#5eead4" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient
          id="vault-arc-leaf"
          x1="800"
          y1="0"
          x2="100"
          y2="900"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#84a955" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#d9b25f" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#0f766e" stopOpacity="0.04" />
        </linearGradient>
        <radialGradient id="vault-veil" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#f6f2e9" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#0b1320" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft ambient sheen centered behind the card */}
      <circle cx="400" cy="450" r="340" fill="url(#vault-veil)" />

      {/* Sweeping architectural rising arcs (echoing Elev8's arched roofline & infinity curve) */}
      <path
        d="M -120 760 C 120 560, 260 220, 620 120 C 740 86, 860 110, 940 165"
        stroke="url(#vault-arc-warm)"
        strokeWidth="1.25"
      />
      <path
        d="M -100 815 C 155 610, 310 265, 670 165 C 775 135, 880 155, 955 215"
        stroke="url(#vault-arc-warm)"
        strokeWidth="1"
        opacity="0.72"
      />
      <path
        d="M -80 870 C 195 660, 360 315, 725 215 C 815 190, 900 205, 970 265"
        stroke="url(#vault-arc-warm)"
        strokeWidth="0.9"
        opacity="0.48"
      />

      {/* Counter-sweeping botanical contour */}
      <path
        d="M 880 820 C 610 740, 480 480, 250 280 C 125 170, 15 115, -100 105"
        stroke="url(#vault-arc-leaf)"
        strokeWidth="1.2"
      />
      <path
        d="M 910 760 C 655 680, 520 430, 300 230 C 175 115, 55 60, -80 50"
        stroke="url(#vault-arc-leaf)"
        strokeWidth="0.9"
        opacity="0.65"
      />

      {/* Fine concentric architectural compass circles */}
      <circle
        cx="660"
        cy="170"
        r="210"
        stroke="url(#vault-arc-leaf)"
        strokeWidth="0.85"
        opacity="0.55"
      />
      <circle
        cx="660"
        cy="170"
        r="295"
        stroke="url(#vault-arc-warm)"
        strokeWidth="0.7"
        opacity="0.32"
      />
      <circle
        cx="140"
        cy="750"
        r="240"
        stroke="url(#vault-arc-warm)"
        strokeWidth="0.8"
        opacity="0.38"
      />
    </svg>
  );
}

/**
 * Calm, two-tone editorial split shell:
 * - Left: Warm sunlit linen folio showcasing Elev8's real letterpress logo and mission
 * - Right: Sculpted vault container framed over a warm olive-gold & deep-teal graphic canvas
 */
function EditorialAuthShell({ children }: { children: ReactNode }) {
  const { periodLabel, half, year } = useMemo(() => {
    const now = new Date();
    const periodId = getCurrentPeriodId(now);
    const parsed = parsePeriodId(periodId);
    return {
      periodLabel: formatPeriodLabel(periodId, 'full'),
      half: parsed.half,
      year: parsed.year,
    };
  }, []);

  return (
    <div className="grid min-h-dvh w-full grid-cols-1 lg:grid-cols-12">
      {/* Left Warm Linen Brand Folio */}
      <section className="elev8-folio-paper flex flex-col justify-between border-b border-[#e4dccb] px-7 py-8 sm:px-12 sm:py-10 lg:col-span-6 lg:border-b-0 lg:border-r lg:border-[#e4dccb] lg:px-14 lg:py-12">
        {/* Top Quiet Folio Header */}
        <div className="flex items-center justify-between gap-4 text-[11px] tracking-[0.14em] uppercase text-[#5e685c]">
          <span className="font-medium">Elev8 Payroll Ledger</span>
          <span className="font-num text-[#6f786c]">
            {periodLabel} · {half}
          </span>
        </div>

        {/* Centerpiece: Real Full Elev8 Logo + Quiet Editorial Pull-Line */}
        <div className="my-10 flex flex-col items-start lg:my-0 lg:max-w-[440px]">
          <img
            src="/elev8-logo-full.png"
            alt="Elev8 Supported Living Services Inc."
            className="logo-letterpress h-auto w-[210px] sm:w-[250px] select-none"
          />

          <div className="mt-8 h-px w-10 bg-[#b8923a]" aria-hidden="true" />

          <h1 className="font-editorial mt-6 text-[28px] sm:text-[34px] font-normal leading-[1.2] tracking-[-0.015em] text-[#1c2420]">
            Care that helps every person rise.
          </h1>

          <p className="mt-4 max-w-[390px] text-[14px] leading-[1.65] text-[#4e5950]">
            Private semi-monthly payroll for our Direct Support Professionals and Case Managers —
            built around one-to-one in-home care, dignity, and independence.
          </p>
        </div>

        {/* Bottom Quiet Company Sign-off */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e4dccb] pt-5 text-[11.5px] text-[#636d61]">
          <span>Supported Living · Residential · Community Care</span>
          <a
            href="https://www.withelev8.com/services"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#445c29] underline-offset-4 hover:underline"
          >
            withelev8.com ↗
          </a>
        </div>
      </section>

      {/* Right Graphic Canvas + Sculpted Vault Container */}
      <section className="vault-stage-bg flex flex-col justify-between px-5 py-10 text-text sm:px-10 lg:col-span-6 lg:px-14 lg:py-12">
        <VaultStageGraphic />

        <div className="relative z-10 hidden lg:flex items-center justify-end text-[11px] font-num text-muted/75">
          <span>Private Owner Workspace · {year}</span>
        </div>

        <div className="relative z-10 mx-auto my-auto flex w-full max-w-[424px] flex-1 flex-col justify-center py-4">
          <div className="vault-card-surface rounded-xl p-6 sm:p-8">{children}</div>
        </div>

        <div className="relative z-10 mt-6 text-center lg:mt-0 lg:text-left font-num text-[10.5px] tracking-wide text-muted/70">
          AES-256-GCM encrypted locally · Offline ready · Auto-locks after 15m
        </div>
      </section>
    </div>
  );
}

export function OnboardingScreen() {
  const { completeOnboarding, installPromptAvailable, triggerInstallPrompt } = usePayroll();
  const [step, setStep] = useState<1 | 2>(1);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loadSample, setLoadSample] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState(false);

  const platform = detectPlatform();

  const handleStep1Submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.trim().length < 6) {
      setError('Password must be at least 6 non-space characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setStep(2);
  };

  const handleFinish = async () => {
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding(password, loadSample);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize vault');
      setBusy(false);
    }
  };

  return (
    <EditorialAuthShell>
      <div key={step} className="step-enter space-y-6">
        <div className="space-y-2">
          <div className="font-num text-[11px] uppercase tracking-[0.16em] text-muted">
            Step {step} of 2 · {step === 1 ? 'Vault Password' : 'Install App'}
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-text">
            {step === 1 ? 'Set up your vault' : 'Install for offline access'}
          </h2>
          <p className="text-[13px] leading-relaxed text-muted">
            {step === 1
              ? 'Choose a password to lock and encrypt payroll records on this device.'
              : 'Add Elev8 Payroll to your desktop or Home Screen so it launches like a native app.'}
          </p>
        </div>

        {step === 1 ? (
          <form onSubmit={handleStep1Submit} className="space-y-4">
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted" htmlFor="onb-pw">
                  Password
                </label>
                <div className="relative flex items-center">
                  <input
                    id="onb-pw"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    required
                    className="h-11 w-full rounded-sm border border-border bg-surface-2/70 px-3.5 pr-10 text-sm text-text placeholder:text-muted/45 focus:border-accent-text focus:bg-bg focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:text-text cursor-pointer"
                  >
                    {showPw ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  className="mb-1.5 block text-xs font-medium text-muted"
                  htmlFor="onb-confirm"
                >
                  Confirm password
                </label>
                <input
                  id="onb-confirm"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter password"
                  required
                  className="h-11 w-full rounded-sm border border-border bg-surface-2/70 px-3.5 text-sm text-text placeholder:text-muted/45 focus:border-accent-text focus:bg-bg focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="rounded-sm border border-border/80 bg-surface-2/40 px-2 py-1">
              <ToggleSwitch
                checked={loadSample}
                onChange={setLoadSample}
                label="Load September 2026 sample"
                description="Pre-fills anonymized $30,079.93 demo sheet"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-sm border border-danger/35 bg-danger-bg/70 px-3 py-2 text-xs text-danger">
                <WarningIcon className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" variant="primary" className="w-full min-h-[44px] font-medium">
              Continue to Install Guide
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            {platform === 'ios-other' && (
              <div className="rounded-sm border border-badge-fg/35 bg-badge-bg/25 p-3.5 text-xs text-badge-fg space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <WarningIcon className="h-4 w-4 shrink-0" />
                  <span>Open in Safari to install on iPhone</span>
                </div>
                <p className="text-muted leading-relaxed">
                  iOS only allows installing web apps from Safari. Open this link in Safari, then
                  tap Share → Add to Home Screen.
                </p>
              </div>
            )}

            {platform === 'ios-safari' && (
              <div className="rounded-sm border border-border bg-surface-2/50 p-4 text-xs space-y-2">
                <div className="font-semibold text-text">iPhone Safari Install</div>
                <ol className="list-decimal pl-4 space-y-1.5 text-muted">
                  <li>
                    Tap <strong className="text-text">Share</strong> at the bottom of Safari.
                  </li>
                  <li>
                    Tap <strong className="text-text">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-text">Add</strong> to finish.
                  </li>
                </ol>
              </div>
            )}

            {(platform === 'edge-desktop' || platform === 'other') && (
              <div className="rounded-sm border border-border bg-surface-2/50 p-4 text-xs space-y-2.5">
                <div className="font-semibold text-text">Desktop App Install</div>
                <p className="text-muted leading-relaxed">
                  Click the <strong className="text-text">Install</strong> icon in your browser
                  address bar (or <strong className="text-text">⋯ → Apps → Install</strong>) so it
                  opens in its own window, even offline.
                </p>
                {installPromptAvailable && !installed && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={async () => {
                      // Finish creating vault before install so the standalone PWA opens onboarded (#52)
                      const ok = await triggerInstallPrompt();
                      if (ok) {
                        setInstalled(true);
                        await handleFinish();
                      }
                    }}
                  >
                    Install App Now
                  </Button>
                )}
                {installed && (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-success">
                    <CheckCircleIcon className="h-4 w-4" />
                    <span>Installed cleanly</span>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 rounded-sm border border-danger/35 bg-danger-bg/70 px-3 py-2 text-xs text-danger">
                <WarningIcon className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep(1)}
                disabled={busy}
                className="flex-1 min-h-[44px]"
              >
                Back
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={handleFinish}
                disabled={busy}
                className="flex-1 min-h-[44px] font-medium"
              >
                {busy ? 'Creating vault…' : 'Open Payroll'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </EditorialAuthShell>
  );
}

export function UnlockScreen() {
  const { unlockWithPassword, syncMeta } = usePayroll();
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const greeting = useMemo(() => getGreeting(new Date()), []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await unlockWithPassword(password);
    } catch (err) {
      const base = err instanceof Error ? err.message : 'Incorrect password';
      setError(
        syncMeta.enabled
          ? `${base} — if you changed your password on another device, try the new one.`
          : base,
      );
      setBusy(false);
    }
  };

  return (
    <>
      <EditorialAuthShell>
        <div className="space-y-6">
          <div className="space-y-2">
            <div className="font-num text-[11px] uppercase tracking-[0.16em] text-muted">
              Vault Locked{syncMeta.enabled ? ' · Cloud Sync On' : ''}
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-text">{greeting}</h2>
            <p className="text-[13px] text-muted">Enter your password to open payroll.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted" htmlFor="unlock-pw">
                Password
              </label>
              <div className="relative flex items-center">
                <input
                  id="unlock-pw"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter vault password"
                  required
                  className="h-11 w-full rounded-sm border border-border bg-surface-2/70 px-3.5 pr-10 text-sm text-text placeholder:text-muted/45 focus:border-accent-text focus:bg-bg focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:text-text cursor-pointer"
                >
                  {showPw ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-sm border border-danger/35 bg-danger-bg/70 px-3 py-2 text-xs text-danger">
                <WarningIcon className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={busy}
              className="w-full min-h-[44px] font-medium"
            >
              <LockIcon className="h-4 w-4" />
              <span>{busy ? 'Unlocking…' : 'Unlock'}</span>
            </Button>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setResetConfirmText('');
                  setHelpOpen(true);
                }}
                className="text-xs text-muted hover:text-accent-text transition-colors cursor-pointer"
              >
                Forgot vault password?
              </button>
            </div>
          </form>
        </div>
      </EditorialAuthShell>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Vault Password Help"
        subtitle="Elev8 SLS Payroll encrypts your data locally using AES-256-GCM."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs text-muted leading-relaxed">
          <div className="rounded-sm border border-border bg-bg/70 p-3 space-y-1.5">
            <div className="font-semibold text-text">Zero-Knowledge Privacy</div>
            <p>
              Because your password never leaves this device, nobody (including Google or Firebase)
              can email a password reset link. Check your saved browser passwords (Edge Password
              Manager / iCloud Keychain) or try a password updated on another device.
            </p>
          </div>

          <div className="rounded-sm border border-danger/35 bg-danger-bg/25 p-3 space-y-2.5">
            <div className="font-semibold text-danger">Reset Local Vault (Start Fresh)</div>
            <p>
              If you have an <span className="font-num text-text">.elev8backup</span> file or want
              to start over with a new vault password, type{' '}
              <strong className="font-num text-text">RESET</strong> below to wipe local storage on
              this device.
            </p>
            <input
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder='Type "RESET" to confirm'
              className="h-9 w-full rounded-sm border border-danger/40 bg-bg px-2.5 font-num text-xs text-text focus:border-danger focus:outline-none"
            />
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
              onClick={() => void resetLocalVaultCompletely()}
              className="w-full"
            >
              Erase Local Vault &amp; Restart
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
