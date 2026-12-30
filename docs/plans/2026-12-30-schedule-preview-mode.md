# Frozen Date-Time Schedule Preview Mode (#277)

**Status:** in progress — implementing #277
**Issue:** #277
**Docs:** docs/DESIGN.md (ADR 0008)

## Scope

Wave 3B building on `#275`'s side navigation drawer (`SideDrawerHandle.liveSlot` and `teacherBar`):

1. **Bright Fuchsia F4 Clock Styling (`src/client/render/clock-face.ts`, `src/client/render/analog-clock.ts`, `static/Styles.html`):**
   - Full cohesive tint activated only for UI-initiated preview (plus optional `?previewUi=1` diagnostic flag combined with `?now=`). URL `?now=` pins stay in the existing unstyled dark theme.
   - `--preview-fg: #f0abfc` (10.09:1 on `--card`), `--preview-muted: #c76cd8` (5.55:1 on `--card`), `--preview-border: #d946ef` (5.14:1 on `--card` / 5.59:1 on `--page`), second hand untouched (`--destructive`, `#ef4444`, 4.72:1 on `--card`).
   - Clickable SVG `⏩` exit button mounted last on `clockFace` at `(cx, cy - faceRadius * 0.28)` with blurred `var(--card)` halo, proportional touch target (`0.20 × 0.16` of `faceRadius`), keyboard `Enter`/`Space` activation, and `data-testid="clock-preview-exit"`.
   - `AnalogClockHandle.setPreviewMode(active, onExitPreview?)` rebuilds the face in place preserving scale, second hand, time, and events.
2. **Top-Bar Preview Pill — Option D1 (`src/client/teacher-bar.ts`, `static/Styles.html`):**
   - 0 px dial height cost — never writes to `#status`.
   - `setPreviewLabel(label)` displays a compact F4 pill (`data-testid="preview-bar-pill"`) beside the left hamburger button while keeping right-side controls right-aligned. Respects `timeFormat` (`12h`/`24h`) and exits preview on tap.
3. **Drawer Live Interaction Picker (`src/client/preview-controls.ts`):**
   - Pure DOM builder mounted in `drawerHandle.liveSlot` with `<input type="datetime-local">` (past + future dates, session-only — never persisted to `PropertiesService`), `"Preview time"` primary button, and `"Return to live"` button.
4. **Runtime Plumbing & Safety (`src/client/boot-coordinator.ts`):**
   - Separate `realNow()` (active timer ticks/rAF/persistence and `schedule-status` freshness) from `displayNow()` (frozen preview instant when active).
   - Monotonic `fetchGeneration` guard discards stale out-of-order `getEvents` responses.
   - Demo mode re-seats `fixtureRefresher` for the previewed instant and restores on exit.
   - 15-minute unattended idle auto-return timer (`PREVIEW_IDLE_TIMEOUT_MS`), reset on preview updates/interaction and cleared on exit/`stop()`.
