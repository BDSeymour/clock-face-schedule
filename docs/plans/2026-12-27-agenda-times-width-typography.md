# Plan: adaptive agenda width, unconditional clock times, and duration typography

**Status:** in progress — tracked in #169
**Issue:** #169
**Docs:** #174 (agenda column width & card typography), #144 (duration secondary scale & floor), #176 / #239 (unified 18u flush-left swatch dark-mode cards), #169 Part 1 / #238 (`time-format.ts` & `PREFERENCES.timeFormat`), ADR 0009 in `docs/DESIGN.md`

## Decisions locked (Decision #2 Part 2 — Option 3 + P1 + P4)

1. **Board-adaptive agenda column width & mode (`#174` × `#169` — `src/shared/clock/panel-layout.ts`):**
   - **Wide mode (`252u`, `PANEL_WIDE_WIDTH_UNITS = 252`):** 16:9-class boards. Combines formatted clock times + space + `0.7×` duration onto a **shared trailing line** when `showDurations` is `true` (falling back to a separate duration line only if a rare long duration overflows the text budget, never dropping the time range). Holds **6 tall 3-line cards** (`95.28u` each + five `5u` gaps = `596.69u <= 598.30u`), `18 ch/ln` titles after the `18u` flush swatch, and keeps 16:9 `?locus=clear` 3:00 floating labels at `208.1u/side` (`9–10 ch/ln`).
   - **Narrow mode (`183u`, `PANEL_NARROW_WIDTH_UNITS = PANEL_RESERVE_UNITS = 183`):** 16:10-class boards, keeping `PANEL_CARD_GAP = 5`. Renders clock times on line 3 and duration on line 4 when `showDurations` is `true` (times alone on line 3 when `false`, freeing a line to hold 6 tall cards). Clears worst-case crossing-noon `11:30ᴬ–12:15ᴾ` (`154.33u <= 163.30u` under `CHAR_WIDTH_RATIO = 0.6`) and protects 16:10 `?locus=clear` at `173.5u/side` (`>= 5 ch/ln` at 3:00).
   - **Hidden mode (`null`):** Boards below `panelFitsBoard(board, 600, 183, 75.4)` (`#board` aspect `< 933.8 / 600 = 1.5563`) or `?panel=0`.
   - **Admission thresholds (`choosePanelMode`):**
     - Wide threshold: `PANEL_WIDE_MIN_MARGIN_UNITS = 145` -> `#board` aspect `>= (600 + 252 + 290) / 600 = 1.9033`. Admits 16:9 boards both with `#bar` (`2.1136` at `1920×1080`, `2.1148` at `1366×768`) and without `#bar` (`1.9107`), while keeping 16:10 strictly in narrow mode both with `#bar` (`1.8834` at `1920×1200` / `1440×900`) and without `#bar` (`1.7026`).
     - Notice invariance: `resolvePanelLayout` in `src/client/main.ts` passes `noticeFreeDialBox(boardBox, boardBox.bottom, statusBottom)` into `choosePanelMode` so showing `#status` (`?demo=1`, clock pin, or fetch error) never flips 16:10 into wide mode or 4:3 into narrow mode.
   - **CSS / SVG / margin parity:**
     - `static/Styles.html` declares `#panel { aspect-ratio: var(--panel-units, 183) / 600; }`.
     - `labelMarginUnits` accepts optional `panelReserveUnits = PANEL_RESERVE_UNITS`; `measureLabelMargin` passes the active panel width (`252` or `183`) so floating labels never collide with the widened `252u` panel.
     - `agendaPanel` exposes `setMode("wide" | "narrow")` updating `viewBox`, `width`, and card layout; `trackBoardLayout` observes `#board` (whose dimensions are independent of `#panel` width/visibility), eliminating `ResizeObserver` flapping.

2. **Duration typography (`#144` — P1 locked):**
   - `durationFontSize(fontSize) = Math.min(fontSize, Math.max(DURATION_MIN_FONT_SIZE, roundCoord(fontSize * DURATION_FONT_RATIO)))` with `DURATION_FONT_RATIO = 0.7` and `DURATION_MIN_FONT_SIZE = 14.8803` (`roundCoord(21.2576 * 0.7)`, kept as a literal for zero `build/Code.gs` bloat).
   - Agenda cards (`21.2576u` body): durations render at **`14.8803u` (`0.7×`)**.
   - Floating labels (`17.52u` body): the floor binds, rendering durations at **`14.8803u` (`~0.85×`)** instead of `12.26u`.
   - Variable line heights (`cardHeightForLineSizes`, `labelCardHeight(..., trailingFontSize)`, `labelLineOffsetsForSizes`) keep rendered card heights, `floatingLabelGeometry`, and `maxLabelCardHeight` (`?locus=clear`) 100% consistent.

3. **Unconditional agenda clock times & superscript `A`/`P` (`#169` + P4):**
   - `agendaEntries` formats every event's time range unconditionally via `formatClockTimeRangeSegments(start, end, timeFormat)`. `showDurations` gates only the duration part.
   - `eventCardNodes` renders structured `CardLine` runs with kebab-case SVG attributes (`font-size`, `font-weight`), styling superscript `A`/`P` at `0.55×` (`11.6917u`), `font-weight="600"`, and paired `dy` / counter-`dy` (`±0.26 × fontSize`) so `–12:15` and any inline duration stay on the exact main baseline across cross-half ranges (`11:30ᴬ–12:15ᴾ`).
   - `src/client/main.ts` wires `chosenTimeFormat(mount, preferences.get().timeFormat)` into `agendaPanel`. Analog dial center `AM`/`PM` remains visible in both `12h` and `24h` modes (P4).

## Verification measurements (headless Chromium on `build/preview.html`)

| Viewport & flags | `#status` | Panel `viewBox` | Cards | Band covers / overlaps / panel collisions | Notes |
| --- | --- | --- | --- | --- | --- |
| `1920×1080` `?now=11:00&freeze=1` (12h) | visible & hidden | `0 0 252 600` | 7 | `0 / 0 / 0` | Shared line `10:50A–1:15P 2 hr 25`, 0 baseline drift, durations `14.8803u` |
| `1920×1080` `?now=11:00&freeze=1&timeFormat=24h` | visible | `0 0 252 600` | 7 | `0 / 0 / 0` | `10:50–13:15 2 hr 25`, 0 superscripts, dial `AM` visible |
| `1920×1080` `?now=11:00&freeze=1&durations=0` | visible | `0 0 252 600` | 7 | `0 / 0 / 0` | Times-only `10:50A–1:15P` |
| `1920×1080` `?now=19:00 / 03:00 / 04:15` | visible & hidden | `0 0 252 600` | 7 | `0 / 0 / 0` | Zero text overruns, zero collisions |
| `1920×1200` `?now=11:00&freeze=1` (12h) | visible & hidden | `0 0 183 600` | 5 | `0 / 0 / 0` | Separate lines `10:50A–1:15P` / `2 hr 25` (`14.8803u`), 0 baseline drift |
| `1920×1200` `?now=11:00&freeze=1&timeFormat=24h` | visible | `0 0 183 600` | 5 | `0 / 0 / 0` | `10:50–13:15` / `2 hr 25`, dial `AM` visible |
| `1920×1200` `?now=11:00&freeze=1&durations=0` | visible | `0 0 183 600` | 6 | `0 / 0 / 0` | Times-only frees line 4, fitting 6 cards |
| `1920×1200` `?now=19:00 / 03:00 / 04:15` | visible & hidden | `0 0 183 600` | 5 | `0 / 0 / 0` | Zero text overruns, zero collisions |
| `1024×768` `?now=11:00&freeze=1` | visible & hidden | hidden | — | `0 / 0 / 0` | Panel stays hidden in both notice states |

- Dynamic resize sweep (`1920×1080` → `1920×1200` → `1024×768` → `1920×1080`): clean transitions `252u → 183u → hidden → 252u` with zero `ResizeObserver` flapping.
- Server bundle `build/Code.gs`: `17,193` bytes (`0` byte delta vs `origin/main`).
