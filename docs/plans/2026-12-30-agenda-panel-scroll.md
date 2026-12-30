# Full-Height Touch-Scrollable Agenda Panel (#268)

**Status:** in progress — implementing #268
**Issue:** #268
**Docs:** docs/DESIGN.md (ADR 0009), docs/plans/artifacts/decision-5-agenda-scroll.html

## Scope (Locked Decision #5: `L1, R1, A1, S1, E1`)

- **S1 — Full vertical height below `#bar`, stopping cleanly above `#status`:**
  - Move vertical `--label-frame` (`7.3vmin`) off `#bar` (`margin-bottom: 0`) and `#display` (`padding: 0 var(--label-frame) 0`) onto `#dial` and `#timer-view` (`padding: var(--label-frame) 0`; top-only in `bottom` mode with `margin-top: var(--label-frame)` on `#panel`).
  - Drop redundant `margin-top: var(--label-frame)` from `#status` in favor of compact `padding: 0.3rem 0 0.45rem; margin: 0;`.
  - Decouple `#panel` width from its full height (`--panel-width-px` computed from the live dial square in `trackBoardLayout`, with CSS `calc((100vh - var(--bar-height) - 2 * var(--label-frame)) * var(--panel-units, 183) / 600)` fallback) so `1 panel unit === 1 dial unit` (`350.2 px = 252.0u` exact on `1920×1080`).
  - Subtract `2 * paddingTop(mount)` in `resolvePanelLayout` and exclude `#dial`'s vertical padding in `measureLabelMargin`, `measurePanelEdgeX`, and `measurePanelYOffset`.
- **A1 + E1 — Sticky all-day band + tall timed-cards SVG in native scrollport:**
  - Support unbounded `planAgendaCards({ height: Number.POSITIVE_INFINITY })` and `planBottomStripCards({ width: Number.POSITIVE_INFINITY })` with `dropped: 0` while preserving exact finite behavior.
  - Wrap `#panel` contents in `.agenda-panel-root` containing a non-scrolling `.agenda-allday-sticky` SVG slot (hidden at 0 all-day events; left prefix slot in `bottom` mode) and `.agenda-scrollport-wrap` with soft edge fades, jump-now pill, and native `overflow-y: auto` / `overflow-x: auto` `.agenda-scrollport` holding the tall timed-cards `<svg data-testid="agenda-panel">`.
  - Add `destroy()` to `AgendaPanelHandle` and invoke it in `bootDisplay().stop()`.
- **R1 — 60 s idle auto-return + `"↑ Back to now"` / `"← Now"` pill:**
  - Export `AGENDA_SCROLL_IDLE_TIMEOUT_MS = 60_000` and `AGENDA_SCROLL_SHOW_PILL_PX = 16`.
  - Show high-contrast jump-now pill (`--page` on `#38bdf8`) when scrolled past 16 px; return on click or 60 s inactivity (reset on scroll, pointerdown, wheel, keydown, or card click), respecting `prefers-reduced-motion`.
- **L1 — Live-mapped leaders + viewport visibility gating:**
  - Throttle scroll updates via `requestAnimationFrame` into `onScroll`, mapping `scrollport` top into `#dial` viewBox coordinates via `measurePanelYOffset` / `panelYOffset` and calling `clock.refreshLeaders()`.
  - Filter `cardAnchors()` and `namedIds()` to cards whose vertical midpoint lies inside the measurable scrollport viewport (returning all cards unclipped when unmeasurable in jsdom).
- **Touch drag vs. tap guard:**
  - Track `pointerdown` coordinates and scrollport offset on `#panel` and suppress Event Details modal opening (`#231`) if pointer moved `> 8 px` or scroll offset changed `> 2 px` before `click`.

## Verification Checklist

- [x] `npm run build`
- [x] `npm run check-types`
- [x] `npm run check-plans`
- [x] `npm test` (72 files, 2,614 tests passing)
- [x] Pure LF newlines, ES2019, zero `innerHTML` in production/edited lines, `Code.gs` entry points unchanged (8)
- [x] Headless browser screenshots at `1920×1080` (rest, `#status` hidden + scrolled), `1920×1200`, and `1024×768` visually inspected via `read_file`
