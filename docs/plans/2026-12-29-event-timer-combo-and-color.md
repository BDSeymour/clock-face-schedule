# Event Details Split Timer Combo Button and Event-Colored Timers

**Status:** in progress — PR pending for #273, #274
**Issue:** #273, #274
**Docs:** ADR 0014, ADR 0015 (`docs/DESIGN.md`)

## Scope

1. **Event Details split combo button (#273):**
   - Replace the single button in `src/client/event-details-card.ts` with a unified split button group (`event-details-timer-split`) containing two touch-friendly (`>= 2.75rem`) native buttons:
     - Primary button (`event-details-start-timer`): starts timer immediately with live remaining countdown.
     - Dropdown toggle (`event-details-timer-options`, `aria-label="Timer options for this event"`, `aria-haspopup="dialog"`, `aria-expanded`): opens `timerSetupPopover` (`z-index: 48`, above `.event-details-backdrop` `45` and below `.timer-clear-backdrop` `50`) pre-filled with the event's exact remaining seconds (`minDurationSeconds: 1`) and saved timer options.
   - Confirming `Start` unlocks Web Audio synchronously, persists `timerStyle`, `timerDirection`, `timerShowDigital`, `timerMuted` (without overwriting standalone `timerDurationSeconds`), respects active-timer replacement confirmation, closes both dialogs, and carries the source event color.
   - Pressing `Escape` or cancelling closes only the popover and restores focus to the dropdown button.
2. **Event-colored active timers (#274):**
   - `resolveTimerAccent` derives contrast-safe tokens (`adjustForContrast(color, "#16181d", 4.5)` for primary fill/border/ring, `>= 7.0:1` light accent for subtitles/outlined pill text, and `readableTextColor(accent)` for filled button text), clearing WCAG AA across every palette dot (`⚫`, `🟤`, `⚪`, `🟡`, etc.).
   - Apply `--timer-accent`, `--timer-accent-light`, `--timer-accent-fg` in `timer-face.ts`, `teacher-bar.ts`, and `static/Styles.html`.
   - Preserve source event color across `Restart`; reset to default sky blue (`#38bdf8`) on `Clear`/`Dismiss` or standalone toolbar timer start.

## Verification

- Unit tests in `src/client/event-details-card.test.ts`, `src/client/render/timer-face.test.ts`, `src/client/teacher-bar.test.ts`, and `src/client/boot-coordinator.test.ts`.
- Full quality gate (`npm run build`, `npm run check-types`, `npm run check-plans`, `npm test`).
- Headless Chromium visual check of `build/preview.html` showing the split combo button, event-launched timer options popover, and an event-colored timer face + toolbar pill.
