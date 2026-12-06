export type ThemeMode = 'dark' | 'auto';

export const themeTokens = {
  colors: {
    canvas: 'var(--bg-canvas)',
    surface: 'var(--bg-surface)',
    elevated: 'var(--bg-elevated)',
    textPrimary: 'var(--text-primary)',
    textSecondary: 'var(--text-secondary)',
    accent: 'var(--accent-primary)',
    verified: 'var(--status-verified)',
    partial: 'var(--status-partial)',
    failed: 'var(--status-failed)',
  },
  fonts: {
    sans: 'var(--font-sans)',
    mono: 'var(--font-mono)',
  },
} as const;

export function applyTheme(mode: ThemeMode = 'dark'): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', mode);
  }
}
