# Surface abandoned preference writes in `?check=1` diagnostics and `#status`

**Status:** in progress — tracked in #167
**Issue:** #167
**Docs:** [2026-08-22-preference-write-deadline.md](2026-08-22-preference-write-deadline.md), ADR 0006, ADR 0008, ADR 0009 in `docs/DESIGN.md` (#122, #84, #83, #157)

## Context & Goal

#122 added a 10 s deadline to `preferenceStore` so a hung `savePreferences` or `resetPreferences` call cannot stall subsequent preference writes for the life of a wall display. However, when a write hits that deadline and is abandoned, the only trace left is a `console.warn` line: an unattended classroom display and the `?check=1` diagnostic page both look clean even though settings will revert on reload.

## Design

1. **Abandoned write tracking (`src/client/preferences.ts`):**
   - Extend `PreferenceStore` with `abandonedWriteCount(): number` and `lastAbandonedWriteAt(): Date | null` (returning a defensive `Date` copy).
   - Add optional `onWriteAbandoned?: (count: number) => void` to `PreferenceStoreOptions`.
   - When the 10 s write deadline fires in `writeTurn()`, increment the counter, record `new Date()`, log the existing `console.warn`, invoke `onWriteAbandoned?.(count)` inside a `try/catch` (so a throwing listener never blocks `drain()`), and drain the queue. Settled, rejected, or synchronously throwing writes and late answers after abandonment never increment the count.

2. **Transient `#status` notice (`src/client/main.ts`):**
   - Forward `onWriteAbandoned` through `displayPreferences(...)`.
   - Keep `notices` (`clockPin`), `baseStatusText` (`describeStatus` / demo banner), and `transientNotice` independent in `renderStatusLine()`, joining active parts with `" · "` so standing notices are never overwritten or suppressed.
   - Show `"Couldn't save setting — display will keep using it until reload"` on abandonment and auto-dismiss after `8_000 ms` via a clearable timer (overlapping abandonments reset the timer cleanly; dismissal restores the current `baseStatusText` and standing notices, hiding `#status` when none remain).

3. **`?check=1` diagnostics (`src/client/main.ts`):**
   - Return the live `PreferenceStore | null` from `startDisplay()` and pass it to `renderDiagnostics` → `checkPreferences`.
   - Probe `savePreferences("")` and `resetPreferences("")` through `callServerWithDeadline` (`10_000 ms`) so a hung `?check=1` bridge call fails cleanly instead of hanging diagnostics.
   - Add a `"preference writes"` diagnostic row reporting `"0 abandoned"` (`state: "ok"`) when clean, or `"<N> abandoned (last at <time>)"` (`state: "fail"`, honoring `timeFormat`) when `abandonedWriteCount() > 0`, appending any live `?check=1` probe failures/timeouts.

## Verification

- `npm run check-types`
- `npm run check-plans`
- `npm run build` (verifying `build/Code.gs` has 0 B delta vs `main`)
- `npm test` (including `src/client/preferences.test.ts` and `src/client/main-load-order.test.ts`)
