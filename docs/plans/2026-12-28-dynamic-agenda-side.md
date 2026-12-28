# Plan: dynamic left/right agenda placement with hysteresis

**Status:** done — Part 1 shipped in #244; Part 2 shipped in #245
**Issue:** #172
**Docs:** ADR 0003 (client-owned clock layer, server bundle boundary), ADR 0008 (top bar discipline), & ADR 0009 (panel width allocation) in `docs/DESIGN.md`

## Scope (Decision #4 Wave 1 — PR B)

1. **Pure selector (`src/shared/clock/agenda-side.ts`, re-exported from `src/shared/clock/index.ts`):**
   - `AGENDA_SIDES = ['auto', 'right', 'left'] as const`, `AgendaSide`, `ResolvedAgendaSide = 'right' | 'left'`, and `AGENDA_SIDE_HYSTERESIS = 2`.
   - `chooseAgendaSide({ preference, currentSide, upcomingAngles })`: honours explicit `'right'`/`'left'` preferences; in `'auto'`, counts midpoint bearings in `[0°, 180°)` (right) vs `[180°, 360°)` (left) and flips from `currentSide` (default `'right'`) only when `oppositeCount - currentCount >= 2`.
   - `agendaUpcomingMidpointAngles(events, now, visibleIds, periodStart, periodMinutes, windowStart?, windowEnd?)` derives normalised midpoint bearings on the active dial scale for visible upcoming non-all-day events.
2. **Preference & URL override (`PREFERENCES.agendaSide`, `?agendaSide=`):**
   - Register `PREFERENCES.agendaSide` defaulting to `"auto"` (preference/settings-only, no top-bar toggle) in `src/shared/preferences.ts` using `import type { AgendaSide }` and a local value list checked for parity in `src/shared/preferences.test.ts` (ADR 0003).
   - Wire `?agendaSide=` through `doGet` (`src/server/main.ts` → `agendaSideParam`) → `static/Index.html` (`data-agenda-side="<?= agendaSideParam ?>"`) → `chosenAgendaSide(mount, preferences.get().agendaSide)` (`src/client/main.ts`).
3. **Layout switching & diagnostics:**
   - `#board[data-agenda-side="left"] { flex-direction: row-reverse; }` in `static/Styles.html` switches `#panel` between right and left while keeping `#board` dimensions, `resolvePanelLayout`, and `measureLabelMargin` invariant.
   - `src/client/main.ts` maintains `currentAgendaSide` across initial load, event updates, scale swaps, layout updates, and ticks, writing `board.dataset["agendaSide"]`, and reports the active agenda side in `?check=1` diagnostics.
