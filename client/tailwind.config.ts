import type { Config } from 'tailwindcss';

const channel = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: channel('background'),
        card: channel('card'),
        sidebar: channel('sidebar'),
        muted: channel('muted'),
        foreground: channel('foreground'),
        subtle: channel('subtle'),
        'muted-foreground': channel('muted-foreground'),
        primary: {
          DEFAULT: channel('primary'),
          foreground: channel('primary-foreground'),
        },
        accent: {
          DEFAULT: channel('accent'),
          foreground: channel('accent-foreground'),
        },
        hero: {
          DEFAULT: channel('hero'),
          foreground: channel('hero-foreground'),
        },
        link: channel('link'),
        brand: {
          DEFAULT: channel('brand'),
          money: channel('brand-money'),
          work: channel('brand-work'),
        },
        chart: {
          money: channel('chart-money'),
          work: channel('chart-work'),
        },
        sage: {
          soft: channel('sage-soft'),
          line: channel('sage-line'),
        },
        success: channel('success'),
        warning: channel('warning'),
        danger: {
          DEFAULT: channel('danger'),
          foreground: channel('danger-foreground'),
        },
        ai: channel('ai'),
        audit: channel('audit'),
        border: 'rgb(var(--foreground) / 0.15)',
        input: 'rgb(var(--foreground) / 0.3)',
        ring: channel('accent'),
      },
      fontFamily: {
        display: ['"Anek Latin Variable"', '"IBM Plex Sans"', 'ui-sans-serif', 'sans-serif'],
        sans: ['"IBM Plex Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        sm: '6px',
        md: '8px',
        lg: '12px',
        xl: '16px',
      },
      boxShadow: {
        subtle: '0 1px 2px rgb(0 0 0 / 0.05)',
        floating: '0 8px 24px rgb(0 0 0 / 0.08)',
      },
      transitionDuration: {
        DEFAULT: '150ms',
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'fade-out': { from: { opacity: '1' }, to: { opacity: '0' } },
        'dialog-in': {
          from: { opacity: '0', transform: 'translate(-50%, -50%) scale(0.96)' },
          to: { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' },
        },
        'dialog-out': {
          from: { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' },
          to: { opacity: '0', transform: 'translate(-50%, -50%) scale(0.96)' },
        },
        'popover-in': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'popover-out': {
          from: { opacity: '1', transform: 'scale(1)' },
          to: { opacity: '0', transform: 'scale(0.96)' },
        },
        'rise-in': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'rise-out': {
          from: { opacity: '1', transform: 'translateY(0) scale(1)' },
          to: { opacity: '0', transform: 'translateY(4px) scale(0.98)' },
        },
        'slide-in-left': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
        'slide-out-left': {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-100%)' },
        },
        skeleton: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.5' } },
      },
      animation: {
        'fade-in': 'fade-in 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        'fade-out': 'fade-out 120ms cubic-bezier(0.22, 1, 0.36, 1)',
        'dialog-in': 'dialog-in 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        'dialog-out': 'dialog-out 120ms cubic-bezier(0.22, 1, 0.36, 1)',
        'popover-in': 'popover-in 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        'popover-out': 'popover-out 100ms cubic-bezier(0.22, 1, 0.36, 1)',
        'rise-in': 'rise-in 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        'rise-out': 'rise-out 120ms cubic-bezier(0.22, 1, 0.36, 1)',
        'slide-in-left': 'slide-in-left 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        'slide-out-left': 'slide-out-left 200ms cubic-bezier(0.32, 0.72, 0, 1)',
        skeleton: 'skeleton 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
