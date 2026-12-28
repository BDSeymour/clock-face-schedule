# Agenda Playhead, Event-Gap Cards, Concurrency Spine, and Whole-Day Mode (Wave 2)

**Status:** done — shipped in #248
**Issue:** #40, #41
**Docs:** ADR 0003 (shared/pure split), ADR 0008 (teacher bar), ADR 0009 (agenda column), #40 (agenda playhead, gap card, G1 spine), #41 (whole-day & scrolling modes, 300ms transition, empty-day state)

## Scope

Wave 2 integrates Wave 1 (`agenda-playhead.ts` and `event-card.ts` progress bar / `"gap"` variant) into the live agenda column, teacher bar, and server template:

1. **Barrel export (`src/shared/clock/index.ts`):** Re-export `agenda-playhead.ts` and `AGENDA_MODES` / `AgendaMode` / `eventGapEntry` with zero runtime leakage into `build/Code.gs`.
2. **Playhead & active/gap cards (`panel-layout.ts`, `agenda-panel.ts`):**
   - Active timed cards replace total duration with `formatRemainingDuration(remainingMs)` when `showDurations` is `true`, carry `progressRemaining` for the `5u` white right-anchored bottom bar, and add `PANEL_PROGRESS_BAR_HEIGHT` (`5u`) to card height.
   - In `"scrolling"` mode, when `findCurrentEventGap` returns a gap, prepend a calm neutral `"Now · Free"` gap card (`id: "__event-gap__"`) excluded from `namedIds()` and `cardAnchors()`.
   - Live tick updates quantize `progressRemaining` to `Math.round(p * 200)` (0.5% steps) in `cardKey`.
3. **Mirrored clock-facing G1 concurrency spine (`#40`):**
   - `findConcurrentGroups` runs over visible non-gap timed cards.
   - `PANEL_SPINE_GUTTER = 8` units is reserved on the clock-facing side of concurrent cards (`agendaSide === "right"` insets `x`; `agendaSide === "left"` shrinks `width` while keeping `x = inset`), updating `cardAnchors()` (`panelWidth`) so `#172` leaders land on the rendered card border.
   - Draws `<g data-testid="agenda-concurrency-layer">` and `<path data-testid="agenda-concurrency-spine-${idx}">` hugging the clock-facing edge.
4. **Whole-day vs. scrolling modes (`#41`):**
   - `"scrolling"` (default) shows active + upcoming events (plus gap card); `"day"` shows the local calendar day with elapsed cards dimmed (`opacity="0.55"`, `data-elapsed="true"`).
   - Non-persisted segmented toggle (`Upcoming` / `Full day`) added to `teacher-bar.ts` (`role="toolbar"`), wired to `?agendaMode=scrolling|day` via `doGet` -> `Index.html` -> `main.ts` without touching `PropertiesService`.
   - Smooth `300ms ease` vertical `translateY` advance animation in `"scrolling"` mode (skipped when `prefers-reduced-motion: reduce`), plus calm centered `"All done for today"` empty-day state.

## Verification

- `npm run check-types`
- `npm run build` (verify `build/Code.gs` has zero `shared/clock` runtime leakage)
- `npm run check-plans`
- `npm test`
- Headless Chromium visual + geometry checks at `1920x1080` and `1920x1200`.
