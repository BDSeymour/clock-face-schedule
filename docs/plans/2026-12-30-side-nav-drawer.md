# Side Navigation Drawer & Live Preferences Menu (#275)

**Status:** in progress — implementing #275
**Issue:** #275
**Docs:** docs/DESIGN.md (ADR 0008, ADR 0009)

## Scope

Wave 3A of the locked Owner Decision #3 plan (Wave 3B `#277` will mount its frozen schedule preview into `SideDrawerHandle.liveSlot` once this PR merges):

1. **Top-bar hamburger trigger** (`src/client/teacher-bar.ts`, `static/Styles.html`):
   - Optional left-side `48×48 px` hamburger button (`onMenuClick`, `data-testid="menu-bar-button"`, `aria-label="Open menu"`, `aria-haspopup="dialog"`, `aria-expanded="false"`, `setMenuOpen(open)` on `TeacherBarHandle`) inside `#bar`'s existing `8.2vh` row (`0 px` dial height cost).
   - Add `setScale(scale)` on `TeacherBarHandle` so resetting preferences syncs the top-bar scale switch without firing `onScaleChange`.
2. **Slide-over side navigation drawer** (`src/client/side-drawer.ts`, `static/Styles.html`):
   - Left-anchored (`width: min(340px, 88vw)`, `--card` `#16181d`, `border-right: 1px solid var(--border)`), light `35%` translucent scrim (`rgba(12, 14, 18, 0.35)`).
   - Top `"Live interaction"` section exposing `liveSlot: HTMLElement` (and `setHasLiveContent`), hidden when empty.
   - Middle `"Display preferences"` section with the 6 un-surfaced preferences: `Second hand`, `Event durations` (subtitle `"Arcs, labels & agenda"`), `Time format`, `Agenda panel`, `Agenda clock times`, `Agenda side`. Conditional dimming disables `Agenda clock times` and `Agenda side` when `showAgendaPanel` is `false` while keeping `Event durations` enabled.
   - Footer `"Reset to defaults"` button with inline 2-tap confirmation (`Reset all preferences?` / `Reset` / `Cancel`); cancelled by closing the drawer or changing any preference.
   - Dismisses on backdrop click, close button, or `Escape`, restoring focus to the hamburger button on close; respects `prefers-reduced-motion: reduce`.
3. **Live in-place updates & URL-override cleanup** (`analog-clock.ts`, `agenda-panel.ts`, `scale-swap.ts`, `boot-coordinator.ts`):
   - `AnalogClockHandle.setShowSeconds` and `setShowDurations`.
   - `AgendaPanelHandle.setShowDurations`, `setShowDigitalTimes`, and `setTimeFormat`.
   - `BoardLayoutController.setPanelPermitted`.
   - `bootDisplay` wires hamburger + drawer, mutual exclusion with timer popover and event details card, immediate live updates without interrupting an active timer, URL override cleanup (`scale`, `durations`, `times`, `timeFormat`, `panel`, `agendaSide`), full `preferences.reset(PREFERENCE_KEYS)` sync (respecting deployment defaults per #157), and `stop()` cleanup.
