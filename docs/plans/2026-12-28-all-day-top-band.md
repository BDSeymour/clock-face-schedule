# Plan: compact all-day top band in the agenda panel

**Status:** in progress — tracked in #170
**Issue:** #170
**Docs:** `docs/plans/2026-12-27-flush-swatch-dark-cards.md`, `docs/plans/2026-12-28-agenda-leaders-and-corridor-guard.md`, & ADR 0003 / ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #5 Wave 1 — `#170`)

1. **Pure all-day top band filtering & geometry (`src/shared/clock/all-day.ts`):**
   - `allDayEntries(events, now)`: filters `event.isAllDay === true` overlapping today's local calendar day `[getDayStart(now), getDayStart(now) + 24h)`, sorted deterministically by `startDate` then `id`, parsing colour dots and inline emoji via `parseEventTitle` + `combineTitleWithEmoji`.
   - `planAllDayBand(entries, { width, fontSize, strokeWidth })`:
     - `0` active events -> `{ pills: [], overflowCount: 0, overflowBadge: null, bandHeight: 0 }` (zero vertical space spent).
     - `1` event -> 1 full-width compact pill (`ALL_DAY_PILL_HEIGHT = 30`, `ALL_DAY_FONT_SIZE = 16`, `ALL_DAY_PILL_STROKE = 1.28`, `bandHeight = 31.28u`).
     - `2` events -> 2 equal-width pills side-by-side in the same compact `31.28u` row.
     - `> 2` events -> 1st pill + calm neutral `"+N more"` badge pill, never growing taller than `31.28u`.
     - Single-line truncation via `packLines(..., 1)` guarantees zero pill text overflow.
2. **Render top band & shift timed-card anchors (`src/client/render/agenda-panel.ts`):**
   - Mount `<g data-testid="agenda-allday-layer">` above `<g data-testid="agenda-cards-layer">`.
   - Paint event pills via `eventCardNodes` (`idPrefix: "agenda-allday"`) for consistent Dark Mode flush-left swatch/border/contrast styling, and paint the collapse badge as a calm neutral `var(--card)`/`var(--border)` pill (`data-testid="agenda-allday-overflow"`).
   - Offset timed cards downward by `topOffset = band.bandHeight > 0 ? roundCoord(band.bandHeight + PANEL_CARD_GAP) : 0`, passing `PANEL_VIEWBOX_HEIGHT - topOffset` into `planAgendaCards` and shifting each timed card's `y` by `+topOffset` before populating `cardAnchors()` so `#172` agenda leaders remain pixel-aligned.
3. **Demo fixture stress case (`src/client/sample-events.ts`):**
   - Add un-tiled `"allday-1"` (`"🟣 🏫 Spirit Day"`) via `sampleAllDayEvents` + `recurringSampleEvents` so demo mode displays an active all-day pill at every hour on both 12h and 1h scales without duplicating across tiles or perturbing timed dial spans.
