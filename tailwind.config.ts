import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bg-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-rgb) / <alpha-value>)',
        'surface-2': 'rgb(var(--surface-2-rgb) / <alpha-value>)',
        text: 'rgb(var(--text-rgb) / <alpha-value>)',
        muted: 'rgb(var(--muted-rgb) / <alpha-value>)',
        border: 'rgb(var(--border-rgb) / <alpha-value>)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        'accent-ink': 'var(--accent-ink)',
        'accent-text': 'rgb(var(--accent-text-rgb) / <alpha-value>)',
        'accent-soft': 'rgb(var(--accent-soft-rgb) / <alpha-value>)',
        'header-bg': 'var(--header-bg)',
        'header-fg': 'var(--header-fg)',
        zebra: 'var(--zebra)',
        'flag-bg': 'var(--flag-bg)',
        'flag-ink': 'var(--flag-ink)',
        'badge-bg': 'var(--badge-bg)',
        'badge-fg': 'var(--badge-fg)',
        danger: 'rgb(var(--danger-rgb) / <alpha-value>)',
        'danger-bg': 'var(--danger-bg)',
        success: 'var(--success)',
      },
      fontFamily: {
        sans: ['var(--font)'],
      },
      borderRadius: {
        DEFAULT: 'var(--radius)',
        sm: 'var(--radius-sm)',
      },
    },
  },
  plugins: [],
} satisfies Config;
