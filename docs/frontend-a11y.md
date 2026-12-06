# Accessibility (a11y) Notes

The front end targets **Lighthouse Accessibility >= 95** and WCAG 2.1 AA compliance:

- **ARIA Live Regions**: `MissionTimer.vue` announces remaining time via `aria-live="polite"` every minute and switches to `aria-live="assertive"` for the final 5 minutes.
- **Non-Color Status Indicators**: Evidence integrity badges (`Verified`, `Partial`, `Failed`) always pair a distinct icon and text label rather than relying on color alone.
- **Keyboard-Accessible Pinboard**: In `EvidenceBoard.vue`, pinned evidence cards are focusable (`tabindex="0"`) and movable via `Arrow` keys (10 px steps, or 30 px with `Shift+Arrow`).
- **Reduced Motion**: `tokens.css` and animated components (`BootSequenceBanner.vue`, stage transitions, sound feedback) disable animations and audio under `@media (prefers-reduced-motion: reduce)`.
- **Semantic Landmarks**: Views use `<main>`, `<header>`, `<nav>`, `<section>`, and `<aside>` with explicit `aria-label` attributes.
