import type { Config } from 'tailwindcss';

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: token('bg'),
        surface: token('surface'),
        subtle: token('subtle'),
        hover: token('hover'),
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        fg: token('fg'),
        muted: token('muted'),
        faint: token('faint'),
        canvas: token('canvas'),
        dot: token('dot'),
        brand: {
          DEFAULT: token('brand'),
          fg: token('brand-fg'),
          soft: token('brand-soft'),
          ink: token('brand-ink'),
          line: token('brand-line'),
        },
        danger: {
          DEFAULT: token('danger'),
          solid: token('danger-solid'),
          soft: token('danger-soft'),
        },
        success: { DEFAULT: token('success'), soft: token('success-soft') },
        warn: { DEFAULT: token('warn'), soft: token('warn-soft') },
      },
      fontFamily: {
        sans: [
          'Plus Jakarta Sans Variable',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        display: ['Bricolage Grotesque Variable', 'Plus Jakarta Sans Variable', 'sans-serif'],
        hand: ['Kalam', 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', 'cursive'],
        mono: ['JetBrains Mono Variable', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.15rem' }],
        sm: ['0.9063rem', { lineHeight: '1.4rem' }],
        base: ['1rem', { lineHeight: '1.6rem' }],
        lg: ['1.1875rem', { lineHeight: '1.7rem' }],
        xl: ['1.375rem', { lineHeight: '1.85rem', letterSpacing: '-0.01em' }],
        '2xl': ['1.625rem', { lineHeight: '2.1rem', letterSpacing: '-0.02em' }],
        '3xl': ['2rem', { lineHeight: '2.4rem', letterSpacing: '-0.025em' }],
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.125rem',
        '3xl': '1.5rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / 0.05)',
        lift: '0 1px 2px rgb(var(--shadow) / 0.06), 0 6px 16px -6px rgb(var(--shadow) / 0.12)',
        float:
          '0 0 0 1px rgb(var(--line)), 0 1px 2px rgb(var(--shadow) / 0.06), 0 10px 28px -8px rgb(var(--shadow) / 0.16)',
        pop: '0 0 0 1px rgb(var(--line)), 0 4px 10px -4px rgb(var(--shadow) / 0.1), 0 18px 40px -12px rgb(var(--shadow) / 0.22)',
        ring: '0 0 0 3px rgb(var(--brand) / 0.22)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-in-right': {
          from: { transform: 'translateX(100%)' },
          to: { transform: 'translateX(0)' },
        },
        'slide-in-left': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'translate(-50%, -48%) scale(0.97)' },
          to: { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' },
        },
        'pop-in': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'panel-left': {
          from: { opacity: '0', transform: 'translateX(-10px)' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        'panel-right': {
          from: { opacity: '0', transform: 'translateX(10px)' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'slide-up': 'slide-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-right': 'slide-in-right 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-left': 'slide-in-left 240ms cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scale-in 180ms cubic-bezier(0.16, 1, 0.3, 1)',
        'pop-in': 'pop-in 140ms cubic-bezier(0.16, 1, 0.3, 1)',
        'panel-left': 'panel-left 200ms cubic-bezier(0.16, 1, 0.3, 1)',
        'panel-right': 'panel-right 200ms cubic-bezier(0.16, 1, 0.3, 1)',
        shimmer: 'shimmer 1.6s linear infinite',
        float: 'float 7s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
