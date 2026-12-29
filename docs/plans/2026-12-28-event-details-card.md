# Event Details Card & Active-Event Timer Shortcut

**Status:** in progress — tracked in #231
**Issue:** #231
**Docs:** ADR 0004, ADR 0008, ADR 0009 in `docs/DESIGN.md`

## Scope

1. **Event Details Card modal (`src/client/event-details-card.ts` + `static/Styles.html`):**
   - Pure HTML DOM modal (`role="dialog"`, `aria-modal="true"`, zero `innerHTML`) showing the full untruncated event title, vivid `#27` colour accent bar, emoji, formatted start–end time range (respecting global `12h`/`24h` preference with semibold superscript `A`/`P`), and total/live-remaining duration + status badge (`In progress`, `Upcoming`, `Ended`, `All day`).
   - Conditionally renders a 1-tap **`Start Timer Until Event Ends`** shortcut with live countdown when `startDate <= now < endDate`, updating live on each tick via `update(at)` and hiding automatically if the event ends.
   - Dismissible via close button (`×`), backdrop tap, or `Escape` key (yielding cleanly to any nested replace-timer confirmation modal).

2. **Opt-in interactive hit targets (`event-arc.ts`, `floating-label.ts`, `analog-clock.ts`, `agenda-panel.ts`):**
   - Stamp `data-event-id` on event arcs, floating label cards, timed agenda cards, and all-day pill groups; add opt-in `interactive?: boolean` (`role="button"`, `tabindex="0"`, `class="event-interactive"`) enabled by `bootDisplay` while keeping standalone unit renders read-only by default.

3. **Coordinator wiring & `#47` replace guard (`src/client/boot-coordinator.ts`, `src/client/timer-popover.ts`):**
   - Delegated click and `Enter`/`Space` listeners on `#dial` and `#panel` (cleaned up on `stop()`), focus restoration on close, live tick updates, and starting the singular `#42` timer pre-populated with remaining event seconds without overwriting the user's saved `timerDurationSeconds` preset.
   - Reuses `timerClearConfirmDialog` with replace copy (`Replace Active Timer?`) whenever a timer is already running or paused.

## Verification

- `npm run check-types`, `npm run check-plans`, `npm run build` (`0` B delta on `build/Code.gs`), `npm test`.
- Headless Chromium visual verification on `build/preview.html` (`?now=03:00&freeze=1`, `1920×1080`): clicking an active draining event (`🟡 Tidy Up and Line Up`), an upcoming ellipsized floating card (`👩‍🏫 Parent Teacher Conference Planning Committee`), and clicking `Start Timer Until Event Ends` to transition into Timer View.
