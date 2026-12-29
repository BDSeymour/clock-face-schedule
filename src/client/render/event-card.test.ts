import { describe, expect, it } from "vitest";
import styles from "../../../static/Styles.html?raw";
import {
  DURATION_MIN_FONT_SIZE,
  SUPERSCRIPT_SCALE,
  SWATCH_GAP,
  SWATCH_RESERVE,
  SWATCH_WIDTH,
  compositeOver,
  contrastRatio,
  readableTextColor,
  roundCoord,
  textWidth,
} from "../../shared/clock";
import {
  ARC_FILL_OPACITY,
  BAND_BACKGROUND,
  BAND_FOREGROUND,
  arcFillColor,
  arcOutlineColor,
} from "./event-arc";

function extractRootTokens(css: string): Record<string, string> {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rootBlock = /:root\s*\{([^}]*)\}/.exec(stripped)?.[1] ?? "";
  const tokens: Record<string, string> = {};
  for (const declaration of rootBlock.split(";")) {
    const match = /^\s*(--[a-z0-9-]+)\s*:\s*([^;\s]+)\s*$/i.exec(declaration);
    if (match) {
      tokens[match[1].toLowerCase()] = match[2].toLowerCase();
    }
  }
  return tokens;
}

const ROOT_TOKENS = extractRootTokens(styles);
import {
  PROGRESS_BAR_FILL,
  PROGRESS_BAR_HEIGHT,
  PROGRESS_BAR_TRACK_OPACITY,
  RECT_BORDER_OPACITY,
  RECT_CORNER_RADIUS,
  RECT_PADDING_X,
  SUPERSCRIPT_DY_RATIO,
  SWATCH_SEAM_OPACITY,
  SWATCH_SEAM_WIDTH,
  WASH_OPACITY,
  cardStrokeWidth,
  eventCardNodes,
} from "./event-card";

const GEOMETRY = { x: 10, y: 20, width: 120, height: 40 };

/** Every colour the dial can be handed: the nine dots, Google's eleven, and the fallback. */
const EVERY_COLOUR = [
  ["🔴 red-500", "#EF4444"],
  ["🟠 orange-500", "#F97316"],
  ["🟡 yellow-500", "#EAB308"],
  ["🟢 green-500", "#22C55E"],
  ["🔵 blue-500", "#3B82F6"],
  ["🟣 purple-500", "#A855F7"],
  ["⚫ gray-800", "#1F2937"],
  ["⚪ gray-100", "#F3F4F6"],
  ["🟤 amber-800", "#92400E"],
  ["Lavender", "#a4bdfc"],
  ["Sage", "#7ae7bf"],
  ["Grape", "#dbadff"],
  ["Flamingo", "#ff887c"],
  ["Banana", "#fbd75b"],
  ["Tangerine", "#ffb878"],
  ["Peacock", "#46d6db"],
  ["Graphite", "#e1e1e1"],
  ["Blueberry", "#5484ed"],
  ["Basil", "#51b749"],
  ["Tomato", "#dc2127"],
  ["the fallback", "#3b82f6"],
] as const;

function render(overrides: Partial<Parameters<typeof eventCardNodes>[0]> = {}) {
  const nodes = eventCardNodes({
    idPrefix: "agenda-card",
    id: "e1",
    ...GEOMETRY,
    color: "#22c55e",
    lines: ["Lunch"],
    fontSize: 14,
    ...overrides,
  });
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  group.append(...nodes);
  return group;
}

function part(group: Element, name: string): Element | null {
  return group.querySelector(`[data-testid="agenda-card-${name}-e1"]`);
}

function line(group: Element, index = 0): Element | null {
  return group.querySelector(`[data-testid="agenda-card-text-e1-${index}"]`);
}

function numbers(element: Element | null, ...names: string[]): number[] {
  return names.map((name) => Number(element?.getAttribute(name)));
}

describe("eventCardNodes", () => {
  it("draws the base, wash and border rects at the given geometry", () => {
    const group = render();
    const rect = part(group, "rect");

    expect(numbers(rect, "x", "y", "width", "height")).toEqual([
      GEOMETRY.x,
      GEOMETRY.y,
      GEOMETRY.width,
      GEOMETRY.height,
    ]);
  });

  it("defaults to dark-mode single-event surface matching painted arcs (#176, #161)", () => {
    const group = render({ color: "#1F2937" });
    const rect = part(group, "rect");
    const wash = part(group, "wash");
    const swatch = part(group, "swatch");
    const border = part(group, "border");
    const painted = compositeOver(BAND_BACKGROUND, arcFillColor("#1F2937"), ARC_FILL_OPACITY)!;

    expect(rect?.getAttribute("fill")).toBe(BAND_BACKGROUND);
    expect(wash?.getAttribute("fill")).toBe(arcFillColor("#1F2937"));
    expect(Number(wash?.getAttribute("fill-opacity"))).toBe(ARC_FILL_OPACITY);
    expect(swatch?.getAttribute("fill")).toBe(arcOutlineColor("#1F2937"));
    expect(border?.getAttribute("stroke")).toBe(arcOutlineColor("#1F2937"));
    expect(Number(border?.getAttribute("stroke-opacity"))).toBe(1);
    expect(Number(border?.getAttribute("stroke-width"))).toBeCloseTo(cardStrokeWidth(14), 4);
    expect(line(group)?.getAttribute("fill")).toBe(readableTextColor(painted));
  });

  it("stacks base, wash and border sharing the exact geometry", () => {
    const group = render();
    const rect = part(group, "rect");
    const wash = part(group, "wash");
    const border = part(group, "border");

    for (const attr of ["x", "y", "width", "height", "rx", "ry"]) {
      expect(wash?.getAttribute(attr)).toBe(rect?.getAttribute(attr));
      expect(border?.getAttribute(attr)).toBe(rect?.getAttribute(attr));
    }
  });

  it("keeps the wash and border from also carrying the base's fill", () => {
    const group = render();

    expect(part(group, "wash")?.getAttribute("stroke")).toBeNull();
    expect(part(group, "border")?.getAttribute("fill")).toBe("none");
  });

  it("paints base < wash < swatch < seam < border < text", () => {
    const group = render();
    const children = [...group.children];
    const indexOf = (name: string) => children.indexOf(part(group, name) as Element);

    expect(indexOf("rect")).toBeLessThan(indexOf("wash"));
    expect(indexOf("wash")).toBeLessThan(indexOf("swatch"));
    expect(indexOf("swatch")).toBeLessThan(indexOf("swatch-seam"));
    expect(indexOf("swatch-seam")).toBeLessThan(indexOf("border"));
    expect(indexOf("border")).toBeLessThan(children.indexOf(line(group) as Element));
  });

  it("renders left-aligned text at x + SWATCH_WIDTH + SWATCH_GAP with symmetric vertical lines", () => {
    const lines = ["First line", "Second line"];
    const group = render({ lines });
    const [x, y, , height] = numbers(part(group, "rect"), "x", "y", "width", "height");
    const first = line(group, 0);
    const second = line(group, 1);
    const expectedTextX = x + SWATCH_WIDTH + SWATCH_GAP;

    expect([first?.textContent, second?.textContent]).toEqual(lines);
    expect(first?.getAttribute("text-anchor")).toBe("start");
    expect(second?.getAttribute("text-anchor")).toBe("start");
    expect(first?.getAttribute("dominant-baseline")).toBe("central");
    expect(Number(first?.getAttribute("x"))).toBeCloseTo(expectedTextX, 4);
    expect(Number(second?.getAttribute("x"))).toBeCloseTo(expectedTextX, 4);

    const centreY = y + height / 2;
    expect(Number(first?.getAttribute("y")) - centreY).toBeCloseTo(
      -(Number(second?.getAttribute("y")) - centreY),
      4
    );
  });

  describe("flush-left colour swatch and inner seam (#176)", () => {
    it("draws the swatch as an SVG path flush to top, bottom and left with left-only corner radius", () => {
      const group = render();
      const swatch = part(group, "swatch");
      const d = swatch?.getAttribute("d") ?? "";

      expect(swatch?.tagName.toLowerCase()).toBe("path");
      // Top-left and bottom-left corners match RECT_CORNER_RADIUS (3); right edge is square at x + 6.
      expect(d).toBe(
        `M ${GEOMETRY.x + RECT_CORNER_RADIUS} ${GEOMETRY.y} ` +
          `L ${GEOMETRY.x + SWATCH_WIDTH} ${GEOMETRY.y} ` +
          `L ${GEOMETRY.x + SWATCH_WIDTH} ${GEOMETRY.y + GEOMETRY.height} ` +
          `L ${GEOMETRY.x + RECT_CORNER_RADIUS} ${GEOMETRY.y + GEOMETRY.height} ` +
          `A ${RECT_CORNER_RADIUS} ${RECT_CORNER_RADIUS} 0 0 1 ${GEOMETRY.x} ${GEOMETRY.y + GEOMETRY.height - RECT_CORNER_RADIUS} ` +
          `L ${GEOMETRY.x} ${GEOMETRY.y + RECT_CORNER_RADIUS} ` +
          `A ${RECT_CORNER_RADIUS} ${RECT_CORNER_RADIUS} 0 0 1 ${GEOMETRY.x + RECT_CORNER_RADIUS} ${GEOMETRY.y} Z`
      );
    });

    it("draws a subtle 1-sided vertical inner seam along x + SWATCH_WIDTH", () => {
      const group = render();
      const seam = part(group, "swatch-seam");

      expect(seam?.tagName.toLowerCase()).toBe("line");
      expect(numbers(seam, "x1", "y1", "x2", "y2")).toEqual([
        GEOMETRY.x + SWATCH_WIDTH,
        GEOMETRY.y,
        GEOMETRY.x + SWATCH_WIDTH,
        GEOMETRY.y + GEOMETRY.height,
      ]);
      expect(seam?.getAttribute("stroke")).toBe(BAND_BACKGROUND);
      expect(Number(seam?.getAttribute("stroke-opacity"))).toBe(SWATCH_SEAM_OPACITY);
      expect(Number(seam?.getAttribute("stroke-width"))).toBe(SWATCH_SEAM_WIDTH);
    });

    it("omits the inner seam when the card has zero width or zero height", () => {
      expect(part(render({ width: 0 }), "swatch-seam")).toBeNull();
      expect(part(render({ height: 0 }), "swatch-seam")).toBeNull();
    });

    it("gives callers 18u total horizontal overhead (6u swatch + 6u gap + 6u right padding)", () => {
      const font = 17.52;
      const text = "Assembly";
      const cardWidth = textWidth(text, font) + RECT_PADDING_X * 2 + SWATCH_RESERVE;
      const group = render({ ...GEOMETRY, width: cardWidth, lines: [text], fontSize: font });
      const textStart = Number(line(group)?.getAttribute("x"));
      const textEnd = textStart + textWidth(text, font);

      expect(textStart - (GEOMETRY.x + SWATCH_WIDTH)).toBeCloseTo(SWATCH_GAP, 4);
      expect(GEOMETRY.x + cardWidth - textEnd).toBeCloseTo(RECT_PADDING_X, 4);
    });
  });

  describe("dark-mode contrast across every palette colour (#161, #27)", () => {
    it.each(EVERY_COLOUR)(
      "%s clears 4.5:1 for vivid swatch/border against BAND_BACKGROUND and WCAG AA for text on painted field",
      (_label, color) => {
        const group = render({ color });
        const wash = part(group, "wash");
        const swatch = part(group, "swatch");
        const border = part(group, "border");
        const text = line(group);

        const fill = wash?.getAttribute("fill") ?? "";
        const painted = compositeOver(BAND_BACKGROUND, fill, ARC_FILL_OPACITY)!;
        const outline = swatch?.getAttribute("fill") ?? "";
        const textColor = text?.getAttribute("fill") ?? "";

        expect(fill).toBe(arcFillColor(color));
        expect(outline).toBe(arcOutlineColor(color));
        expect(border?.getAttribute("stroke")).toBe(outline);
        expect(contrastRatio(outline, BAND_BACKGROUND)!).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(painted, BAND_BACKGROUND)!).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(textColor, painted)!).toBeGreaterThanOrEqual(4.5);
      }
    );
  });

  describe('light-mode "list" variant (#180)', () => {
    it("uses the light chip surface with the unified flush-left swatch, seam and left-aligned text", () => {
      const group = render({ variant: "list", color: "#1F2937" });

      expect(part(group, "rect")?.getAttribute("fill")).toBe("var(--card-foreground)");
      expect(part(group, "wash")?.getAttribute("fill")).toBe("#1F2937");
      expect(Number(part(group, "wash")?.getAttribute("fill-opacity"))).toBe(WASH_OPACITY);
      expect(part(group, "swatch")?.tagName.toLowerCase()).toBe("path");
      expect(part(group, "swatch")?.getAttribute("fill")).toBe(arcFillColor("#1F2937"));
      expect(part(group, "swatch-seam")?.getAttribute("stroke")).toBe(BAND_BACKGROUND);
      expect(part(group, "border")?.getAttribute("stroke")).toBe("#1F2937");
      expect(Number(part(group, "border")?.getAttribute("stroke-opacity"))).toBe(
        RECT_BORDER_OPACITY
      );
      expect(line(group)?.getAttribute("fill")).toBe("var(--card)");
      expect(line(group)?.getAttribute("text-anchor")).toBe("start");
      expect(Number(line(group)?.getAttribute("x"))).toBeCloseTo(
        GEOMETRY.x + SWATCH_WIDTH + SWATCH_GAP,
        4
      );
    });
  });

  it("renders structured superscript A/P runs with 0.55x Semi-Bold 600 and paired dy counter-shifts (#169, #144)", () => {
    const bodySize = 21.2576;
    const shift = roundCoord(bodySize * SUPERSCRIPT_DY_RATIO);
    const supSize = roundCoord(bodySize * SUPERSCRIPT_SCALE);
    const group = render({
      fontSize: bodySize,
      lines: [
        "Lunch Break",
        {
          fontSize: bodySize,
          runs: [
            { text: "11:30" },
            { text: "A", fontSize: supSize, fontWeight: 600, superscript: true },
            { text: "–12:15" },
            { text: "P", fontSize: supSize, fontWeight: 600, superscript: true },
            { text: " 45 min", fontSize: DURATION_MIN_FONT_SIZE },
          ],
        },
      ],
    });

    const trailing = line(group, 1);
    const tspans = trailing ? [...trailing.querySelectorAll("tspan")] : [];
    expect(trailing?.textContent).toBe("11:30A–12:15P 45 min");
    expect(tspans).toHaveLength(5);
    // 11:30 on main baseline
    expect(tspans[0].getAttribute("dy")).toBeNull();
    // A lifted up as 0.55x Semi-Bold 600
    expect(tspans[1].getAttribute("font-size")).toBe(String(supSize));
    expect(tspans[1].getAttribute("font-weight")).toBe("600");
    expect(Number(tspans[1].getAttribute("dy"))).toBe(-shift);
    // –12:15 counter-shifted back onto main baseline
    expect(Number(tspans[2].getAttribute("dy"))).toBe(shift);
    // P lifted up as 0.55x Semi-Bold 600
    expect(tspans[3].getAttribute("font-size")).toBe(String(supSize));
    expect(tspans[3].getAttribute("font-weight")).toBe("600");
    expect(Number(tspans[3].getAttribute("dy"))).toBe(-shift);
    // inline duration counter-shifted back onto main baseline at 14.8803u
    expect(Number(tspans[4].getAttribute("dy"))).toBe(shift);
    expect(tspans[4].getAttribute("font-size")).toBe(String(DURATION_MIN_FONT_SIZE));
  });

  it("handles consecutive superscripts, trailing superscripts, and empty runs cleanly", () => {
    const bodySize = 21.2576;
    const shift = roundCoord(bodySize * SUPERSCRIPT_DY_RATIO);

    // Consecutive superscripts only shift up once; empty non-superscript run is skipped so the
    // counter-shift lands on the next visible text run rather than an ignored empty <tspan>.
    const consecutive = render({
      fontSize: bodySize,
      lines: [
        {
          fontSize: bodySize,
          runs: [
            { text: "9:00" },
            { text: "A", superscript: true },
            { text: "M", superscript: true },
            { text: "" },
            { text: "–9:30" },
            { text: "A", superscript: true },
          ],
        },
      ],
    });
    const tspans = [...(line(consecutive, 0)?.querySelectorAll("tspan") ?? [])];
    expect(tspans.map((sp) => sp.textContent)).toEqual(["9:00", "A", "M", "–9:30", "A"]);
    expect(Number(tspans[1].getAttribute("dy"))).toBe(-shift);
    expect(tspans[2].getAttribute("dy")).toBeNull();
    expect(Number(tspans[3].getAttribute("dy"))).toBe(shift);
    expect(Number(tspans[4].getAttribute("dy"))).toBe(-shift);
  });

  it("distinguishes callers by idPrefix, so two components never collide on one page", () => {
    const nodes = eventCardNodes({
      idPrefix: "floating-label",
      id: "e1",
      ...GEOMETRY,
      color: "#22c55e",
      lines: ["Lunch"],
      fontSize: 14,
    });

    expect(nodes[0].getAttribute("data-testid")).toBe("floating-label-rect-e1");
  });

  describe("5u right-anchored bottom progress bar primitive (#40)", () => {
    it("exports PROGRESS_BAR_HEIGHT = 5 and calm white PROGRESS_BAR_FILL = #ffffff", () => {
      expect(PROGRESS_BAR_HEIGHT).toBe(5);
      expect(PROGRESS_BAR_FILL).toBe("#ffffff");
    });

    it("omits progress bar nodes and clipPath when progressRemaining is undefined or non-finite", () => {
      for (const value of [undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
        const group = render({ progressRemaining: value });
        expect(part(group, "progress-track")).toBeNull();
        expect(part(group, "progress-fill")).toBeNull();
        expect(group.querySelector("clipPath")).toBeNull();
        expect(Number(line(group)?.getAttribute("y"))).toBeCloseTo(
          GEOMETRY.y + GEOMETRY.height / 2,
          4
        );
      }
    });

    it("draws a clipped 5u dark track and right-anchored white fill that drains left-to-right", () => {
      const group = render({ progressRemaining: 0.25 });
      const clipPath = group.querySelector("clipPath#agenda-card-clip-e1");
      const clipRect = clipPath?.querySelector("rect");
      const clippedGroup = group.querySelector('g[clip-path="url(#agenda-card-clip-e1)"]');
      const track = part(group, "progress-track");
      const fill = part(group, "progress-fill");

      expect(clipPath).not.toBeNull();
      expect(numbers(clipRect ?? null, "x", "y", "width", "height", "rx", "ry")).toEqual([
        GEOMETRY.x,
        GEOMETRY.y,
        GEOMETRY.width,
        GEOMETRY.height,
        RECT_CORNER_RADIUS,
        RECT_CORNER_RADIUS,
      ]);
      expect(clippedGroup).not.toBeNull();
      expect(track?.parentElement).toBe(clippedGroup);
      expect(fill?.parentElement).toBe(clippedGroup);

      const expectedBarY = GEOMETRY.y + GEOMETRY.height - PROGRESS_BAR_HEIGHT;
      expect(numbers(track, "x", "y", "width", "height")).toEqual([
        GEOMETRY.x,
        expectedBarY,
        GEOMETRY.width,
        PROGRESS_BAR_HEIGHT,
      ]);
      expect(track?.getAttribute("fill")).toBe(BAND_BACKGROUND);
      expect(Number(track?.getAttribute("fill-opacity"))).toBe(PROGRESS_BAR_TRACK_OPACITY);

      const expectedFillWidth = roundCoord(GEOMETRY.width * 0.25);
      expect(numbers(fill, "x", "y", "width", "height")).toEqual([
        roundCoord(GEOMETRY.x + GEOMETRY.width - expectedFillWidth),
        expectedBarY,
        expectedFillWidth,
        PROGRESS_BAR_HEIGHT,
      ]);
      expect(fill?.getAttribute("fill")).toBe(PROGRESS_BAR_FILL);
    });

    it("clamps progressRemaining to [0, 1] and keeps the fill right-anchored", () => {
      const over = render({ progressRemaining: 1.5 });
      expect(numbers(part(over, "progress-fill"), "x", "width")).toEqual([
        GEOMETRY.x,
        GEOMETRY.width,
      ]);

      const under = render({ progressRemaining: -0.4 });
      expect(numbers(part(under, "progress-fill"), "x", "width")).toEqual([
        GEOMETRY.x + GEOMETRY.width,
        0,
      ]);
    });

    it("shifts text vertical center upward by PROGRESS_BAR_HEIGHT / 2 above the 5u bar", () => {
      const group = render({ lines: ["First", "Second"], progressRemaining: 0.6 });
      const first = line(group, 0);
      const second = line(group, 1);
      const shiftedCenter = GEOMETRY.y + (GEOMETRY.height - PROGRESS_BAR_HEIGHT) / 2;

      expect((Number(first?.getAttribute("y")) + Number(second?.getAttribute("y"))) / 2).toBeCloseTo(
        shiftedCenter,
        4
      );
    });

    it("paints the clipped progress bar above the swatch/seam and beneath the border", () => {
      const group = render({ progressRemaining: 0.5 });
      const children = [...group.children];
      const clippedGroup = group.querySelector('g[clip-path="url(#agenda-card-clip-e1)"]') as Element;
      const border = part(group, "border") as Element;
      const seam = part(group, "swatch-seam") as Element;

      expect(children.indexOf(seam)).toBeLessThan(children.indexOf(clippedGroup));
      expect(children.indexOf(clippedGroup)).toBeLessThan(children.indexOf(border));
    });
  });

  describe('neutral "gap" variant (#40)', () => {
    it("renders a calm dark neutral field, muted border, and WCAG AA readable light text", () => {
      const group = render({
        variant: "gap",
        color: "#6b7280",
        lines: ["Now · Free", "15 min until next"],
        progressRemaining: 0.5,
      });

      const rect = part(group, "rect");
      const wash = part(group, "wash");
      const swatch = part(group, "swatch");
      const border = part(group, "border");
      const text = line(group, 0);

      expect(rect?.getAttribute("fill")).toBe(BAND_BACKGROUND);
      expect(swatch?.getAttribute("fill")).toBe("#6b7280");
      expect(border?.getAttribute("stroke")).toBe("#6b7280");
      expect(text?.getAttribute("fill")).toBe(BAND_FOREGROUND);

      const painted = compositeOver(
        BAND_BACKGROUND,
        wash?.getAttribute("fill") ?? "",
        Number(wash?.getAttribute("fill-opacity"))
      )!;
      expect(contrastRatio(text?.getAttribute("fill") ?? "", painted)!).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe("CSS-to-TS colour token parity with Styles.html (#225)", () => {
    it("matches Styles.html :root tokens for card ground and foreground", () => {
      expect(ROOT_TOKENS["--page"]).toMatch(/^#[0-9a-f]{6}$/);
      expect(ROOT_TOKENS["--card"]).toMatch(/^#[0-9a-f]{6}$/);
      expect(ROOT_TOKENS["--card-foreground"]).toMatch(/^#[0-9a-f]{6}$/);
      expect(BAND_BACKGROUND).toBe(ROOT_TOKENS["--page"]);
      expect(BAND_BACKGROUND).not.toBe(ROOT_TOKENS["--card"]);
      expect(BAND_FOREGROUND).toBe(ROOT_TOKENS["--card-foreground"]);
    });
  });
});

describe("cardStrokeWidth", () => {
  it("scales with font size", () => {
    expect(cardStrokeWidth(20)).toBeCloseTo(20 * 0.08, 4);
  });

  it("floors at the minimum hairline rather than vanishing for a small font", () => {
    expect(cardStrokeWidth(2)).toBe(1);
  });
});
