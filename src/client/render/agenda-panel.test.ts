/**
 * The agenda panel's column (#39, ADR 0009).
 *
 * Two kinds of assertion here, and the first is the one that could not exist before this change:
 * `label-margin.ts` has been holding 180 units out of the labels' allowance since #148, and until
 * now nothing occupied them. **The width reserved and the column drawn have to be one number**, so
 * the ratio is read back out of `Styles.html` and compared against `PANEL_RESERVE_UNITS` — the way
 * `dial-frame.test.ts` reads the frame — rather than restated here and trusted to agree.
 *
 * The rest is the renderer, asserted on **rendered SVG attribute names**: a camelCase spelling sets
 * an attribute nothing reads and the element renders unstyled with nothing logged, which is the
 * easiest mistake in this codebase.
 */
import { describe, expect, it, vi } from "vitest";
import styles from "../../../static/Styles.html?raw";
import {
  type ClockEventInput,
  ALL_DAY_FONT_SIZE,
  ALL_DAY_PILL_PADDING,
  ALL_DAY_PILL_STROKE,
  DURATION_MIN_FONT_SIZE,
  EVENT_GAP_CARD_ID,
  LABEL_MARGIN_KNEE_UNITS,
  PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS,
  PANEL_BOTTOM_DEFAULT_WIDTH_UNITS,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_CARD_FONT_SIZE,
  PANEL_CARD_PADDING,
  PANEL_CARD_STROKE,
  PANEL_NARROW_WIDTH_UNITS,
  PANEL_PROGRESS_BAR_HEIGHT,
  PANEL_RESERVE_UNITS,
  PANEL_SPINE_GUTTER,
  PANEL_WIDE_WIDTH_UNITS,
  SUPERSCRIPT_SCALE,
  SWATCH_GAP,
  SWATCH_WIDTH,
  choosePanelMode,
  computeArcTitleLayout,
  labelMarginUnits,
  roundCoord,
} from "../../shared/clock";
import {
  AGENDA_SCROLL_IDLE_TIMEOUT_MS,
  AGENDA_SCROLL_SHOW_PILL_PX,
  PANEL_VIEWBOX_HEIGHT,
  PANEL_VIEWBOX_WIDTH,
  agendaPanel,
} from "./agenda-panel";
import { ARC_BAND_RATIO, DIAL_VIEWBOX_SIZE, EDGE_MARGIN } from "./analog-clock";
import { ARC_FILL_OPACITY, BAND_BACKGROUND, arcFillColor, arcOutlineColor } from "./event-arc";
import {
  PROGRESS_BAR_FILL,
  PROGRESS_BAR_HEIGHT,
  RECT_PADDING_X,
  RECT_PADDING_Y,
  cardStrokeWidth,
} from "./event-card";

const NOW = new Date(2026, 7, 22, 9, 0, 0);

function event(id: string, title: string, startMinutes: number, endMinutes: number): ClockEventInput {
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
  return {
    id,
    title,
    startDate: at(startMinutes),
    endDate: at(endMinutes),
    isAllDay: false,
    fallbackColor: "#3b82f6",
  };
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function block(selector: string): string {
  const found = new RegExp(`${selector}\\s*\\{([^}]*)\\}`).exec(withoutComments(styles));

  if (!found) throw new Error(`no ${selector} rule in Styles.html`);
  return found[1] as string;
}

function timedSvg(element: Element): SVGSVGElement {
  const found = element.querySelector('[data-testid="agenda-panel"]');
  if (!found) throw new Error("no timed agenda-panel svg");
  return found as SVGSVGElement;
}

function stickyAllDay(element: Element): HTMLElement {
  const found = element.querySelector('[data-testid="agenda-allday-sticky"]');
  if (!found) throw new Error("no sticky all-day wrapper");
  return found as HTMLElement;
}

function scrollportOf(element: Element): HTMLElement {
  const found = element.querySelector('[data-testid="agenda-scrollport"]');
  if (!found) throw new Error("no agenda-scrollport");
  return found as HTMLElement;
}

function cardIds(element: Element): string[] {
  return Array.from(element.querySelectorAll('[data-testid^="agenda-card-rect-"]')).map(
    (node) => node.getAttribute("data-testid")?.replace("agenda-card-rect-", "") ?? ""
  );
}

function rect(element: Element, id: string): { x: number; y: number; height: number; width: number } {
  const node = element.querySelector(`[data-testid="agenda-card-rect-${id}"]`);
  if (!node) throw new Error(`no card for ${id}`);
  return {
    x: Number(node.getAttribute("x")),
    y: Number(node.getAttribute("y")),
    height: Number(node.getAttribute("height")),
    width: Number(node.getAttribute("width")),
  };
}

describe("the panel's column, against the width reserved for it", () => {
  /**
   * The stylesheet states the allocation as ADR 0009's two numbers — `aspect-ratio: 180 / 600` — so
   * the column is `0.3` of the dial's box and a unit is the same length in both drawings. If either
   * end moves alone, cards land on a panel that is no longer where the labels were told it is.
   */
  it("decouples #panel width from full height using --panel-width-px and var(--panel-units, 183) / 600 (#268 S1)", () => {
    const panelCss = block("#panel");
    expect(panelCss).not.toMatch(/aspect-ratio:/);
    const declared = /width:\s*var\(\s*--panel-width-px,\s*calc\(\(100vh - var\(--bar-height\) - 2 \* var\(--label-frame\)\) \* var\(--panel-units,\s*([\d.]+)\)\s*\/\s*([\d.]+)\)\s*\)/.exec(
      panelCss
    );

    expect(declared, "#panel decouples width from full height with exact 1u===1u fallback").not.toBeNull();
    const [, width, height] = declared as RegExpExecArray;

    expect(Number(width)).toBe(PANEL_NARROW_WIDTH_UNITS);
    expect(Number(width)).toBe(PANEL_RESERVE_UNITS);
    expect(Number(height)).toBe(DIAL_VIEWBOX_SIZE);
  });

  it("draws its timed SVG viewBox at the same two numbers when empty or short", () => {
    expect(PANEL_VIEWBOX_WIDTH).toBe(PANEL_RESERVE_UNITS);
    expect(PANEL_VIEWBOX_HEIGHT).toBe(DIAL_VIEWBOX_SIZE);

    const { element } = agendaPanel({ events: [], time: NOW });
    expect(element.getAttribute("data-testid")).toBe("agenda-panel-root");
    expect(timedSvg(element).getAttribute("viewBox")).toBe(
      `0 0 ${PANEL_RESERVE_UNITS} ${DIAL_VIEWBOX_SIZE}`
    );
  });

  /**
   * `src/shared/` may not import from `src/client/`, so `PANEL_CARD_PADDING` restates the shared
   * card's insets. ADR 0009's ten-characters-a-line figure is computed from them, so a change to one
   * that misses the other would silently move the panel's character budget away from the number the
   * whole 180-unit allocation was chosen on.
   */
  it("keeps the planner's padding equal to the card's own", () => {
    expect(PANEL_CARD_PADDING).toEqual({ x: RECT_PADDING_X, y: RECT_PADDING_Y });
  });

  /**
   * The same restatement problem for the border weight, and it matters to the *geometry*: a border is
   * centred on the card's edge, so the column reserves half of it at each side. A stroke constant that
   * drifted below the real one would put the clipping back.
   */
  it("keeps the planner's border weight equal to the card's own", () => {
    expect(PANEL_CARD_STROKE).toBe(cardStrokeWidth(PANEL_CARD_FONT_SIZE));
  });

  it("keeps the planner's progress bar height equal to PROGRESS_BAR_HEIGHT (5u)", () => {
    expect(PANEL_PROGRESS_BAR_HEIGHT).toBe(PROGRESS_BAR_HEIGHT);
  });

  /**
   * **The guard #174 is about, and there was nothing like it before.** The panel shipped at ADR
   * 0009's 26 units, which made it the second-loudest text on the display — above every arc title
   * and above the floating-label cards it shares its styling with. The owner's constraint is a
   * `never`: a surface that exists to serve the band may not out-shout it.
   *
   * So the body size is not a number to keep in step by hand, it is *the arc-title size*, and this
   * asserts that against what `computeArcTitleLayout` returns for the ring the dial actually draws —
   * built from `DIAL_VIEWBOX_SIZE`, `EDGE_MARGIN` and `ARC_BAND_RATIO` rather than from a restated
   * 75.92. Exact equality, not `toBeCloseTo`: the whole reason `PANEL_CARD_FONT_SIZE` derives
   * 21.2576 instead of typing the 21.26 every document in this repo writes is that the shorthand is
   * 0.0024 units *above* the arc title, which is the relationship being forbidden.
   *
   * A lone arc, because that is the largest a title ever gets — stacking divides the band and takes
   * it to 9.99 two deep and 6.24 three deep (#70). Getting the panel under the *smallest* arc title
   * would be a different and much harsher rule.
   */
  it("sets the card body to the size a lone arc's title actually renders at", () => {
    const outerRadius = DIAL_VIEWBOX_SIZE / 2 - EDGE_MARGIN;
    const bandHeight = outerRadius * ARC_BAND_RATIO;

    const layout = computeArcTitleLayout({
      title: "Yoga",
      // Wide enough that neither the two-line threshold nor the angular fit is what is being
      // measured here: the font size is a function of the ring's height alone.
      arcSpan: 90,
      innerRadius: outerRadius - bandHeight,
      outerRadius,
    });

    expect(layout.fit.lines).toHaveLength(1);
    expect(PANEL_CARD_FONT_SIZE).toBe(layout.titleFontSize);
  });

  /** Absent, not collapsed — #39 item 4 is still open, and `hidden` needs a rule to obey. */
  it("has a rule that actually hides it when the board cannot afford it", () => {
    expect(block("#panel\\[hidden\\]")).toMatch(/display:\s*none/);
  });

  /**
   * **The assertion that was missing when a card crossed into the column**, in its corrected form.
   *
   * The first version of this compared the room beside the dial against `--label-frame`. That was the
   * wrong currency and the review caught it: the frame is the *vertical* allowance, and on the 1-hour
   * dial a card reaches 138.7 units past the viewBox, so at 16:10 a card landed 30.7 px inside the
   * column with the frame test passing.
   *
   * The real bound is the margin the labels are *granted*, because `analog-clock.ts` turns it straight
   * into `labelAllowance` — a card's permitted reach past the viewBox is exactly that number. So the
   * property to hold is that the grant never exceeds the room, which `measureLabelMargin` now makes
   * true by measuring the row rather than the viewport while the panel is up. Asserted here against
   * the shared function the host calls, over the board shapes a classroom might have.
   */
  it("never grants the labels more room than exists beside the panel", () => {
    const percent = Number(/--label-frame:\s*([\d.]+)vmin/.exec(block("#display"))?.[1] ?? NaN);
    expect(percent, "#display declares its frame as a share of the shorter axis").toBeGreaterThan(0);

    /** `#board`'s rendered content box on a `width × height` viewport. */
    const boardBox = (width: number, height: number) => {
      const padding = (Math.min(width, height) * percent) / 100;
      return { width: width - 2 * padding, height: height - 2 * padding };
    };

    const boards: [number, number][] = [
      [1920, 1080],
      [1920, 1200],
      [2560, 1440],
      [1600, 900],
      [1410, 1000],
      [1400, 1000],
      [1330, 1000],
      [1024, 768],
      [1000, 1000]
    ];

    let shownCount = 0;

    for (const [width, height] of boards) {
      const board = boardBox(width, height);
      const layout = choosePanelMode(board, DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS);
      if (!layout || layout.mode === "bottom") continue;
      shownCount += 1;

      const panelPx = (board.height * layout.widthUnits) / DIAL_VIEWBOX_SIZE;
      const dialBox = { width: board.width - panelPx, height: board.height };

      const granted = labelMarginUnits(dialBox, board.width, DIAL_VIEWBOX_SIZE, layout.widthUnits);
      const boardUnits = (board.width * DIAL_VIEWBOX_SIZE) / board.height;
      const room = (boardUnits - DIAL_VIEWBOX_SIZE - layout.widthUnits) / 2;

      expect(granted, `${width}×${height} is measurable`).not.toBeNull();
      expect(granted as number, `${width}×${height} grants no more than the room beside the panel`)
        .toBeLessThanOrEqual(room + 1e-9);

      expect(granted as number, `${width}×${height} keeps the labels saturated`)
        .toBeGreaterThanOrEqual(LABEL_MARGIN_KNEE_UNITS - 1e-9);
    }

    expect(shownCount).toBeGreaterThanOrEqual(4);
    expect(choosePanelMode(boardBox(1920, 1080), DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe("wide");
    expect(choosePanelMode(boardBox(1920, 1200), DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe("narrow");

    expect(choosePanelMode(boardBox(1330, 1000), DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)).toEqual({
      mode: "bottom",
      widthUnits: 0,
    });
    expect(choosePanelMode(boardBox(1410, 1000), DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)).toEqual({
      mode: "bottom",
      widthUnits: 0,
    });
    expect(choosePanelMode(boardBox(1024, 768), DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)).toEqual({
      mode: "bottom",
      widthUnits: 0,
    });
  });

  it("declares #board[data-panel-mode='bottom'] rules overriding left-side row-reverse with definite strip clearance", () => {
    const cleanCss = withoutComments(styles);
    const leftIdx = cleanCss.indexOf('#board[data-agenda-side="left"]');
    const bottomIdx = cleanCss.indexOf('#board[data-panel-mode="bottom"]');
    expect(leftIdx).toBeGreaterThanOrEqual(0);
    expect(bottomIdx).toBeGreaterThan(leftIdx);

    const bottomBoard = block('#board\\[data-panel-mode="bottom"\\]');
    expect(bottomBoard).toMatch(/flex-direction:\s*column/);

    const bottomDial = block('#board\\[data-panel-mode="bottom"\\]\\s+#dial');
    expect(bottomDial).toMatch(/flex:\s*1\s+1\s+0/);
    expect(bottomDial).toMatch(/min-height:\s*0/);
    expect(bottomDial).toMatch(/width:\s*100%/);
    expect(bottomDial).toMatch(/padding:\s*var\(--label-frame\)\s+0\s+0/);

    const bottomPanel = block('#board\\[data-panel-mode="bottom"\\]\\s+#panel');
    expect(bottomPanel).toMatch(/width:\s*100%/);
    expect(bottomPanel).toMatch(/height:\s*clamp\(/);
    expect(bottomPanel).toMatch(/margin-top:\s*var\(--label-frame\)/);
  });
});

describe("agendaPanel", () => {
  it("draws a card per event, in time order down the column", () => {
    const { element } = agendaPanel({
      events: [
        event("late", "Aftercare", 120, 180),
        event("now", "Assembly", -10, 35),
        event("next", "Lunch", 35, 85),
      ],
      time: NOW,
    });

    expect(cardIds(element)).toEqual(["now", "next", "late"]);
    expect(rect(element, "now").y).toBeLessThan(rect(element, "next").y);
    expect(rect(element, "next").y).toBeLessThan(rect(element, "late").y);
  });

  it("sets the body size ADR 0009 costed, under its real attribute name", () => {
    const { element } = agendaPanel({ events: [event("a", "Yoga", 0, 22)], time: NOW });
    const text = element.querySelector('[data-testid="agenda-card-text-a-0"]');

    expect(text?.getAttribute("font-size")).toBe(String(PANEL_CARD_FONT_SIZE));
    expect(text?.textContent).toBe("Yoga");
  });

  it("shows unconditional 12h time range with superscript A/P and duration on a separate 14.8803u line in narrow mode", () => {
    const { element } = agendaPanel({ events: [event("a", "Yoga", 0, 22)], time: NOW });
    const timeLine = element.querySelector('[data-testid="agenda-card-text-a-1"]');
    const durLine = element.querySelector('[data-testid="agenda-card-text-a-2"]');
    const tspans = timeLine ? [...timeLine.querySelectorAll("tspan")] : [];

    expect(timeLine?.textContent).toBe("9:00–9:22A");
    expect(tspans).toHaveLength(2);
    expect(tspans[1].getAttribute("font-size")).toBe(
      String(roundCoord(PANEL_CARD_FONT_SIZE * SUPERSCRIPT_SCALE))
    );
    expect(tspans[1].getAttribute("font-weight")).toBe("600");
    expect(durLine?.textContent).toBe("22m left");
    expect(durLine?.getAttribute("font-size")).toBe(String(DURATION_MIN_FONT_SIZE));
  });

  it("keeps the unconditional time line when durations are off (#178 × #169)", () => {
    const { element } = agendaPanel({
      events: [event("a", "Yoga", 0, 22)],
      time: NOW,
      showDurations: false,
    });

    expect(element.querySelector('[data-testid="agenda-card-text-a-0"]')?.textContent).toBe("Yoga");
    expect(element.querySelector('[data-testid="agenda-card-text-a-1"]')?.textContent).toBe("9:00–9:22A");
    expect(element.querySelector('[data-testid="agenda-card-text-a-2"]')).toBeNull();
  });

  it("drops the time line but keeps the duration when digital times are off (#241)", () => {
    const { element } = agendaPanel({
      events: [event("a", "Yoga", 0, 22)],
      time: NOW,
      showDigitalTimes: false,
    });

    expect(element.querySelector('[data-testid="agenda-card-text-a-0"]')?.textContent).toBe("Yoga");
    expect(element.querySelector('[data-testid="agenda-card-text-a-1"]')?.textContent).toBe("22m left");
    expect(element.querySelector('[data-testid="agenda-card-text-a-2"]')).toBeNull();
    expect(element.textContent).not.toMatch(/9:00/);
  });

  it("draws title-only cards, with the progress bar, when times and durations are both off (#241)", () => {
    const events = [event("live", "Yoga", -10, 40), event("next", "Lunch", 150, 195)];
    const full = agendaPanel({ events, time: NOW });
    const bare = agendaPanel({ events, time: NOW, showDigitalTimes: false, showDurations: false });

    expect(bare.element.querySelector('[data-testid="agenda-card-text-live-0"]')?.textContent).toBe("Yoga");
    expect(bare.element.querySelector('[data-testid="agenda-card-text-live-1"]')).toBeNull();
    expect(bare.element.querySelector('[data-testid="agenda-card-text-next-1"]')).toBeNull();
    // The playhead is not a duration, so the active card still carries its bar.
    expect(bare.element.querySelector('[data-testid="agenda-card-progress-fill-live"]')).not.toBeNull();
    // Shorter cards: the whole point is that more of them fit a column.
    expect(rect(bare.element, "live").height).toBeLessThan(rect(full.element, "live").height);
  });

  it("renders 24h time ranges without superscripts when timeFormat is 24h", () => {
    const { element } = agendaPanel({
      events: [event("a", "Lunch", 150, 195)],
      time: NOW,
      timeFormat: "24h",
      mode: "wide",
    });
    const trailing = element.querySelector('[data-testid="agenda-card-text-a-1"]');
    const tspans = trailing ? [...trailing.querySelectorAll("tspan")] : [];

    expect(trailing?.textContent).toBe("11:30–12:15 45 min");
    expect(tspans).toHaveLength(2);
    expect(tspans[0].textContent).toBe("11:30–12:15");
    expect(tspans[0].getAttribute("font-weight")).toBeNull();
    expect(tspans[1].textContent).toBe(" 45 min");
    expect(tspans[1].getAttribute("font-size")).toBe(String(DURATION_MIN_FONT_SIZE));
  });

  it("switches dynamically between narrow (183u) and wide (252u) via setMode", () => {
    const panel = agendaPanel({
      events: [event("noon", "Lunch", 150, 195)],
      time: NOW,
      mode: "narrow",
    });

    expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 ${PANEL_NARROW_WIDTH_UNITS} ${PANEL_VIEWBOX_HEIGHT}`);
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-1"]')?.textContent).toBe("11:30A–12:15P");
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-2"]')?.textContent).toBe("45 min");

    panel.setMode("wide");
    expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 ${PANEL_WIDE_WIDTH_UNITS} ${PANEL_VIEWBOX_HEIGHT}`);
    expect(timedSvg(panel.element).getAttribute("width")).toBe(String(PANEL_WIDE_WIDTH_UNITS));
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-1"]')?.textContent).toBe("11:30A–12:15P 45 min");
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-2"]')).toBeNull();

    // Same-mode call is a DOM no-op (keeps the existing card node).
    const wideRect = panel.element.querySelector('[data-testid="agenda-card-rect-noon"]');
    panel.setMode("wide");
    expect(panel.element.querySelector('[data-testid="agenda-card-rect-noon"]')).toBe(wideRect);

    // Reverting wide -> narrow restores 183u viewBox and separate lines.
    panel.setMode("narrow");
    expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 ${PANEL_NARROW_WIDTH_UNITS} ${PANEL_VIEWBOX_HEIGHT}`);
    expect(timedSvg(panel.element).getAttribute("width")).toBe(String(PANEL_NARROW_WIDTH_UNITS));
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-1"]')?.textContent).toBe("11:30A–12:15P");
    expect(panel.element.querySelector('[data-testid="agenda-card-text-noon-2"]')?.textContent).toBe("45 min");
  });

  /**
   * The rendered cards, borders included. `planAgendaCards` is asserted on the same property in node;
   * this is the check that the renderer passes the real stroke through rather than the default, so the
   * inset matches the border the card actually draws.
   */
  it("lays out every card cleanly inside the tall scrollable SVG without clipping (#268 E1)", () => {
    const events = Array.from({ length: 9 }, (_unused, index) =>
      event(`e${index}`, `Parent Teacher Conference Planning Committee ${index}`, index * 60, index * 60 + 45)
    );
    const { element } = agendaPanel({ events, time: NOW });
    const svgEl = timedSvg(element);
    const totalHeight = Number(svgEl.getAttribute("height"));
    const half = cardStrokeWidth(PANEL_CARD_FONT_SIZE) / 2;
    const ids = cardIds(element);

    expect(ids).toHaveLength(9);
    expect(totalHeight).toBeGreaterThan(PANEL_VIEWBOX_HEIGHT);
    for (const id of ids) {
      const box = rect(element, id);
      expect(box.y - half).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height + half).toBeLessThanOrEqual(totalHeight);
      expect(box.width).toBe(PANEL_VIEWBOX_WIDTH - cardStrokeWidth(PANEL_CARD_FONT_SIZE));
    }
  });

  it("draws nothing at all with no events", () => {
    const { element } = agendaPanel({ events: [], time: NOW });
    expect(cardIds(element)).toEqual([]);
  });

  /**
   * `namedIds` is what the dial suppresses floating labels against (#172), so it has to be **what
   * the column is actually showing** rather than what it was asked to show. The two differ whenever
   * the panel overflows, which is the common case: the column holds six three-line cards and the
   * fixture routinely hands it more.
   *
   * Asserted against the rendered card ids rather than against the input, because a set derived from
   * the events would suppress the label of an event whose card was dropped for want of room — naming
   * it nowhere, which is #146's defect.
   */
  describe("the ids the column is naming", () => {
    it("reports all laid-out cards in the tall unmeasured scrollport", () => {
      const events = Array.from({ length: 9 }, (_unused, index) =>
        event(
          `e${index}`,
          `Parent Teacher Conference Planning Committee ${index}`,
          index * 60,
          index * 60 + 45
        )
      );
      const panel = agendaPanel({ events, time: NOW });

      expect(cardIds(panel.element)).toHaveLength(events.length);
      expect([...panel.namedIds()].sort()).toEqual([...cardIds(panel.element)].sort());
    });

    it("is empty before any event arrives", () => {
      expect(agendaPanel({ events: [], time: NOW }).namedIds().size).toBe(0);
    });

    it("follows a new event set", () => {
      const panel = agendaPanel({ events: [], time: NOW });
      panel.setEvents([event("a", "Yoga", 0, 22)]);

      expect([...panel.namedIds()]).toEqual(["a"]);
    });

    /**
     * The set is read on the dial's schedule, not the panel's, so a caller holds it across ticks.
     * Handing out the panel's own set would let the dial mutate what the column believes it is
     * showing — and the failure would be a label suppressed against a name nothing is drawing.
     */
    it("hands out a copy rather than its own set", () => {
      const panel = agendaPanel({ events: [event("a", "Yoga", 0, 22)], time: NOW });
      panel.namedIds().add("not-a-card");

      expect([...panel.namedIds()]).toEqual(["a"]);
    });

    it("exposes cardAnchors matching rendered card rects and updates on mode/time/event changes", () => {
      const panel = agendaPanel({
        events: [event("first", "Assembly", 0, 30), event("second", "Lunch", 35, 85)],
        time: NOW,
        mode: "narrow",
      });

      const anchors = panel.cardAnchors();
      expect([...anchors.keys()]).toEqual(["first", "second"]);
      for (const id of ["first", "second"]) {
        const rendered = rect(panel.element, id);
        const anchor = anchors.get(id)!;
        expect(anchor.y).toBeCloseTo(rendered.y, 4);
        expect(anchor.width).toBeCloseTo(rendered.width, 4);
        expect(anchor.height).toBeCloseTo(rendered.height, 4);
        expect(anchor.x).toBeCloseTo(PANEL_CARD_STROKE / 2, 4);
      }

      // Copy semantics: mutating returned map/box does not alter internal anchors.
      anchors.get("first")!.y = 999;
      expect(panel.cardAnchors().get("first")!.y).not.toBe(999);

      // Mode switch updates card widths and heights in cardAnchors().
      panel.setMode("wide");
      expect(panel.cardAnchors().get("first")!.width).toBe(PANEL_WIDE_WIDTH_UNITS - PANEL_CARD_STROKE);
    });
  });

  /**
   * The panel's rebuild trigger is the card set, not the calendar minute the arcs use. An event that
   * ended at 14:00:12 must not leave a card up for the rest of the minute — a card is either in the
   * column or it is not, so there is no intermediate state a coarser grain would be showing.
   */
  it("drops a card the second its event ends", () => {
    const panel = agendaPanel({
      events: [event("ending", "Assembly", -45, 0.2), event("next", "Lunch", 0.2, 55)],
      time: NOW,
    });

    expect(cardIds(panel.element)).toEqual(["ending", "next"]);

    panel.setTime(new Date(NOW.getTime() + 13_000));
    expect(cardIds(panel.element)).toEqual(["next"]);
  });

  it("moves the remaining cards up when one ahead of them ends", () => {
    const panel = agendaPanel({
      events: [event("ending", "Assembly", -45, 0.2), event("next", "Lunch", 0.2, 55)],
      time: NOW,
    });
    const before = rect(panel.element, "next").y;

    panel.setTime(new Date(NOW.getTime() + 13_000));
    expect(rect(panel.element, "next").y).toBeLessThan(before);
    expect(rect(panel.element, "next").y).toBe(PANEL_CARD_STROKE / 2);
  });

  /**
   * The key only knows identity, so a title edited on the calendar keeps the same ids. Rebuilding
   * through the key would leave the old text on screen until the card set happened to change.
   */
  it("redraws on a new event set even when the ids are unchanged", () => {
    const panel = agendaPanel({ events: [event("a", "Yoga", 0, 22)], time: NOW });
    expect(panel.element.querySelector('[data-testid="agenda-card-text-a-0"]')?.textContent).toBe("Yoga");

    panel.setEvents([event("a", "Pilates", 0, 22)]);
    expect(panel.element.querySelector('[data-testid="agenda-card-text-a-0"]')?.textContent).toBe("Pilates");
  });

  /** A tick between fetches must not lay the column out at the instant the page loaded. */
  it("lays a new event set out at the time the panel is showing, not at load", () => {
    const panel = agendaPanel({ events: [], time: NOW });

    panel.setTime(new Date(NOW.getTime() + 60 * 60_000));
    panel.setEvents([event("past", "Over", 0, 30), event("live", "On", 55, 95)]);

    expect(cardIds(panel.element)).toEqual(["live"]);
  });

  it("does not rebuild the DOM on a tick that changes no card", () => {
    const panel = agendaPanel({ events: [event("a", "Yoga", 0, 220)], time: NOW });
    const first = panel.element.querySelector('[data-testid="agenda-card-rect-a"]');

    panel.setTime(new Date(NOW.getTime() + 1_000));
    expect(panel.element.querySelector('[data-testid="agenda-card-rect-a"]')).toBe(first);
  });

  it("renders cards on the dark-mode flush-left swatch surface with left-aligned text (#176, #161)", () => {
    const { element } = agendaPanel({
      events: [event("dark", "\u26AB Assembly", 0, 45)],
      time: NOW,
    });
    const base = element.querySelector('[data-testid="agenda-card-rect-dark"]');
    const wash = element.querySelector('[data-testid="agenda-card-wash-dark"]');
    const swatch = element.querySelector('[data-testid="agenda-card-swatch-dark"]');
    const seam = element.querySelector('[data-testid="agenda-card-swatch-seam-dark"]');
    const border = element.querySelector('[data-testid="agenda-card-border-dark"]');
    const text = element.querySelector('[data-testid="agenda-card-text-dark-0"]');

    expect(base?.getAttribute("fill")).toBe(BAND_BACKGROUND);
    expect(wash?.getAttribute("fill")).toBe(arcFillColor("#1F2937"));
    expect(Number(wash?.getAttribute("fill-opacity"))).toBe(ARC_FILL_OPACITY);
    expect(swatch?.tagName.toLowerCase()).toBe("path");
    expect(swatch?.getAttribute("fill")).toBe(arcOutlineColor("#1F2937"));
    expect(seam?.tagName.toLowerCase()).toBe("line");
    expect(border?.getAttribute("stroke")).toBe(arcOutlineColor("#1F2937"));
    expect(Number(border?.getAttribute("stroke-opacity"))).toBe(1);
    expect(text?.getAttribute("text-anchor")).toBe("start");
    expect(Number(text?.getAttribute("x"))).toBeCloseTo(
      Number(base?.getAttribute("x")) + SWATCH_WIDTH + SWATCH_GAP,
      4
    );
  });

  describe("all-day top band (#170)", () => {
    function allDay(id: string, title: string, dayOffset = 0): ClockEventInput {
      const start = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + dayOffset, 0, 0, 0);
      const end = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + dayOffset + 1, 0, 0, 0);
      return {
        id,
        title,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        isAllDay: true,
        fallbackColor: "#3b82f6",
      };
    }

    it("keeps ALL_DAY_PILL_PADDING and ALL_DAY_PILL_STROKE synced with event-card", () => {
      expect(ALL_DAY_PILL_PADDING).toEqual({ x: RECT_PADDING_X, y: RECT_PADDING_Y });
      expect(ALL_DAY_PILL_STROKE).toBe(cardStrokeWidth(ALL_DAY_FONT_SIZE));
    });

    it("renders zero all-day nodes and starts timed cards at the top when no all-day event is active", () => {
      const panel = agendaPanel({
        events: [allDay("tomorrow", "🟣 Tomorrow", 1), event("timed", "Assembly", 0, 30)],
        time: NOW,
      });

      const allDayLayer = panel.element.querySelector('[data-testid="agenda-allday-layer"]');
      expect(allDayLayer).not.toBeNull();
      expect(allDayLayer?.children).toHaveLength(0);
      expect(rect(panel.element, "timed").y).toBe(PANEL_CARD_STROKE / 2);
    });

    it("renders sticky all-day pills in their own non-scrolling header without shifting timed card Y (#268 A1)", () => {
      const panel = agendaPanel({
        events: [
          allDay("allday-1", "🟣 🏫 Spirit Day"),
          event("first", "Assembly", 0, 30),
          event("second", "Lunch", 35, 85),
        ],
        time: NOW,
        mode: "wide",
      });

      const sticky = stickyAllDay(panel.element);
      expect(sticky.hidden).toBe(false);
      expect(sticky.querySelector('[data-testid="agenda-allday-svg"]')).not.toBeNull();
      expect(Array.from(timedSvg(panel.element).children).map((c) => c.getAttribute("data-testid"))).toEqual([
        "agenda-cards-layer",
        "agenda-concurrency-layer",
      ]);

      const pillRect = sticky.querySelector('[data-testid="agenda-allday-rect-allday-1"]');
      const pillBorder = sticky.querySelector('[data-testid="agenda-allday-border-allday-1"]');
      const pillText = sticky.querySelector('[data-testid="agenda-allday-text-allday-1-0"]');
      expect(pillRect?.getAttribute("fill")).toBe(BAND_BACKGROUND);
      expect(pillBorder?.getAttribute("stroke")).toBe(arcOutlineColor("#A855F7"));
      expect(pillBorder?.getAttribute("stroke-width")).toBe(String(cardStrokeWidth(ALL_DAY_FONT_SIZE)));
      expect(pillText?.textContent).toBe("🏫 Spirit Day");

      // Timed cards start cleanly at inset inside their own scrollport SVG.
      expect(rect(panel.element, "first").y).toBe(PANEL_CARD_STROKE / 2);
      expect(panel.cardAnchors().get("first")?.y).toBe(PANEL_CARD_STROKE / 2);
      expect(panel.namedIds()).toEqual(new Set(["first", "second"]));

      // Every timed card + border remains inside the tall timed SVG viewBox.
      const events = [
        allDay("allday-1", "🟣 🏫 Spirit Day"),
        ...Array.from({ length: 8 }, (_unused, index) =>
          event(`e${index}`, `Parent Teacher Conference Planning Committee ${index}`, index * 60, index * 60 + 45)
        ),
      ];
      const fullPanel = agendaPanel({ events, time: NOW, mode: "narrow" });
      const totalHeight = Number(timedSvg(fullPanel.element).getAttribute("height"));
      const half = cardStrokeWidth(PANEL_CARD_FONT_SIZE) / 2;
      expect(cardIds(fullPanel.element)).toHaveLength(8);
      for (const id of cardIds(fullPanel.element)) {
        const box = rect(fullPanel.element, id);
        expect(box.y - half).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height + half).toBeLessThanOrEqual(totalHeight);
      }
    });

    it("renders calm neutral +N more overflow badge when > 2 all-day events are active and repaints at midnight", () => {
      const panel = agendaPanel({
        events: [
          allDay("a1", "🟣 🏫 Spirit Day"),
          allDay("a2", "🟢 📚 Book Fair"),
          allDay("a3", "🔵 🧪 Science Assembly"),
          event("timed", "Assembly", 0, 24 * 60),
        ],
        time: NOW,
      });

      const badge = panel.element.querySelector('[data-testid="agenda-allday-overflow"]');
      const badgeText = panel.element.querySelector('[data-testid="agenda-allday-overflow-text"]');
      expect(badge).not.toBeNull();
      expect(badge?.getAttribute("fill")).toBe("var(--card)");
      expect(badge?.getAttribute("stroke")).toBe("var(--border)");
      expect(badge?.getAttribute("stroke-width")).toBe(String(ALL_DAY_PILL_STROKE));
      expect(badgeText?.textContent).toBe("+2 more");

      // Crossing into tomorrow drops today's all-day events and shifts timed cards back to top.
      const tomorrow = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1, 0, 0, 1);
      panel.setTime(tomorrow);
      expect(panel.element.querySelector('[data-testid="agenda-allday-overflow"]')).toBeNull();
      expect(rect(panel.element, "timed").y).toBe(PANEL_CARD_STROKE / 2);
      expect(panel.cardAnchors().get("timed")?.y).toBe(PANEL_CARD_STROKE / 2);
    });
  });

  describe("playhead progress bar, gap cards, concurrency spine, and modes (#40, #41)", () => {
    it("renders 5u white right-anchored progress bar on active cards and updates live on setTime", () => {
      const panel = agendaPanel({
        events: [event("active", "Yoga", -10, 10)],
        time: NOW,
        mode: "wide",
      });

      const fill = panel.element.querySelector('[data-testid="agenda-card-progress-fill-active"]');
      const track = panel.element.querySelector('[data-testid="agenda-card-progress-track-active"]');
      const cardRect = rect(panel.element, "active");
      expect(track).not.toBeNull();
      expect(fill).not.toBeNull();
      expect(fill?.getAttribute("fill")).toBe(PROGRESS_BAR_FILL);
      expect(Number(fill?.getAttribute("height"))).toBe(PROGRESS_BAR_HEIGHT);
      expect(Number(fill?.getAttribute("width"))).toBeCloseTo(cardRect.width * 0.5, 2);
      expect(Number(fill?.getAttribute("x")) + Number(fill?.getAttribute("width"))).toBeCloseTo(
        cardRect.x + cardRect.width,
        2
      );
      expect(panel.element.querySelector('[data-testid="agenda-card-text-active-1"]')?.textContent).toContain("10m left");

      panel.setTime(new Date(NOW.getTime() + 5 * 60_000));
      const updatedFill = panel.element.querySelector('[data-testid="agenda-card-progress-fill-active"]');
      expect(Number(updatedFill?.getAttribute("width"))).toBeCloseTo(cardRect.width * 0.25, 2);
      expect(
        Number(updatedFill?.getAttribute("x")) + Number(updatedFill?.getAttribute("width"))
      ).toBeCloseTo(cardRect.x + cardRect.width, 2);
      expect(panel.element.querySelector('[data-testid="agenda-card-text-active-1"]')?.textContent).toContain("5m left");
    });

    it("prepends Now · Free gap card in scrolling mode and excludes it from namedIds & cardAnchors", () => {
      const panel = agendaPanel({
        events: [event("prev", "Morning", -45, -15), event("next", "Yoga", 15, 60)],
        time: NOW,
        mode: "wide",
      });

      expect(cardIds(panel.element)).toEqual([EVENT_GAP_CARD_ID, "next"]);
      expect(panel.element.querySelector('[data-testid="agenda-card-text-__event-gap__-0"]')?.textContent).toBe("Now \u00b7 Free");
      expect(panel.element.querySelector('[data-testid="agenda-card-text-__event-gap__-1"]')?.textContent).toBe("15 min until next");
      const gapFill = panel.element.querySelector('[data-testid="agenda-card-progress-fill-__event-gap__"]');
      expect(gapFill?.getAttribute("fill")).toBe(PROGRESS_BAR_FILL);
      expect(panel.namedIds()).toEqual(new Set(["next"]));
      expect([...panel.cardAnchors().keys()]).toEqual(["next"]);

      panel.setAgendaMode("day");
      expect(cardIds(panel.element)).toEqual(["prev", "next"]);
    });

    it("draws and mirrors the G1 concurrency spine toward the clock face and updates cardAnchors", () => {
      const panel = agendaPanel({
        events: [
          event("c1", "Game Time", 0, 60),
          event("c2", "Deadline", 15, 45),
          event("solo", "Lunch", 90, 120),
        ],
        time: NOW,
        mode: "narrow",
        agendaSide: "right",
      });

      const spineRight = panel.element.querySelector('[data-testid="agenda-concurrency-spine-0"]');
      expect(spineRight).not.toBeNull();
      expect(spineRight?.getAttribute("d")).toMatch(/^M 6\.5 /);
      const inset = PANEL_CARD_STROKE / 2;
      const fullWidth = PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE;
      expect(panel.cardAnchors().get("c1")?.x).toBeCloseTo(inset + PANEL_SPINE_GUTTER, 4);
      expect(panel.cardAnchors().get("c1")?.width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
      expect(panel.cardAnchors().get("c1")?.panelWidth).toBe(PANEL_NARROW_WIDTH_UNITS);
      expect(panel.cardAnchors().get("solo")?.x).toBe(inset);
      expect(panel.cardAnchors().get("solo")?.width).toBeCloseTo(fullWidth, 4);

      panel.setAgendaSide("left");
      const spineLeft = panel.element.querySelector('[data-testid="agenda-concurrency-spine-0"]');
      expect(spineLeft?.getAttribute("d")).toMatch(new RegExp(`^M ${PANEL_NARROW_WIDTH_UNITS - 6.5} `));
      expect(panel.cardAnchors().get("c1")?.x).toBe(inset);
      expect(panel.cardAnchors().get("c1")?.width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
    });

    it("dims elapsed cards at opacity=0.55 with data-elapsed=true in day mode", () => {
      const panel = agendaPanel({
        events: [
          event("past", "Breakfast", -120, -60),
          event("live", "Assembly", -10, 20),
          event("later", "Lunch", 60, 100),
        ],
        time: NOW,
        agendaMode: "day",
      });

      const pastGroup = panel.element.querySelector('[data-testid="agenda-card-group-past"]');
      const liveGroup = panel.element.querySelector('[data-testid="agenda-card-group-live"]');
      expect(pastGroup?.getAttribute("data-elapsed")).toBe("true");
      expect(pastGroup?.getAttribute("opacity")).toBe("0.55");
      expect(liveGroup?.getAttribute("data-elapsed")).toBeNull();
      expect(liveGroup?.getAttribute("opacity")).toBeNull();
      expect(panel.element.querySelector('[data-testid="agenda-card-progress-fill-live"]')).not.toBeNull();
    });

    it("renders calm All done for today empty-day state centered below active all-day pills", () => {
      const allDayStart = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), 0, 0, 0).toISOString();
      const allDayEnd = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1, 0, 0, 0).toISOString();
      const panel = agendaPanel({
        events: [{ id: "ad1", title: "🟣 Spirit Day", startDate: allDayStart, endDate: allDayEnd, isAllDay: true, fallbackColor: "#3b82f6" }],
        time: NOW,
        agendaMode: "scrolling",
      });

      const empty = panel.element.querySelector('[data-testid="agenda-empty-state"]');
      expect(empty?.textContent).toBe("All done for today");
      expect(stickyAllDay(panel.element).hidden).toBe(false);
      expect(Number(empty?.getAttribute("y"))).toBe(PANEL_VIEWBOX_HEIGHT / 2);

      panel.setAgendaMode("day");
      expect(panel.element.querySelector('[data-testid="agenda-empty-state"]')?.textContent).toBe("All done for today");

      const barePanel = agendaPanel({ events: [], time: NOW, agendaMode: "scrolling" });
      const bareEmpty = barePanel.element.querySelector('[data-testid="agenda-empty-state"]');
      expect(bareEmpty?.textContent).toBe("All done for today");
      expect(Number(bareEmpty?.getAttribute("y"))).toBe(PANEL_VIEWBOX_HEIGHT / 2);
    });

    it("animates surviving cards and concurrent spine upward via translateY, cancels stale rAF, and skips under reduced motion", () => {
      const rafCallbacks: Map<number, FrameRequestCallback> = new Map();
      let nextRafId = 1;
      const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      });
      const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
        rafCallbacks.delete(id);
      });
      const originalMatchMedia = window.matchMedia;
      let reduced = false;
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: vi.fn().mockImplementation(() => ({ matches: reduced } as MediaQueryList)),
      });

      try {
        const panel = agendaPanel({
          events: [
            event("ending-1", "Assembly 1", -45, 0.2),
            event("ending-2", "Assembly 2", -30, 1.2),
            event("next-a", "Lunch A", -10, 55),
            event("next-b", "Lunch B", 10, 40),
          ],
          time: NOW,
        });
        const beforeY = rect(panel.element, "next-a").y;

        panel.setTime(new Date(NOW.getTime() + 13_000));
        const afterY = rect(panel.element, "next-a").y;
        const delta = roundCoord(beforeY - afterY);
        const nextGroup = panel.element.querySelector('[data-testid="agenda-card-group-next-a"]') as SVGGElement;
        const spine = panel.element.querySelector('[data-testid="agenda-concurrency-spine-0"]') as SVGPathElement;
        expect(nextGroup.style.transform).toBe(`translateY(${delta}px)`);
        expect(spine.style.transform).toBe(`translateY(${delta}px)`);
        expect(rafCallbacks.size).toBe(1);

        // Rapid second upward advance cancels pending rAF #1 and schedules rAF #2.
        panel.setTime(new Date(NOW.getTime() + 73_000));
        expect(cancelSpy).toHaveBeenCalledWith(1);
        expect(rafCallbacks.size).toBe(1);
        const pendingCb = [...rafCallbacks.values()][0];
        pendingCb(16);
        const currentGroup = panel.element.querySelector('[data-testid="agenda-card-group-next-a"]') as SVGGElement;
        const currentSpine = panel.element.querySelector('[data-testid="agenda-concurrency-spine-0"]') as SVGPathElement;
        expect(currentGroup.style.transform).toBe("translateY(0)");
        expect(currentSpine.style.transform).toBe("translateY(0)");

        // With prefers-reduced-motion: reduce, no translateY / rAF animation is scheduled.
        const rafCountBefore = nextRafId;
        reduced = true;
        const panelReduced = agendaPanel({
          events: [event("ending", "Assembly", -45, 0.2), event("next", "Lunch", 0.2, 55)],
          time: NOW,
        });
      panelReduced.setTime(new Date(NOW.getTime() + 13_000));
      const reducedGroup = panelReduced.element.querySelector('[data-testid="agenda-card-group-next"]') as SVGGElement;
      expect(reducedGroup.style.transform).toBe("");
      expect(nextRafId).toBe(rafCountBefore);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });
});

  describe("bottom horizontal strip mode (#171)", () => {
    it("uses 124u viewBox height, orders cards L->R by nearest end time, and returns empty cardAnchors", () => {
      const panel = agendaPanel({
        events: [
          event("later-end", "Staff Debrief", 60, 90),
          event("earlier-end", "Soccer", 62, 86),
          event("active", "Tidy Up", -30, 14),
        ],
        time: NOW,
        mode: "bottom",
        bottomWidth: 1015,
      });

      expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 1015 ${PANEL_BOTTOM_HEIGHT_UNITS}`);
      expect(cardIds(panel.element)).toEqual(["active", "earlier-end", "later-end"]);
      expect(rect(panel.element, "active").x).toBeLessThan(rect(panel.element, "earlier-end").x);
      expect(rect(panel.element, "earlier-end").x).toBeLessThan(rect(panel.element, "later-end").x);
      expect(panel.cardAnchors().size).toBe(0);
      expect(panel.namedIds()).toEqual(new Set(["active", "earlier-end", "later-end"]));
      expect(
        panel.element.querySelector('[data-testid="agenda-concurrency-layer"]')?.children
      ).toHaveLength(0);
      expect(
        panel.element.querySelector('[data-testid="agenda-card-progress-fill-active"]')?.getAttribute("fill")
      ).toBe(PROGRESS_BAR_FILL);
      expect(
        panel.element.querySelector('[data-testid="agenda-card-swatch-active"]')?.tagName.toLowerCase()
      ).toBe("path");
      expect(
        panel.element.querySelector('[data-testid="agenda-card-swatch-seam-active"]')?.tagName.toLowerCase()
      ).toBe("line");
    });

    it("places Now · Free gap card first on the left with 5u white bottom progress bar", () => {
      const panel = agendaPanel({
        events: [event("prev", "Morning", -45, -15), event("next", "Lunch", 15, 60)],
        time: NOW,
        mode: "bottom",
        bottomWidth: 900,
      });

      expect(cardIds(panel.element)).toEqual([EVENT_GAP_CARD_ID, "next"]);
      expect(rect(panel.element, EVENT_GAP_CARD_ID).x).toBeLessThan(rect(panel.element, "next").x);
      expect(
        panel.element
          .querySelector('[data-testid="agenda-card-progress-fill-__event-gap__"]')
          ?.getAttribute("fill")
      ).toBe(PROGRESS_BAR_FILL);
      expect(panel.cardAnchors().size).toBe(0);
    });

    it("places compact all-day pills in the sticky left slot without colliding with timed cards (#268 A1)", () => {
      const allDayStart = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), 0, 0, 0).toISOString();
      const allDayEnd = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1, 0, 0, 0).toISOString();
      const panel = agendaPanel({
        events: [
          {
            id: "ad1",
            title: "🟣 🏫 Spirit Day",
            startDate: allDayStart,
            endDate: allDayEnd,
            isAllDay: true,
            fallbackColor: "#3b82f6",
          },
          event("timed-1", "Assembly", 0, 45),
          event("timed-2", "Lunch", 60, 100),
        ],
        time: NOW,
        mode: "bottom",
        bottomWidth: 1015,
      });

      const sticky = stickyAllDay(panel.element);
      expect(sticky.hidden).toBe(false);
      const pill = sticky.querySelector('[data-testid="agenda-allday-rect-ad1"]');
      expect(pill).not.toBeNull();
      const pillRight = Number(pill?.getAttribute("x")) + Number(pill?.getAttribute("width"));
      expect(pillRight).toBeLessThanOrEqual(PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS);
      expect(rect(panel.element, "timed-1").x).toBe(PANEL_CARD_STROKE / 2);
      expect(timedSvg(panel.element).querySelector('[data-testid="agenda-allday-rect-ad1"]')).toBeNull();
    });

    it("honors showDigitalTimes, showDurations, timeFormat, agendaMode, and dynamic setMode", () => {
      const panel = agendaPanel({
        events: [
          event("past", "Breakfast", -120, -60),
          event("live", "Assembly", 0, 45),
        ],
        time: NOW,
        mode: "bottom",
        showDigitalTimes: false,
        showDurations: true,
        timeFormat: "24h",
        agendaMode: "day",
      });

      expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(
        `0 0 ${PANEL_BOTTOM_DEFAULT_WIDTH_UNITS} ${PANEL_BOTTOM_HEIGHT_UNITS}`
      );
      const pastGroup = panel.element.querySelector('[data-testid="agenda-card-group-past"]');
      expect(pastGroup?.getAttribute("data-elapsed")).toBe("true");
      expect(pastGroup?.getAttribute("opacity")).toBe("0.55");
      expect(panel.element.querySelector('[data-testid="agenda-card-text-live-1"]')?.textContent).toBe("45m left");
      expect(panel.element.textContent).not.toMatch(/9:00/);

      panel.setMode("narrow");
      expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 ${PANEL_NARROW_WIDTH_UNITS} ${PANEL_VIEWBOX_HEIGHT}`);
      expect(panel.cardAnchors().size).toBe(2);

      panel.setMode("bottom", 980);
      expect(timedSvg(panel.element).getAttribute("viewBox")).toBe(`0 0 980 ${PANEL_BOTTOM_HEIGHT_UNITS}`);
      expect(panel.cardAnchors().size).toBe(0);
    });

    it("updates showDurations, showDigitalTimes, and timeFormat live via setters (#275)", () => {
      const panel = agendaPanel({
        events: [event("live", "Assembly", 0, 45)],
        time: NOW,
        mode: "wide",
        showDurations: true,
        showDigitalTimes: true,
        timeFormat: "12h",
      });

      const subtitle = () =>
        panel.element.querySelector('[data-testid="agenda-card-text-live-1"]')?.textContent ?? "";

      expect(subtitle()).toContain("45m left");
      expect(subtitle()).toContain("9:00");

      panel.setTimeFormat("24h");
      expect(subtitle()).toContain("09:00");
      expect(subtitle()).toContain("45m left");

      panel.setShowDigitalTimes(false);
      expect(subtitle()).not.toContain("09:00");
      expect(subtitle()).toContain("45m left");

      panel.setShowDurations(false);
      expect(panel.element.querySelector('[data-testid="agenda-card-text-live-1"]')).toBeNull();

      panel.setShowDigitalTimes(true);
      expect(subtitle()).toContain("09:00");
      expect(subtitle()).not.toContain("45m");
    });
  });

  describe("scrollport, R1 idle return, and L1 viewport gating (#268)", () => {
    it("exports locked R1 constants (60 s idle, 16 px pill threshold)", () => {
      expect(AGENDA_SCROLL_IDLE_TIMEOUT_MS).toBe(60_000);
      expect(AGENDA_SCROLL_SHOW_PILL_PX).toBe(16);
    });

    it("shows ↑ Back to now pill past 16px, returns on click or 60s idle, and resets idle timer on activity", () => {
      vi.useFakeTimers();
      const scrollToCalls: ScrollToOptions[] = [];
      const onScroll = vi.fn();
      const events = Array.from({ length: 10 }, (_unused, i) =>
        event(`e${i}`, `Workshop ${i}`, i * 60, i * 60 + 45)
      );
      const panel = agendaPanel({ events, time: NOW, mode: "wide", onScroll });
      const sp = scrollportOf(panel.element);
      const pill = panel.element.querySelector('[data-testid="agenda-jump-now"]') as HTMLButtonElement;

      Object.defineProperty(sp, "clientHeight", { value: 400, configurable: true });
      Object.defineProperty(sp, "scrollHeight", { value: 900, configurable: true });
      (sp as unknown as { scrollTo: (opts: ScrollToOptions) => void }).scrollTo = (opts) => {
        scrollToCalls.push(opts);
        sp.scrollTop = opts.top ?? 0;
      };

      expect(pill.hidden).toBe(true);
      expect(pill.textContent).toBe("↑ Back to now");

      sp.scrollTop = 16;
      sp.dispatchEvent(new Event("scroll"));
      expect(pill.hidden).toBe(true);

      sp.scrollTop = 120;
      sp.dispatchEvent(new Event("scroll"));
      expect(pill.hidden).toBe(false);

      // User activity at 40s resets the 60s idle timer.
      vi.advanceTimersByTime(40_000);
      panel.element.dispatchEvent(new Event("pointerdown"));
      vi.advanceTimersByTime(30_000);
      expect(scrollToCalls).toHaveLength(0);

      // After 60s of true inactivity, returns to rest.
      vi.advanceTimersByTime(30_000);
      expect(scrollToCalls).toHaveLength(1);
      expect(scrollToCalls[0]).toMatchObject({ top: 0 });
      expect(pill.hidden).toBe(true);

      // Clicking the pill also returns immediately.
      sp.scrollTop = 200;
      sp.dispatchEvent(new Event("scroll"));
      expect(pill.hidden).toBe(false);
      pill.click();
      expect(scrollToCalls).toHaveLength(2);
      expect(pill.hidden).toBe(true);

      // Bottom mode uses ← Now and horizontal scrollLeft.
      panel.setMode("bottom", 900);
      expect(pill.textContent).toBe("← Now");
      sp.scrollLeft = 50;
      sp.dispatchEvent(new Event("scroll"));
      expect(pill.hidden).toBe(false);
      pill.click();
      expect(scrollToCalls[2]).toMatchObject({ left: 0 });

      panel.destroy();
      vi.useRealTimers();
    });

    it("gates cardAnchors() and namedIds() by scrollport viewport midpoint when measurable and maps y relative to scrollTop (#268 L1)", () => {
      const events = Array.from({ length: 10 }, (_unused, i) =>
        event(`e${i}`, `Workshop ${i}`, i * 60, i * 60 + 45)
      );
      const panel = agendaPanel({ events, time: NOW, mode: "wide" });
      const sp = scrollportOf(panel.element);
      const svgEl = timedSvg(panel.element);

      // Unmeasurable jsdom returns every laid-out card unchanged.
      expect(panel.cardAnchors().size).toBe(10);
      expect(panel.namedIds().size).toBe(10);
      const rawE0 = panel.cardAnchors().get("e0")!;
      const rawE3 = panel.cardAnchors().get("e3")!;

      // Mock 1.0 px/unit so scrollTopUnits === scrollTop and viewportHeightUnits === 200.
      Object.defineProperty(sp, "clientHeight", { value: 200, configurable: true });
      Object.defineProperty(sp, "clientWidth", { value: PANEL_WIDE_WIDTH_UNITS, configurable: true });
      svgEl.getBoundingClientRect = () =>
        ({
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: PANEL_WIDE_WIDTH_UNITS,
          bottom: 800,
          width: PANEL_WIDE_WIDTH_UNITS,
          height: 800,
          toJSON: () => ({}),
        }) as DOMRect;

      sp.scrollTop = 0;
      expect(panel.cardAnchors().has("e0")).toBe(true);
      expect(panel.cardAnchors().get("e0")!.y).toBeCloseTo(rawE0.y, 4);
      expect(panel.cardAnchors().has("e9")).toBe(false);
      expect(panel.namedIds().has("e9")).toBe(false);

      // Scroll down so e0's midpoint is above 0 and e3's midpoint is inside [scrollTop, scrollTop+200].
      const targetScroll = roundCoord(rawE3.y - 20);
      sp.scrollTop = targetScroll;
      const scrolledAnchors = panel.cardAnchors();
      expect(scrolledAnchors.has("e0")).toBe(false);
      expect(scrolledAnchors.has("e3")).toBe(true);
      expect(scrolledAnchors.get("e3")!.y).toBeCloseTo(rawE3.y - targetScroll, 4);
      expect(panel.namedIds().has("e0")).toBe(false);
      expect(panel.namedIds().has("e3")).toBe(true);

      panel.destroy();
    });

    it("throttles onScroll callbacks via rAF and cancels pending timers/rAF in destroy()", () => {
      vi.useFakeTimers();
      const rafCallbacks: FrameRequestCallback[] = [];
      const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

      try {
        const onScroll = vi.fn();
        const panel = agendaPanel({
          events: [event("e0", "Yoga", 0, 60)],
          time: NOW,
          mode: "wide",
          onScroll,
        });
        const sp = scrollportOf(panel.element);
        sp.scrollTop = 40;
        sp.dispatchEvent(new Event("scroll"));
        sp.scrollTop = 80;
        sp.dispatchEvent(new Event("scroll"));

        expect(rafCallbacks).toHaveLength(1);
        expect(onScroll).not.toHaveBeenCalled();
        rafCallbacks[0](16);
        expect(onScroll).toHaveBeenCalledTimes(1);

        // Destroy cancels pending scroll rAF and idle timer.
        sp.scrollTop = 100;
        sp.dispatchEvent(new Event("scroll"));
        expect(rafCallbacks).toHaveLength(2);
        panel.destroy();
        expect(cancelSpy).toHaveBeenCalledWith(2);

        sp.dispatchEvent(new Event("scroll"));
        vi.advanceTimersByTime(AGENDA_SCROLL_IDLE_TIMEOUT_MS + 1_000);
        expect(onScroll).toHaveBeenCalledTimes(1);
      } finally {
        rafSpy.mockRestore();
        cancelSpy.mockRestore();
        vi.useRealTimers();
      }
    });
  });

  it("renders localized times (es superscript, zhHans 0.65x prefix) and durations via setLocale (#282)", () => {
    const start = new Date(2026, 7, 22, 11, 30, 0);
    const end = new Date(2026, 7, 22, 12, 15, 0);
    const panel = agendaPanel({
      events: [
        {
          id: "cross",
          title: "Lunch",
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          isAllDay: false,
          fallbackColor: "#2563eb",
        },
      ],
      time: new Date(2026, 7, 22, 9, 0, 0),
      mode: "narrow",
      timeFormat: "12h",
      locale: "zhHans",
    });

    const timeLine = () => panel.element.querySelector('[data-testid="agenda-card-text-cross-1"]');
    const durLine = () => panel.element.querySelector('[data-testid="agenda-card-text-cross-2"]');
    expect(timeLine()?.textContent).toBe("上午11:30–下午12:15");
    expect(durLine()?.textContent).toBe("45分钟");

    // Option E (#282): narrow zhHans cross-noon scales down cleanly while keeping 0.65x prefix ratio.
    const renderedTimeFs = Number(timeLine()?.getAttribute("font-size"));
    expect(renderedTimeFs).toBeLessThan(PANEL_CARD_FONT_SIZE);
    expect(renderedTimeFs).toBeGreaterThanOrEqual(PANEL_CARD_FONT_SIZE * 0.85 - 1e-3);

    const prefixSpans = Array.from(timeLine()?.querySelectorAll("tspan") ?? []).filter(
      (t) => t.textContent === "上午" || t.textContent === "下午"
    );
    expect(prefixSpans).toHaveLength(2);
    for (const span of prefixSpans) {
      expect(Number(span.getAttribute("font-size"))).toBeCloseTo(renderedTimeFs * 0.65, 3);
      expect(span.getAttribute("font-weight")).toBe("600");
      expect(span.getAttribute("dy")).toBeNull();
    }

    panel.setLocale("es");
    expect(Number(timeLine()?.getAttribute("font-size"))).toBe(PANEL_CARD_FONT_SIZE);
    const esSpans = Array.from(timeLine()?.querySelectorAll("tspan") ?? []).filter(
      (t) => t.textContent === "a" || t.textContent === "p"
    );
    expect(esSpans).toHaveLength(2);
    for (const span of esSpans) {
      expect(Number(span.getAttribute("font-size"))).toBeCloseTo(
        PANEL_CARD_FONT_SIZE * SUPERSCRIPT_SCALE,
        3
      );
      expect(span.getAttribute("font-weight")).toBe("600");
    }
    expect(durLine()?.textContent).toBe("45 min");

    panel.setTimeFormat("24h");
    expect(timeLine()?.textContent).toBe("11:30–12:15");
    expect(Number(timeLine()?.getAttribute("font-size"))).toBe(PANEL_CARD_FONT_SIZE);

    panel.destroy();
  });
});
