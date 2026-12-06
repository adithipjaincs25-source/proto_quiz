# How to Swap the Theme

All visual design tokens (colors, typography, spacing, radii, shadows, and transition timings) live in **one** CSS custom-properties file and its TypeScript helper:

- `apps/web/src/styles/tokens.css`
- `apps/web/src/styles/theme.ts`

Components never hardcode hex colors, pixel radii, or font stacks — they reference `var(--...)` tokens exclusively.

### Replacing the Placeholder Theme

1. Edit `:root` in `apps/web/src/styles/tokens.css` to set your brand surface, text, border, and accent variables.
2. Update the `@media (prefers-color-scheme: light)` block under `:root[data-theme='auto']` if supporting automatic light mode.
3. Run `npm --workspace=@nexacorp/web run build` and `npm --workspace=@nexacorp/web run check:budget` to verify contrast and CSS bundle size.
