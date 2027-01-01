# Manual calendar sync button (#291)

**Status:** in progress — tracked in #291
**Issue:** #291
**Docs:** ADR 0002 (generated server footer), ADR 0003 (pure server/client split), ADR 0006 (cache TTL, poll interval, and last-good dial preservation), #275/#289 (`sideDrawer` and `liveSlot`), #277 (`previewControls` coexistence)

## Scope

1. **Server (`src/server/calendar.ts`):** Add optional `bypassCache = false` third parameter to `getEvents(timeMinIso, timeMaxIso, bypassCache?)`. Skip reading `CacheService.getUserCache().get(key)` when `true`, fetch fresh events from Google Calendar, and overwrite the cache entry when within `CACHE_MAX_CHARS`.
2. **Client (`src/client/boot-coordinator.ts`):** Extend `refresh` to accept `{ bypassCache?: boolean; supersede?: boolean }`:
   - Pass `true` as the 3rd arg to `callServerFn("getEvents", startIso, endIso, true)` only when `bypassCache` is `true` (preserving the 2-arg call for normal polls).
   - Coalesce concurrent taps / scheduled polls while a manual sync is in flight so overlapping `google.script.run` calls never stack; allow explicit preview-date changes (`supersede: true`) to replace an in-flight request without leaving the sync button stuck disabled.
   - On success: update `ScheduleStatus`, apply events in place without interrupting an active timer or Web Audio unlock, and reset the 5-minute `POLL_INTERVAL_MS` interval.
   - On failure: preserve the last-good dial (ADR 0006) and switch the sync control to its retryable error state.
3. **Drawer UI (`src/client/side-drawer.ts`, `static/Styles.html`):** Export pure-DOM `syncCalendarControl` mounted in `drawer.liveSlot` above `#277`'s `previewControls` in live mode only (omitted when `showingFixture` is `true`). Supports `idle`, `syncing`, and `error` states, `12h`/`24h` subtitle formatting synced with `timeFormat` changes, kebab-case SVG icon via `svg()`, `>= 48px` touch target (`min-height: 3.25rem`), reduced-motion guard on icon rotation, and `focus-visible` ring matching existing drawer controls.

## Verification

- `src/server/calendar.test.ts`: cache hit, cache miss, bypass + overwrite, oversized payload skip.
- `src/client/boot-coordinator.test.ts`: 3-arg `bypassCache` call, concurrent tap & poll coalescing, supersede recovery, poll interval reset, active timer & audio preservation, error preservation, `timeFormat` subtitle sync, demo-mode suppression.
- `src/client/side-drawer.test.ts`: `idle`/`syncing`/`error` states, ARIA attributes, keyboard activation, `timeFormat` updates, live-section stacking & visibility.
- Quality gates: `npm run check-types`, `npm run build`, `npm run check-plans`, `npm test`.
- Headless Chromium visual check at `1920×1080` for demo mode (button absent) and live mode (idle, syncing, error states stacked above preview controls).
