# Option N2 Bottom Horizontal Strip for Narrow / 4:3 / Square Boards

**Status:** in progress — tracked in #171
**Issue:** #171
**Docs:** ADR 0003 (shared/pure split), ADR 0009 (agenda column), #171 (Option N2 bottom horizontal strip + notice-invariant layout), #169 (12h/24h time format), #178 (duration toggle), #241 (digital times toggle), #40/#41 (playhead progress bar, gap card, scrolling/day modes)

## Scope

1. **Extend `PanelMode` (`src/shared/clock/panel-layout.ts`):**
   - `PanelMode = 'wide' | 'narrow' | 'bottom'`.
   - Preserve `'wide'` (`252u`) and `'narrow'` (`183u`) thresholds on 16:9 and 16:10 boards.
   - Return `{ mode: 'bottom', widthUnits: 0 }` whenever `board` has positive dimensions and side-by-side does not fit; return `null` only on non-positive dimensions or when `panelPermitted` (`showAgendaPanel` / `?panel=0`) is `false`.
2. **Notice-invariant layout (`src/client/main.ts`):**
   - `resolvePanelLayout` measures `noticeFreeDialBox` so toggling `#status` visible vs hidden on 4:3 (`1024x768`) or `1410x1000` never flips layout mode between `'narrow'` and `'bottom'`.
   - `trackBoardLayout` sets `board.dataset["panelMode"] = layout?.mode ?? ""` and passes `0` as `panelWidthUnits` to `measureLabelMargin` in `'bottom'` mode so floating labels use the full width beside `#dial`.
3. **Horizontal bottom strip planning & rendering (`src/shared/clock/panel-layout.ts`, `src/client/render/agenda-panel.ts`):**
   - `planBottomStripCards` orders cards left-to-right by nearest end time (`a.endMs - b.endMs`, tie-breaking by `startMs` then `id`; future RTL locales mirror R->L), pinning any `"Now · Free"` gap card first on the left.
   - `planBottomAllDayBand` places up to two compact all-day prefix pills (or `1 pill + "+N more"`) on the left without colliding with timed cards.
   - Renders via `eventCardNodes` with Decision #5's `5u` `#ffffff` right-anchored remaining-time bottom progress bars, flush `6u` swatch + inner seam, and honors `showDigitalTimes`, `showDurations`, `timeFormat`, and `agendaMode`.
   - `cardAnchors()` returns an empty `Map` in `'bottom'` mode (no cross-SVG side leaders).
4. **CSS (`static/Styles.html`):**
   - `#board[data-panel-mode="bottom"]` overrides `data-agenda-side="left"` (`row-reverse`) with `flex-direction: column`, `#dial` taking `flex: 1 1 0; min-height: 0; width: 100%; height: auto;`, and `#panel` below with a definite viewport-derived height and `margin-top: var(--label-frame)` so 6-o'clock floating labels never collide and `ResizeObserver` on `#board` has zero flaps.

## Verification

- `npm run check-types`
- `npm run check-plans`
- `npm run build` (`build/Code.gs` zero `shared/clock` runtime leakage)
- `npm test`
- Headless Chromium visual + geometry checks at `1024x768` (`#status` visible and hidden), `1000x1000`, and `1920x1080` on `?now=02:00&freeze=1` and `?now=14:30&freeze=1`.
