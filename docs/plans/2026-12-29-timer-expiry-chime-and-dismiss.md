# Repeating Timer Expiry Chime and Toolbar Dismiss Action

**Status:** in progress — PR pending for #271
**Issue:** #271
**Docs:** ADR 0015 (`docs/DESIGN.md`)

## Scope

1. **Repeating expiry chime (`src/client/boot-coordinator.ts`):** On natural expiry when unmuted, play the two-note sine completion chime immediately and repeat every `EXPIRY_CHIME_REPEAT_MS` (`2_800 ms`) until dismissed, restarted, replaced by a new timer, or torn down via `stop()`. Schedule zero intervals and create zero Web Audio nodes when muted.
2. **Toolbar `Dismiss` action on expiry (`src/client/teacher-bar.ts`, `src/client/boot-coordinator.ts`):** While expired, render the top-bar timer pill as `"Dismiss"` (removing `aria-pressed` and setting `aria-label="Dismiss expired timer"`), and clicking it invokes `clearActiveTimer()` instead of toggling views.

## Verification

- Unit tests in `src/client/teacher-bar.test.ts` and `src/client/boot-coordinator.test.ts`.
- Full quality gate (`npm run build`, `npm run check-types`, `npm run check-plans`, `npm test`).
