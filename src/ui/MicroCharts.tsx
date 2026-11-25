/**
 * Lightweight bespoke SVG micro-visualizations for the 2C KPI Telemetry Strip.
 * Uses only CSS variables so print/theme transitions stay consistent.
 */

export function GrossBarsChart({
  regRatio,
  otRatio,
  holRatio,
}: {
  regRatio: number;
  otRatio: number;
  holRatio: number;
}) {
  const h1 = Math.max(6, Math.round(24 * Math.min(1, Math.max(0.25, otRatio * 4 + 0.35))));
  const h2 = Math.max(8, Math.round(24 * Math.min(1, Math.max(0.45, holRatio * 3 + 0.55))));
  const h3 = Math.max(12, Math.round(26 * Math.min(1, Math.max(0.7, regRatio))));

  return (
    <svg
      width="44"
      height="30"
      viewBox="0 0 44 30"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="10" width="9" height="18" rx="2" fill="var(--bg)" stroke="var(--border)" />
      <rect
        x="2"
        y={28 - h1}
        width="9"
        height={h1}
        rx="2"
        fill="var(--accent-bright)"
        fillOpacity="0.38"
      />
      <rect x="17" y="6" width="9" height="22" rx="2" fill="var(--bg)" stroke="var(--border)" />
      <rect
        x="17"
        y={28 - h2}
        width="9"
        height={h2}
        rx="2"
        fill="var(--accent-bright)"
        fillOpacity="0.7"
      />
      <rect x="32" y="2" width="9" height="26" rx="2" fill="var(--bg)" stroke="var(--border)" />
      <rect x="32" y={28 - h3} width="9" height={h3} rx="2" fill="var(--accent-bright)" />
    </svg>
  );
}

export function HoursDotMatrix({ fillFraction }: { fillFraction: number }) {
  const cols = 7;
  const rows = 4;
  const total = cols * rows;
  const activeCount = Math.round(Math.max(0, Math.min(1, fillFraction)) * total);

  const dots: { x: number; y: number; active: boolean; bright: boolean }[] = [];
  let idx = 0;
  for (let c = 0; c < cols; c += 1) {
    for (let r = rows - 1; r >= 0; r -= 1) {
      dots.push({
        x: 4 + c * 6.8,
        y: 4 + r * 6.8,
        active: idx < activeCount,
        bright: idx >= activeCount - 4 && idx < activeCount,
      });
      idx += 1;
    }
  }

  return (
    <svg
      width="48"
      height="28"
      viewBox="0 0 48 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {dots.map((d, i) => (
        <circle
          key={i}
          cx={d.x}
          cy={d.y}
          r={1.8}
          fill={d.bright ? 'var(--accent-text)' : d.active ? 'var(--accent)' : 'var(--border)'}
        />
      ))}
    </svg>
  );
}

export function PremiumSparkline({ hasValue }: { hasValue: boolean }) {
  return (
    <svg
      width="52"
      height="28"
      viewBox="0 0 52 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="elev8SparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent-bright)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent-bright)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {hasValue ? (
        <>
          <path
            d="M2 22 C10 19, 17 11, 26 14 C35 17, 42 7, 50 5 L50 27 L2 27 Z"
            fill="url(#elev8SparkGrad)"
          />
          <path
            d="M2 22 C10 19, 17 11, 26 14 C35 17, 42 7, 50 5"
            stroke="var(--accent-bright)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="50" cy="5" r="2.5" fill="var(--accent-text)" />
        </>
      ) : (
        <path
          d="M2 20 L50 20"
          stroke="var(--border)"
          strokeWidth="2"
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function ReadinessArcGauge({ ratio, hasFlags }: { ratio: number; hasFlags: boolean }) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const arcLen = 56.5;
  const dashOffset = arcLen * (1 - clamped);
  const strokeColor = hasFlags ? 'var(--badge-fg)' : 'var(--accent-bright)';

  return (
    <svg
      width="46"
      height="28"
      viewBox="0 0 46 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M5 24 A18 18 0 0 1 41 24"
        stroke="var(--border)"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <path
        d="M5 24 A18 18 0 0 1 41 24"
        stroke={strokeColor}
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeDasharray={arcLen}
        strokeDashoffset={dashOffset}
      />
      <circle cx="23" cy="21" r="5" fill={hasFlags ? 'var(--badge-bg)' : 'var(--accent-soft)'} />
      {hasFlags ? (
        <path
          d="M23 18.5 V21.5 M23 23.2 V23.4"
          stroke="var(--badge-fg)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M20.8 21.2 L22.5 23 L25.6 19.6"
          stroke="var(--accent-text)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
