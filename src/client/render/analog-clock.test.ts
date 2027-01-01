import { describe, expect, it, vi } from "vitest";
import {
  type ClockEventInput,
  INK_HEIGHT_RATIO,
  LABEL_MARGIN_KNEE_UNITS,
  ONE_HOUR_SCALE,
  PANEL_CARD_STROKE,
  PANEL_LABEL_GUTTER_UNITS,
  TITLE_EDGE_CLEARANCE,
  agendaUpcomingMidpointAngles,
  chooseAgendaSide,
  choosePanelMode,
  clearsTangentWindow,
  dialOrigin,
  dialScale,
  dialWindow,
  labelMarginUnits,
  rectsOverlap,
  segmentIntersectsRect,
} from "../../shared/clock";
import readme from "../../../README.md?raw";
import { fixtureAnchor } from "../clock-pin";
import {
  TWELVE_HOUR_FIXTURE,
  demoFixture,
  recurringSampleEvents,
  sampleEvents,
} from "../sample-events";
import { type AgendaCardAnchor, agendaPanel } from "./agenda-panel";
import { type AnalogClockParams, analogClock } from "./analog-clock";
import { MAX_ON_ARC_TITLE_DEPTH } from "./event-arc";
import { cardStrokeWidth } from "./event-card";
import { CONNECTOR_OPACITY, connectorColor } from "./floating-label";
import * as floatingLabelModule from "./floating-label";

const SIZE = 600;
const CX = SIZE / 2;
const CY = SIZE / 2;
const OUTER_RADIUS = SIZE / 2 - 8;
/** Mirrors the radial budget: band 26% of the radius, face gap 4%. */
const ARC_THICKNESS = OUTER_RADIUS * 0.26;
const CLOCK_RADIUS = OUTER_RADIUS - ARC_THICKNESS;
const FACE_GAP = OUTER_RADIUS * 0.04;
const RING_GAP = Math.max(2, ARC_THICKNESS * 0.06);
/** Rings the band can carry before they stop reading as arcs. */
const MAX_RINGS = Math.floor(
  (ARC_THICKNESS + RING_GAP) / (ARC_THICKNESS * 0.16 + RING_GAP)
);

/**
 * Four in the morning. The rolling window (#25) is `[time − 3h, time + 8h)`, so this puts the
 * window at [1:00, 12:00) — chosen so the existing fixture hours below (1 through 10-ish) fall
 * inside it unchanged, the same way they used to fall inside the old fixed midnight-to-noon
 * period.
 */
const MORNING = new Date(2026, 7, 15, 4, 0, 0);
const AFTERNOON = new Date(2026, 7, 15, 13, 0, 0);

const LONG_TITLE = "Parent Teacher Conference Planning Committee Meeting Notes";
/**
 * Long enough to overflow its arc, short enough that the card stays two or three lines — which is
 * what puts a pile of them inside the clamp band, where the displacement pass can actually separate
 * them. It was two before #118's swatch took a character off every line.
 */
const PILE_TITLE = "Staff Debrief and Planning";

function input(
  id: string,
  startHour: number,
  endHour: number,
  overrides: Partial<ClockEventInput> = {}
): ClockEventInput {
  // Via total minutes, not `Math.floor(hour)` + `(hour % 1) * 60` separately — those don't
  // compose for a negative non-integer hour (both round toward more-negative independently,
  // silently swapping start and end for something like stamp(-0.5)).
  const stamp = (hour: number) => {
    const totalMinutes = Math.round(hour * 60);
    const wholeHours = Math.floor(totalMinutes / 60);
    return new Date(2026, 7, 15, wholeHours, totalMinutes - wholeHours * 60).toISOString();
  };

  return {
    id,
    title: `Event ${id}`,
    startDate: stamp(startHour),
    endDate: stamp(endHour),
    isAllDay: false,
    fallbackColor: "#3b82f6",
    ...overrides,
  };
}

function build(events: ClockEventInput[], overrides: Partial<AnalogClockParams> = {}) {
  return analogClock({ events, time: MORNING, ...overrides });
}

/**
 * Three overflowing events ten minutes apart. Measured with the displacement pass disabled, all
 * three cards overlap each other — 447.5..502.6, 467.9..522.9 and 486.7..541.8, on a 55.1-unit
 * card. Shared with the duration suite, which uses it as the case where the resolved pile reaches
 * the bottom of the clamp band and a duration line no longer fits.
 */
const pile = [
  input("early", 4.0, 4.4, { title: PILE_TITLE }),
  input("middle", 4.17, 4.57, { title: PILE_TITLE }),
  input("late", 4.34, 4.74, { title: PILE_TITLE }),
];

function arcs(root: SVGSVGElement): Element[] {
  // The fill layer only — an arc is three paths now, and the others carry the same id prefix.
  return [...root.querySelectorAll('path[data-arc-part="fill"]')];
}

/** Where a point on the dial sits, in the same degrees-clockwise-from-twelve the geometry uses. */
function angleAt(x: number, y: number): number {
  return (((Math.atan2(x - CX, CY - y) * 180) / Math.PI) + 360) % 360;
}

/**
 * How many degrees of dial an annular sector covers, read back off its own path.
 *
 * Only the outer sweep is needed: `M` is its start and the first `A`'s endpoint its end. Recovered
 * modulo 360, which is all a single arc can be — nothing this project draws sweeps further.
 */
function arcSpanDegrees(arc: Element): number {
  const parts =
    (arc.getAttribute("d") ?? "").match(
      /^M ([\d.-]+) ([\d.-]+) A [\d.-]+ [\d.-]+ 0 [01] 1 ([\d.-]+) ([\d.-]+)/
    ) ?? [];

  const start = angleAt(Number(parts[1]), Number(parts[2]));
  const end = angleAt(Number(parts[3]), Number(parts[4]));
  return (end - start + 360) % 360;
}

/** `M x y A R R … L x y A r r …` — the two radii of a donut segment. */
function arcRadii(arc: Element): { outer: number; inner: number } {
  const found = (arc.getAttribute("d") ?? "")
    .split("A ")
    .slice(1)
    .map((segment) => Number.parseFloat(segment));

  return { outer: found[0], inner: found[1] };
}

describe("input (test helper)", () => {
  it("orders start before end for a negative non-integer hour", () => {
    const event = input("x", -1, -0.5);
    expect(new Date(event.startDate).getTime()).toBeLessThan(new Date(event.endDate).getTime());
  });
});

function testIds(nodes: Iterable<Element>): (string | null)[] {
  return [...nodes].map((node) => node.getAttribute("data-testid"));
}

describe("analogClock", () => {
  describe("composition", () => {
    it("layers arcs beneath leaders beneath labels beneath the face", () => {
      // Leaders sit behind floating labels and the face; face paints last so hands cover bleed.
      const { element } = build([input("a", 2, 4)]);

      expect(testIds(element.children)).toEqual([
        "event-arcs-layer",
        "agenda-leaders-layer",
        "floating-labels-layer",
        "clock-face",
      ]);
    });

    it("lets labels paint outside the nominal box", () => {
      expect(build([]).element.getAttribute("overflow")).toBe("visible");
    });

    it("renders a bare dial when the period is empty, not an error", () => {
      const { element } = build([]);

      expect(arcs(element)).toHaveLength(0);
      expect(element.querySelector('[data-testid="clock-face"]')).not.toBeNull();
    });

    it("leaves only a hairline between the face and the arc band", () => {
      // Guards #19. The band's width used to be subtracted twice — once here and again inside
      // clockFace — leaving an empty ring as wide as the band itself, about 17% of the diameter.
      const { element } = build([]);
      const faceRadius = Number(
        element.querySelector('[data-testid="clock-face-bg"]')?.getAttribute("r")
      );
      const gap = CLOCK_RADIUS - faceRadius;

      expect(gap).toBeCloseTo(FACE_GAP, 4);
      expect(gap).toBeLessThan(ARC_THICKNESS / 2);
    });

    it("draws every arc outside the face circle, so the band's ground is the page (#74)", () => {
      // The geometric fact `event-arc.ts` used to deny: it measured elapsed outlines against
      // `--card`, which is `clock-face-bg`'s fill, while the band it draws them on sits beyond
      // that circle over `--page`. The error was safe — the real ground is darker — but it moved
      // every adjusted colour further from its authored hue than it had to. If the band is ever
      // moved inside the face, this fails and BAND_BACKGROUND is the thing to revisit.
      const { element } = build(
        // Stacked as deep as the band will go, so the innermost ring is the one measured.
        Array.from({ length: MAX_RINGS + 1 }, (_, index) => input(`deep-${index}`, 2, 5))
      );
      const faceRadius = Number(
        element.querySelector('[data-testid="clock-face-bg"]')?.getAttribute("r")
      );
      const innermost = Math.min(...arcs(element).map((arc) => arcRadii(arc).inner));

      expect(arcs(element).length).toBeGreaterThan(1);
      expect(innermost).toBeGreaterThanOrEqual(faceRadius);
    });

    it("gives the arc band a share of the radius, not a fixed pixel width", () => {
      // Guards #20: a fixed 48-unit band could not be widened for a room without editing code,
      // and did not track the dial at all.
      const wide = analogClock({ events: [], time: MORNING, size: 1200 });
      const band =
        Number(wide.element.querySelector('[data-testid="clock-face-bg"]')?.getAttribute("r")) /
        (1200 / 2 - 8);

      // Face keeps the same fraction of the radius at any size.
      expect(band).toBeCloseTo((CLOCK_RADIUS - FACE_GAP) / OUTER_RADIUS, 4);
    });
  });

  describe("the window track", () => {
    it("draws it first in the arcs layer, so events paint over it", () => {
      const { element } = build([input("a", 2, 4)]);
      const arcsLayer = element.querySelector('[data-testid="event-arcs-layer"]');

      expect(arcsLayer?.firstElementChild?.getAttribute("data-testid")).toBe("window-track");
    });

    it("stays fully under an elapsed arc's outline where the two meet (#74)", () => {
      // The track is `var(--border)` at half opacity — `#3c4049`, 1.86:1 on the page — and it sits
      // exactly where an outermost elapsed arc's outline is drawn. Every outline colour measures
      // ~2.4:1 against it, so a sliver of track peeking out from under one would be a light fringe
      // halving the contrast the outline is resolved to. It does not: the stroke straddles the rim
      // by half its width, which is wider than the track, so it hides it. Confirmed by reading the
      // rendered pixels either side of the outline — `#0c0e12` both ways — but the margin is 0.09
      // units at the thinnest ring the band can open, so it is worth holding rather than trusting.
      const trackThickness = OUTER_RADIUS * 0.008;
      const thinnestRing = ARC_THICKNESS * 0.16;
      // The stroke is sized from the band, then capped at 0.4 of the ring it is drawn on.
      const narrowestOutline = Math.min(ARC_THICKNESS * 0.07, thinnestRing * 0.4);

      expect(narrowestOutline / 2).toBeGreaterThan(trackThickness);
    });

    it("spans exactly the current rolling window, in the same angle space as the arcs", () => {
      // MORNING is 4:00, periodStart is midnight, and the window is [1:00, 12:00) — angles 30°
      // (1:00 is 60min past midnight) to 360° (12:00 is 720min past midnight) against the
      // 720-minute period, i.e. angleForTime(1:00, periodStart) and angleForTime(12:00, periodStart).
      const { element } = build([]);
      const track = element.querySelector('[data-testid="window-track"]');
      const d = track?.getAttribute("d") ?? "";
      const [, startX, startY] = d.match(/^M ([\d.-]+) ([\d.-]+)/) ?? [];

      // The outer path starts 30° clockwise of 12 o'clock and ends back at 12 o'clock (360°).
      expect(Number(startX)).toBeGreaterThan(CX); // clockwise of 12 o'clock, right of centre
      expect(Number(startY)).toBeLessThan(CY); // still in the upper half at only 30°
    });

    it("rebuilds with the window as the clock ticks into a new minute", () => {
      const clock = build([]);
      const before = clock.element.querySelector('[data-testid="window-track"]')?.getAttribute("d");

      clock.setTime(new Date(MORNING.getTime() + 70_000));
      const after = clock.element.querySelector('[data-testid="window-track"]')?.getAttribute("d");

      expect(after).not.toBe(before);
    });
  });

  describe("window filtering", () => {
    it("keeps only events overlapping the rolling window", () => {
      // MORNING's window is [1:00, 12:00) — "before" ends before it starts, "during" sits
      // inside, "after" starts once it has ended.
      const { element } = build([
        input("before", -1, -0.5),
        input("during", 2, 4),
        input("after", 14, 16),
      ]);

      expect(testIds(arcs(element))).toEqual(["event-arc-during"]);
    });

    it("drops all-day events, which have no angles to draw", () => {
      const { element } = build([input("timed", 2, 4), input("allday", 0, 12, { isAllDay: true })]);

      expect(testIds(arcs(element))).toEqual(["event-arc-timed"]);
    });
  });

  describe("ring stacking", () => {
    it("gives a lone event the whole band", () => {
      const { element } = build([input("a", 2, 4)]);
      const { outer, inner } = arcRadii(arcs(element)[0]);

      expect(outer).toBeCloseTo(OUTER_RADIUS, 4);
      expect(inner).toBeCloseTo(CLOCK_RADIUS, 4);
    });

    it("keeps non-overlapping events on one ring", () => {
      const { element } = build([input("a", 1, 2), input("b", 3, 4), input("c", 5, 6)]);
      const outers = arcs(element).map((arc) => arcRadii(arc).outer);

      expect(outers).toEqual([OUTER_RADIUS, OUTER_RADIUS, OUTER_RADIUS]);
    });

    it("stacks overlapping events inward, earliest outermost", () => {
      const { element } = build([input("a", 2, 4), input("b", 2.5, 4.5), input("c", 3, 5)]);

      const thickness = (ARC_THICKNESS - 2 * RING_GAP) / 3;
      const outers = arcs(element).map((arc) => arcRadii(arc).outer);

      expect(outers[0]).toBeCloseTo(OUTER_RADIUS, 4);
      expect(outers[1]).toBeCloseTo(OUTER_RADIUS - (thickness + RING_GAP), 4);
      expect(outers[2]).toBeCloseTo(OUTER_RADIUS - 2 * (thickness + RING_GAP), 4);
    });

    it("never lets the innermost ring cross the clock face", () => {
      const { element } = build([input("a", 2, 4), input("b", 2.5, 4.5), input("c", 3, 5)]);
      const inners = arcs(element).map((arc) => arcRadii(arc).inner);

      for (const inner of inners) {
        expect(inner).toBeGreaterThanOrEqual(CLOCK_RADIUS - 1e-6);
      }
    });

    it("does not charge an isolated event for a crowd elsewhere on the dial", () => {
      // The headline of #9. Depth used to be dial-wide, so this lunch arc — which overlaps
      // nothing — was thinned to a third of the band by a cluster three hours earlier, and lost
      // its emoji and title to it.
      const { element } = build([
        input("a", 1, 3),
        input("b", 1.5, 3.5),
        input("c", 2, 4),
        input("lunch", 8, 10),
      ]);
      const lunch = element.querySelector('path[data-testid="event-arc-lunch"]');

      expect(arcRadii(lunch!).outer).toBeCloseTo(OUTER_RADIUS, 4);
      expect(arcRadii(lunch!).inner).toBeCloseTo(CLOCK_RADIUS, 4);
    });

    it("does not stack events that only overlap once widened to the minimum span", () => {
      // A five-minute event is drawn 7.5° wide so it stays visible. Assigning rings from the
      // drawn angles made it appear to clash with a neighbour six minutes later, and the phantom
      // cost both of them two thirds of the band.
      const { element } = build([input("brief", 9, 9 + 5 / 60), input("after", 9.1, 10)]);
      const outers = arcs(element).map((arc) => arcRadii(arc).outer);

      expect(outers).toEqual([OUTER_RADIUS, OUTER_RADIUS]);
    });

    it("stops opening rings once they would stop reading as arcs", () => {
      // Nine mutually overlapping events. Unbounded, the band divided nine ways gives slivers,
      // and past about eighteen the arithmetic went negative and rendered arcs inside out.
      const events = Array.from({ length: 9 }, (_, index) =>
        input(`e${index}`, 2 + index * 0.1, 6)
      );
      const { element } = build(events);
      const drawn = arcs(element).map((arc) => arcRadii(arc));

      expect(new Set(drawn.map((radii) => radii.outer.toFixed(4))).size).toBeLessThanOrEqual(
        MAX_RINGS
      );
      for (const { inner, outer } of drawn) {
        expect(outer).toBeGreaterThan(inner);
        expect(inner).toBeGreaterThanOrEqual(CLOCK_RADIUS - 1e-6);
      }
    });

    /**
     * #67: the dial derives each arc's title layout before the arc renders, so it is the dial that
     * has to hand the layout the stroke that arc will draw on its own ring edges. Miss it and a
     * two-line title on a four-deep ring sat 0.55 units from the outline — inside the one unit
     * below which two marks stop reading as two — and every number here still looks right in
     * isolation, which is why this measures the rendered attributes against each other. #70 retired
     * titles on rings that deep, so this now drives the deepest stack that still carries one; the
     * three- and four-deep clearance is still pinned on the layout itself in `event-arc.test.ts`.
     */
    it("keeps a stacked ring's two-line title clear of its own elapsed outline", () => {
      // Two mutually overlapping events — the deepest stack that still carries a title on the arc
      // (#70) — with "a" on the outermost ring and a title long enough to wrap at that ring's font
      // size. Both have ended by MORNING, so the outline is drawn.
      const wrapping = "Parent Teacher Conference Planning Committee Meeting Notes and Actions";
      const { element } = build([input("a", 2, 4, { title: wrapping }), input("b", 2, 5)]);

      const group = element.querySelector('[data-testid="event-arc-group-a"]');
      const { inner, outer } = arcRadii(group!.querySelector('[data-arc-part="fill"]')!);
      const radii = [...group!.querySelectorAll("defs > path")].map((node) =>
        Number(/A ([\d.]+) /.exec(node.getAttribute("d") ?? "")?.[1])
      );
      const fontSize = Number(
        group!.querySelector('[data-testid="event-title-a"] text')?.getAttribute("font-size")
      );
      const strokeReach =
        Number(group!.querySelector('[data-arc-part="outline"]')?.getAttribute("stroke-width")) / 2;

      // The premise: two rings deep, and a title that really did take two lines.
      expect(outer - inner).toBeCloseTo((ARC_THICKNESS - RING_GAP) / 2, 4);
      expect(radii).toHaveLength(2);

      // Real ink, not the em box (#90). `fontSize / 2` here was the same model the cap carried, and
      // it made this assertion inert: with both sides on the em box it reported the floor exactly
      // whatever the real gap was, so it passed on a stack 0.64 units clear of a promised 1.00.
      expect(Math.max(...radii) + (fontSize * INK_HEIGHT_RATIO) / 2).toBeLessThanOrEqual(
        outer - strokeReach - TITLE_EDGE_CLEARANCE
      );
      expect(Math.min(...radii) - (fontSize * INK_HEIGHT_RATIO) / 2).toBeGreaterThanOrEqual(
        inner + strokeReach + TITLE_EDGE_CLEARANCE
      );
    });

    /**
     * The unified fixture's stacked cluster zoomed onto the 1-hour dial (#212, #70): at `02:00`
     * (displaced pin midnight anchor), `[01:55, 02:50)` shows the 4-deep cluster `a, b, c, k`, so
     * `k` (past `MAX_ON_ARC_TITLE_DEPTH`) hands its title to a floating card and keeps only the ring.
     */
    it("hands the unified fixture's deep cluster to cards on the 1-hour dial (#70, #212)", () => {
      const time = new Date(2026, 7, 15, 2, 0, 0);
      const anchor = fixtureAnchor({ origin: time, frozen: true, displaced: true }, time, "1h");
      const { element } = build(sampleEvents(anchor), { time, scale: "1h" });

      const group = element.querySelector('[data-testid="event-arc-group-k"]');
      const { inner, outer } = arcRadii(group!.querySelector('[data-arc-part="fill"]')!);
      const ring = (ARC_THICKNESS - 3 * RING_GAP) / 4;

      expect(outer - inner).toBeCloseTo(ring, 4);
      expect(outer).toBeCloseTo(OUTER_RADIUS - 3 * (ring + RING_GAP), 4);
      expect(group!.querySelector('[data-testid="event-title-k"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-k"]')).not.toBeNull();
    });

    it("hands a three-deep ring on the 1-hour dial to a card rather than a title (#70)", () => {
      const time = new Date(2026, 7, 15, 4, 20, 0);
      const { element } = build(
        [
          input("q", 4 + 4 / 60, 4 + 30 / 60, { title: "🟢 🎮 Maths Starter" }),
          input("r", 4 + 12 / 60, 4 + 26 / 60, { title: "🔴 Spelling Test" }),
          input("s", 4 + 15 / 60, 4 + 22 / 60, {
            title: "🟣 Reading Circle and Quiet Reflection in the Book Corner",
          }),
        ],
        { time, scale: "1h" }
      );

      const group = element.querySelector('[data-testid="event-arc-group-s"]');
      const { inner, outer } = arcRadii(group!.querySelector('[data-arc-part="fill"]')!);
      const ring = (ARC_THICKNESS - 2 * RING_GAP) / 3;

      expect(outer - inner).toBeCloseTo(ring, 4);
      expect(outer).toBeCloseTo(OUTER_RADIUS - 2 * (ring + RING_GAP), 4);
      expect(group!.querySelector('[data-testid="event-title-s"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-s"]')).not.toBeNull();
    });
  });

  /**
   * #70: past `MAX_ON_ARC_TITLE_DEPTH` a title is too small to read on its ring, so it goes to a card
   * or an agenda leader whether or not it would have fitted, and the arc keeps its emoji alone — at
   * the ring's whole height, since that glyph is all the arc can say.
   */
  describe("deep clusters carry no title on the arc (#70)", () => {
    /** `depth` events that all overlap, so each opens its own ring. Short titles: they would fit. */
    function stack(depth: number, overrides: Partial<ClockEventInput> = {}) {
      return Array.from({ length: depth }, (_unused, index) =>
        input(`s${index}`, 2, 5, { title: `🟢 Go${index}`, ...overrides })
      );
    }

    const glyphOf = (element: SVGSVGElement, id: string) =>
      element.querySelector(`[data-testid="event-emoji-${id}"]`);
    const ringOf = (element: SVGSVGElement, id: string) => {
      const { inner, outer } = arcRadii(
        element.querySelector(`[data-testid="event-arc-group-${id}"] [data-arc-part="fill"]`)!
      );
      return outer - inner;
    };

    it("keeps a title that fits on a two-deep ring", () => {
      const { element } = build(stack(MAX_ON_ARC_TITLE_DEPTH, { title: "🟢 Go" }));

      for (let index = 0; index < MAX_ON_ARC_TITLE_DEPTH; index += 1) {
        expect(element.querySelector(`[data-testid="event-title-s${index}"]`)).not.toBeNull();
        expect(element.querySelector(`[data-testid="floating-label-s${index}"]`)).toBeNull();
      }
    });

    it.each([
      [MAX_ON_ARC_TITLE_DEPTH + 1],
      [MAX_RINGS],
      // Past the cap, where the extra members share the innermost ring: still a deep cluster.
      [MAX_RINGS + 1],
    ])("routes every arc of a %i-deep cluster to a card, fitting title or not", (depth) => {
      const { element } = build(stack(depth, { title: "🟢 Go" }));

      for (let index = 0; index < depth; index += 1) {
        expect(element.querySelector(`[data-testid="event-title-s${index}"]`)).toBeNull();
        expect(element.querySelector(`[data-testid="event-duration-s${index}"]`)).toBeNull();
        expect(element.querySelector(`[data-testid="floating-label-s${index}"]`)).not.toBeNull();
      }
    });

    it.each([[3], [MAX_RINGS]])(
      "draws the emoji at the whole ring's height on a %i-deep ring",
      (depth) => {
        const { element } = build(stack(depth, { title: "🟢 🎮 Go" }));

        for (let index = 0; index < depth; index += 1) {
          const glyph = glyphOf(element, `s${index}`);
          expect(glyph).not.toBeNull();
          // The ring including its border, not the 0.3 of it an inline glyph would take.
          expect(Number(glyph!.getAttribute("font-size"))).toBeCloseTo(
            ringOf(element, `s${index}`),
            1
          );
        }
      }
    );

    it("draws the full-height emoji on a draining and an elapsed deep arc too", () => {
      // MORNING is 4:00: the first has ended, the second straddles it, the third is still to come.
      const { element } = build([
        input("gone", 1.5, 3.5, { title: "🟢 🎮 Go" }),
        input("now", 3, 5, { title: "🟢 🎮 Go" }),
        input("next", 3.2, 6, { title: "🟢 🎮 Go" }),
      ]);

      for (const id of ["gone", "now", "next"]) {
        expect(glyphOf(element, id), id).not.toBeNull();
        expect(Number(glyphOf(element, id)!.getAttribute("font-size")), id).toBeCloseTo(
          ringOf(element, id),
          1
        );
      }
      expect(
        element.querySelector('[data-testid="event-arc-group-gone"] [data-arc-part="outline"]')
      ).not.toBeNull();
      expect(
        element.querySelector('[data-testid="event-arc-group-now"] [data-arc-part="outline"]')
      ).not.toBeNull();
    });

    it("draws no glyph for a deep arc whose event has no emoji", () => {
      const { element } = build(stack(3));

      for (let index = 0; index < 3; index += 1) {
        expect(glyphOf(element, `s${index}`)).toBeNull();
      }
    });

    it("leaves an ordinary overflowing arc's emoji on its card, as #33 has it", () => {
      // Two deep and over-long: promoted by overflow, not by depth, so no glyph on the arc.
      const { element } = build([
        input("a", 2, 3, { title: `🔵 📚 ${LONG_TITLE}` }),
        input("b", 2, 3, { title: `🔵 📚 ${LONG_TITLE}` }),
      ]);

      expect(element.querySelector('[data-testid="floating-label-a"]')).not.toBeNull();
      expect(glyphOf(element, "a")).toBeNull();
      expect(glyphOf(element, "b")).toBeNull();
    });

    it("depends on the cluster, not the event: a lone arc beside the stack keeps its title", () => {
      const { element } = build([...stack(3), input("lone", 8, 10, { title: "🟢 Go" })]);

      expect(element.querySelector('[data-testid="event-title-lone"]')).not.toBeNull();
      expect(element.querySelector('[data-testid="floating-label-lone"]')).toBeNull();
    });

    it("suppresses the title on a clipped window-edge sliver in a deep cluster without emitting a card (#146)", () => {
      // MORNING is 4:00 so the rolling 12h window is [1:00, 12:00). A 2-hour event ending at 1:06
      // leaves a 6-minute (3° < EMOJI_MIN_SPAN_DEGREES) clipped sliver inside a 3-deep stack: #70
      // hides the on-arc title, and #146 still withholds a floating card for a clipped sliver.
      const { element } = build([
        input("sliver", -0.9, 1.1, { title: "🟢 🎮 Long Crossing Event" }),
        input("b", 1, 3, { title: "🟢 Go B" }),
        input("c", 1, 3, { title: "🟢 Go C" }),
      ]);

      expect(element.querySelector('[data-testid="event-title-sliver"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-sliver"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-b"]')).not.toBeNull();
      expect(element.querySelector('[data-testid="floating-label-c"]')).not.toBeNull();
    });
  });

  describe("title overflow routing", () => {
    it("promotes an overflowing title to a label and suppresses the in-arc copy", () => {
      const { element } = build([input("a", 2, 3, { title: LONG_TITLE })]);

      expect(element.querySelector('[data-testid="floating-label-a"]')).not.toBeNull();
      expect(element.querySelector('[data-testid="event-title-a"]')).toBeNull();
    });

    it("leaves a title that fits on its arc", () => {
      const { element } = build([input("a", 2, 5)]);

      expect(element.querySelector('[data-testid="floating-label-a"]')).toBeNull();
      expect(element.querySelector('[data-testid="event-title-a"]')).not.toBeNull();
    });

    it("promotes a truly short overflowing sliver (< EMOJI_MIN_SPAN_DEGREES = 10°) on both 12h and 1h scales (#146)", () => {
      const twelveHour = build([
        input("short12", 8, 8 + 10 / 60, { title: "📚 Reading" }),
        input("tiny12", 2, 2.1, { title: LONG_TITLE }),
      ]);
      for (const id of ["short12", "tiny12"]) {
        expect(twelveHour.element.querySelector(`[data-testid="floating-label-${id}"]`)).not.toBeNull();
        expect(twelveHour.element.querySelector(`[data-testid="event-title-${id}"]`)).toBeNull();
      }
      expect(
        [...twelveHour.element.querySelectorAll('[data-testid^="floating-label-text-short12-"]')]
          .map((node) => node.textContent ?? "")
          .join(" ")
      ).toContain("Reading");

      const oneHour = build([input("short1h", 4 + 31 / 60, 4 + 32 / 60, { title: "🟠 Bell" })], {
        scale: "1h",
      });
      expect(oneHour.element.querySelector('[data-testid="floating-label-short1h"]')).not.toBeNull();
      expect(oneHour.element.querySelector('[data-testid="event-title-short1h"]')).toBeNull();
    });

    it("does not promote a longer event (including exact 10° EMOJI_MIN_SPAN_DEGREES boundary) clipped to a sliver at the window edge (#146)", () => {
      const twelveHour = build([
        input("leading12", 0 + 10 / 60, 1 + 10 / 60, { title: LONG_TITLE }),
        input("trailing12", 11 + 50 / 60, 12 + 50 / 60, { title: LONG_TITLE }),
        // Exact boundary: 20 min = 10° === EMOJI_MIN_SPAN_DEGREES, clipped to 5 min (7.5° drawn).
        input("boundary12", 0 + 45 / 60, 1 + 5 / 60, { title: LONG_TITLE }),
      ]);
      expect(twelveHour.element.querySelector('[data-testid="floating-label-leading12"]')).toBeNull();
      expect(twelveHour.element.querySelector('[data-testid="floating-label-trailing12"]')).toBeNull();
      expect(twelveHour.element.querySelector('[data-testid="floating-label-boundary12"]')).toBeNull();

      const oneHour = build(
        [
          input("leading1h", 3 + 46 / 60, 3 + 56 / 60, { title: LONG_TITLE }),
          // Exact boundary: 100 s = 10° === EMOJI_MIN_SPAN_DEGREES on 1h, clipped to 1 min (7.5° drawn).
          {
            ...input("boundary1h", 3.9, 3.95, { title: LONG_TITLE }),
            startDate: new Date(2026, 7, 15, 3, 54, 20).toISOString(),
            endDate: new Date(2026, 7, 15, 3, 56, 0).toISOString(),
          },
        ],
        { scale: "1h" }
      );
      expect(oneHour.element.querySelector('[data-testid="floating-label-leading1h"]')).toBeNull();
      expect(oneHour.element.querySelector('[data-testid="floating-label-boundary1h"]')).toBeNull();
    });

    it("does not promote a zero- or negative-duration sliver (#146)", () => {
      const zero = input("zero", 2, 2, { title: LONG_TITLE });
      const negative = {
        ...input("neg", 2, 2.5, { title: LONG_TITLE }),
        startDate: new Date(2026, 7, 15, 2, 30, 0).toISOString(),
        endDate: new Date(2026, 7, 15, 2, 10, 0).toISOString(),
      };
      const { element } = build([zero, negative]);

      expect(element.querySelector('[data-testid="floating-label-zero"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-neg"]')).toBeNull();
    });

    it("orders labels clockwise regardless of input order", () => {
      const { element } = build([
        input("late", 8, 9, { title: LONG_TITLE }),
        input("early", 2, 3, { title: LONG_TITLE }),
      ]);

      expect(
        testIds(element.querySelectorAll('[data-testid="floating-labels-layer"] > g'))
      ).toEqual(["floating-label-early", "floating-label-late"]);
    });
  });

  /**
   * #35: the dial hands each surface the event's own duration as text, since angular extent is the
   * only channel carrying it and `MIN_ARC_DEGREES` flattens everything under fifteen minutes into
   * the same 7.5°.
   */
  describe("duration", () => {
    function labelLines(element: SVGSVGElement, id: string): string[] {
      return [...element.querySelectorAll(`[data-testid^="floating-label-text-${id}-"]`)].map(
        (node) => node.textContent ?? ""
      );
    }

    it("states an arc's duration on the line its title left free", () => {
      const { element } = build([input("a", 2, 5)]);

      expect(
        element.querySelector('[data-testid="event-duration-a"] textPath')?.textContent
      ).toBe("3 hr");
    });

    it("states it on the card instead when the title overflowed", () => {
      const { element } = build([input("a", 2, 2.5, { title: LONG_TITLE })]);

      expect(element.querySelector('[data-testid="event-duration-a"]')).toBeNull();
      expect(labelLines(element, "a").slice(-1)).toEqual(["30 min"]);
    });

    /**
     * #178's switch reaches both dial surfaces from one flag. The arc that states "3 hr" and the
     * card that states "30 min" with the default each go silent when `showDurations` is off — and
     * the card that would have ended on a duration line now ends on its title, so the switch removes
     * the number rather than blanking the card.
     */
    describe("switched off across the board (#178)", () => {
      it("draws no duration on an arc that would carry one", () => {
        const { element } = build([input("a", 2, 5)], { showDurations: false });

        expect(element.querySelector('[data-testid="event-duration-a"]')).toBeNull();
      });

      it("draws no duration on a card whose title overflowed", () => {
        const { element } = build([input("a", 2, 2.5, { title: LONG_TITLE })], {
          showDurations: false,
        });

        expect(element.querySelector('[data-testid="event-duration-a"]')).toBeNull();
        // The card's last line is its title, not a duration — the line is gone, the card is not.
        expect(labelLines(element, "a").slice(-1)).not.toEqual(["30 min"]);
        expect(labelLines(element, "a").length).toBeGreaterThan(0);
      });

      it("still draws them with the default on", () => {
        // The guard against a flipped default: the same two inputs carry their durations unless the
        // caller asks otherwise.
        const arc = build([input("a", 2, 5)]).element;
        const card = build([input("a", 2, 2.5, { title: LONG_TITLE })]).element;

        expect(arc.querySelector('[data-testid="event-duration-a"] textPath')?.textContent).toBe(
          "3 hr"
        );
        expect(labelLines(card, "a").slice(-1)).toEqual(["30 min"]);
      });
    });

    /**
     * A duration line makes a card 40% taller, and two cards landing on each other hides a title
     * that is on a card *because* it did not fit its arc. The line is optional, so it goes rather
     * than the title — but only where displacement (#30 item 2) cannot make room for it first,
     * which is what #136 settled: the two passes iterate together rather than in sequence.
     */
    describe('rather than covering a card already placed', () => {
      function cardRects(element: SVGSVGElement) {
        return [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map((node) => {
          const at = (name: string) => Number(node.getAttribute(name));
          return {
            id: node.getAttribute("data-testid")?.replace("floating-label-rect-", "") ?? "",
            x: at("x"),
            y: at("y"),
            width: at("width"),
            height: at("height"),
          };
        });
      }

      // Two overflowing events 45 minutes apart — routine on a school day, per #30's own numbers.
      const adjacent = [
        input("first", 2, 2.75, { title: LONG_TITLE }),
        input("second", 2.75, 3.25, { title: LONG_TITLE }),
      ];

      it("keeps every card clear of every other", () => {
        const rects = cardRects(build(adjacent).element);

        expect(rects).toHaveLength(2);
        expect(rectsOverlap(rects[0], rects[1])).toBe(false);
      });

      it("keeps the durations where the cards are far enough apart", () => {
        const spread = [
          input("morning", 2, 3, { title: LONG_TITLE }),
          input("evening", 8, 9, { title: LONG_TITLE }),
        ];
        const { element } = build(spread);

        for (const id of ["morning", "evening"]) {
          expect(labelLines(element, id).slice(-1)).toEqual(["1 hr"]);
        }
      });

      it("keeps both durations where displacement separates the cards (#136)", () => {
        // These two cards overlap at their title-only size, so the un-displaced comparison this
        // pass used to make declined the later one's line. Displacement resolves the collision, so
        // the line was given up for nothing — and the cards still clear each other with it.
        const { element } = build(adjacent);
        const rects = cardRects(element);

        expect(labelLines(element, "first").slice(-1)).toEqual(["45 min"]);
        expect(labelLines(element, "second").slice(-1)).toEqual(["30 min"]);
        expect(rectsOverlap(rects[0], rects[1])).toBe(false);
      });

      it("still drops a duration displacement cannot make room for", () => {
        // On the ring placement, a 4-card pile near 6 o'clock saturates the bottom clamp band
        // even under proportional card widths (#230): the last card in clockwise order yields its
        // duration while keeping its whole title and zero overlaps.
        const deepPile = [
          ...pile,
          input("fourth", 5.8, 6.2, { title: PILE_TITLE }),
        ];
        const { element } = build(deepPile, { labelPlacement: "ring" });
        const rects = cardRects(element);

        expect(labelLines(element, "early").slice(-1)).toEqual(["24 min"]);
        expect(labelLines(element, "fourth").slice(-1)).not.toEqual(["24 min"]);
        expect(labelLines(element, "fourth").join(" ")).toBe(PILE_TITLE);
        for (const rect of rects) {
          expect(rects.filter((other) => other !== rect && rectsOverlap(rect, other))).toEqual([]);
        }
      });
    });

    // The arc runs 10:00 to noon and stops at the period's edge; the event runs to 13:00. Deriving
    // the text from the drawn angles would make it agree with the drawing and say "2 hr", which is
    // the one thing this channel exists not to do.
    it("states the event's own length where the period cut the arc short", () => {
      const { element } = build([input("a", 10, 13)]);

      expect(
        element.querySelector('[data-testid="event-duration-a"] textPath')?.textContent
      ).toBe("3 hr");
    });
  });

  /**
   * #30 item 2. The duration pass above only declines an *optional* line; when cards overlap on
   * their titles alone it has nothing left to give, and until this landed they simply overlapped.
   *
   * Piles form at twelve and six o'clock for a reason worth knowing: `y = cy − R·cos θ`, so
   * `dy/dθ = R·sin θ` is **zero** at both, and events tens of minutes apart land at nearly the same
   * height. The fixture's own case is three cards within 22 units of each other at `?now=11:00`.
   */
  describe("cards that still overlap are moved apart vertically", () => {
    function cardRects(element: SVGSVGElement) {
      return [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map((node) => {
        const at = (name: string) => Number(node.getAttribute(name));
        return {
          id: node.getAttribute("data-testid")?.replace("floating-label-rect-", "") ?? "",
          x: at("x"),
          y: at("y"),
          width: at("width"),
          height: at("height"),
        };
      });
    }

    function anyOverlap(rects: ReturnType<typeof cardRects>): string[] {
      const hits: string[] = [];
      rects.forEach((rect, index) =>
        rects.forEach((other, otherIndex) => {
          if (otherIndex > index && rectsOverlap(rect, other)) hits.push(`${rect.id}+${other.id}`);
        })
      );
      return hits;
    }

    it("clears a three-deep pile", () => {
      const rects = cardRects(build(pile).element);

      expect(rects).toHaveLength(3);
      expect(anyOverlap(rects)).toEqual([]);
    });

    it("leaves a dial whose cards already clear each other untouched", () => {
      // The property that keeps this from disturbing a correct layout: a card overlapping nothing
      // is never in a component, so its position is the one the clamp produced.
      const spread = [
        input("morning", 2, 3, { title: LONG_TITLE }),
        input("evening", 8, 9, { title: LONG_TITLE }),
      ];
      const rects = cardRects(build(spread).element);
      const naturalYs = rects.map((rect) => rect.y);

      expect(anyOverlap(rects)).toEqual([]);
      expect(cardRects(build(spread).element).map((rect) => rect.y)).toEqual(naturalYs);
    });

    it("never moves a card toward the dial's centre line", () => {
      // `faceClearanceLimit` is monotone in the distance from that line, so this is what keeps a
      // displaced card off the face without re-deriving the width it was wrapped to.
      for (const rect of cardRects(build(pile).element)) {
        // Every card in this pile sits below the centre line, so none of them may move up.
        expect(rect.y + rect.height / 2).toBeGreaterThan(CY);
      }
    });
  });

  /**
   * #23: the emoji renders inline with the title, so it has to travel with the title onto a
   * floating label rather than being left behind on the arc.
   */
  describe("the event emoji follows the title", () => {
    function labelText(element: SVGSVGElement, id: string): string {
      return [...element.querySelectorAll(`[data-testid^="floating-label-text-${id}-"]`)]
        .map((node) => node.textContent ?? "")
        .join(" ");
    }

    it("renders the emoji inline on the arc, with no separate glyph", () => {
      const { element } = build([input("a", 2, 5, { title: "🟢 🎮 Game Time" })]);

      expect(
        [...element.querySelectorAll('[data-testid="event-title-a"] textPath')]
          .map((node) => node.textContent)
          .join(" ")
      ).toContain("🎮");
      expect(element.querySelector('[data-testid="event-emoji-a"]')).toBeNull();
    });

    it("moves the emoji onto the label rather than leaving it on the arc", () => {
      // Rendering the fixture settled this: a glyph left on the arc overlapped the label's own
      // text, and the label already carries the emoji inline, so the arc copy was a collision
      // bought for nothing.
      const { element } = build([input("a", 2, 3, { title: `🔵 📚 ${LONG_TITLE}` })]);

      expect(element.querySelector('[data-testid="floating-label-a"]')).not.toBeNull();
      expect(labelText(element, "a")).toContain("📚");
      expect(element.querySelector('[data-testid="event-emoji-a"]')).toBeNull();
    });

    it("does not let a label's card and an arc glyph both claim the same event", () => {
      // The guard the collision needed: exactly one surface carries the emoji, whichever it is.
      const { element } = build([
        input("labelled", 2, 3, { title: `🔵 📚 ${LONG_TITLE}` }),
        input("inline", 5, 8, { title: "🟢 🎮 Game Time" }),
        input("narrow", 10, 10.4, { title: "🟠 🍽️ Lunch" }),
      ]);

      for (const id of ["labelled", "inline", "narrow"]) {
        const onArc = element.querySelector(`[data-testid="event-title-${id}"]`) !== null;
        const glyph = element.querySelector(`[data-testid="event-emoji-${id}"]`) !== null;
        const label = element.querySelector(`[data-testid="floating-label-${id}"]`) !== null;

        expect([onArc, glyph, label].filter(Boolean)).toHaveLength(1);
      }
    });

    it("never renders the colour-dot prefix, on the arc or the label", () => {
      const { element } = build([
        input("fits", 2, 5, { title: "🟢 🎮 Game Time" }),
        input("overflows", 6, 7, { title: `🔵 📚 ${LONG_TITLE}` }),
      ]);

      expect(element.textContent).not.toContain("🟢");
      expect(element.textContent).not.toContain("🔵");
    });

    it("keeps the standalone glyph on an arc too narrow for any title", () => {
      // 24 minutes is 12°: past the emoji floor, short of the title floor. The title here is the
      // emoji alone, which fits the 4-unit budget at that span and so is not promoted to a label —
      // leaving the glyph as the only thing naming the event.
      const { element } = build([input("a", 2, 2.4, { title: "🟠 🍽️" })]);

      expect(element.querySelector('[data-testid="event-title-a"]')).toBeNull();
      expect(element.querySelector('[data-testid="floating-label-a"]')).toBeNull();
      expect(element.querySelector('[data-testid="event-emoji-a"]')).not.toBeNull();
    });
  });

  /**
   * #172 + #217 (Decision #4 Wave 2): overflowing arcs named by a visible agenda panel receive
   * cross-SVG leader lines wherever the segment clears the sliding tangent window AND every
   * remaining floating label's final rect. Blocked candidates fall back to their own floating
   * label + #117 connector — zero orphan suppressions.
   */
  describe("agenda leaders and corridor guard (#172, #217)", () => {
    const cardIds = (element: SVGSVGElement) =>
      [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')]
        .map((node) => node.getAttribute("data-testid")?.replace("floating-label-rect-", "") ?? "")
        .sort();

    const leaderIds = (element: SVGSVGElement) =>
      [...element.querySelectorAll('[data-testid^="agenda-leader-"]')]
        .map((node) => node.getAttribute("data-testid")?.replace("agenda-leader-", "") ?? "")
        .sort();

    const anchorMap = (entries: [string, AgendaCardAnchor][]) => new Map(entries);

    it("draws a styled leader and discharges the floating label on the right, and suppresses leaders on the left (#267)", () => {
      const box: AgendaCardAnchor = { x: PANEL_CARD_STROKE / 2, y: 270, width: 181, height: 60 };
      const rightEvents = [input("r1", 2.5, 3.0, { title: LONG_TITLE, fallbackColor: "#1F2937" })];
      const rightClock = build(rightEvents, {
        labelMargin: 244.1,
        agendaSide: "right",
        panelAnchors: () => anchorMap([["r1", box]]),
      });

      expect(leaderIds(rightClock.element)).toEqual(["r1"]);
      expect(cardIds(rightClock.element)).toEqual([]);

      const rightLine = rightClock.element.querySelector('[data-testid="agenda-leader-r1"]');
      expect(Number(rightLine?.getAttribute("x2"))).toBeCloseTo(600 + 244.1 + box.x, 4);
      expect(Number(rightLine?.getAttribute("y2"))).toBeCloseTo(box.y + box.height / 2, 4);
      expect(rightLine?.getAttribute("stroke")).toBe(connectorColor("#1F2937"));
      expect(Number(rightLine?.getAttribute("stroke-opacity"))).toBe(CONNECTOR_OPACITY);
      expect(Number(rightLine?.getAttribute("stroke-width"))).toBe(
        cardStrokeWidth(OUTER_RADIUS * 0.06)
      );

      // Option O3 (#267): left-side agenda emits zero cross-panel leaders and keeps overflowing
      // arcs on floating labels instead (both plain and gutter-inset anchors).
      const leftEvents = [input("l1", 8.5, 9.0, { title: LONG_TITLE })];
      const leftClock = build(leftEvents, {
        labelMargin: 244.1,
        agendaSide: "left",
        panelAnchors: () => anchorMap([["l1", box]]),
      });
      expect(leaderIds(leftClock.element)).toEqual([]);
      expect(cardIds(leftClock.element)).toEqual(["l1"]);

      const insetLeftBox: AgendaCardAnchor = {
        x: PANEL_CARD_STROKE / 2,
        y: 270,
        width: 183 - PANEL_CARD_STROKE - 8,
        height: 60,
        panelWidth: 183,
      };
      const insetLeftClock = build(leftEvents, {
        labelMargin: 244.1,
        agendaSide: "left",
        panelAnchors: () => anchorMap([["l1", insetLeftBox]]),
      });
      expect(leaderIds(insetLeftClock.element)).toEqual([]);
      expect(cardIds(insetLeftClock.element)).toEqual(["l1"]);
    });

    it("draws zero leaders and keeps every floating label when the panel is hidden or unmeasured", () => {
      const anchors = anchorMap([
        ["early", { x: 1, y: 100, width: 180, height: 60 }],
      ]);

      const hiddenNull = build(pile, {
        labelMargin: 244.1,
        panelAnchors: () => null,
      });
      expect(leaderIds(hiddenNull.element)).toEqual([]);
      expect(cardIds(hiddenNull.element)).toEqual(["early", "late", "middle"]);

      const hiddenEdgeNull = build(pile, {
        labelMargin: 244.1,
        panelEdgeX: null,
        panelAnchors: () => anchors,
      });
      expect(leaderIds(hiddenEdgeNull.element)).toEqual([]);
      expect(cardIds(hiddenEdgeNull.element)).toEqual(["early", "late", "middle"]);

      // Unmeasured jsdom without labelMargin or panelEdgeX also keeps all floating labels.
      const unmeasured = build(pile, { panelAnchors: () => anchors });
      expect(leaderIds(unmeasured.element)).toEqual([]);
      expect(cardIds(unmeasured.element)).toEqual(["early", "late", "middle"]);
    });

    it("falls back to a floating label when tangent window rejects (opposite side or grazing) with 0 orphan suppressions", () => {
      // Opposite-side arc (9 o'clock = 270°) with panel on the right cannot clear tangent window.
      const oppEvents = [input("opp", 8.8, 9.2, { title: LONG_TITLE })];
      const clock = build(oppEvents, {
        labelMargin: 244.1,
        agendaSide: "right",
        panelAnchors: () => anchorMap([["opp", { x: 1, y: 270, width: 180, height: 60 }]]),
      });

      expect(leaderIds(clock.element)).toEqual([]);
      expect(cardIds(clock.element)).toEqual(["opp"]);
    });

    it("demotes a leader whose corridor intersects a remaining floating label (0 intersections, 0 orphans)", () => {
      // At MORNING (04:00), window is [01:00, 12:00).
      // Elapsed event "el" at 02:45..03:15 (angle ~90°, 3 o'clock) is NOT in the agenda panel,
      // so it stays as a floating label on the right side near y = 300.
      // Upcoming event "up" at 04:05..04:30 (angle ~129°) IS in the panel, and if its agenda card
      // sits at y = 270 (midpoint 300), its leader would pass straight through "el"'s card rect!
      const events = [
        input("el", 2.75, 3.25, { title: LONG_TITLE }),
        input("up", 4.08, 4.5, { title: LONG_TITLE }),
      ];
      const clock = build(events, {
        labelMargin: 244.1,
        agendaSide: "right",
        panelAnchors: () => anchorMap([["up", { x: 1, y: 270, width: 180, height: 60 }]]),
      });

      expect(leaderIds(clock.element)).toEqual([]);
      expect(cardIds(clock.element)).toEqual(["el", "up"]);
    });

    it("brings a discharged label back when the panel drops its anchor on tick, and skips rebuilds when unchanged", () => {
      let anchors: Map<string, AgendaCardAnchor> | null = anchorMap([
        ["r1", { x: 1, y: 270, width: 180, height: 60 }],
      ]);
      const clock = build([input("r1", 2.5, 3.0, { title: LONG_TITLE })], {
        labelMargin: 244.1,
        agendaSide: "right",
        panelAnchors: () => anchors,
      });

      expect(leaderIds(clock.element)).toEqual(["r1"]);
      expect(cardIds(clock.element)).toEqual([]);

      // Unchanged tick inside same minute: DOM node stays identical.
      const arc = clock.element.querySelector('path[data-testid="event-arc-r1"]');
      clock.setTime(new Date(MORNING.getTime() + 15_000));
      expect(clock.element.querySelector('path[data-testid="event-arc-r1"]')).toBe(arc);

      // Card y-shift on next tick: leader endpoint updates immediately.
      anchors = anchorMap([["r1", { x: 1, y: 190, width: 180, height: 60 }]]);
      clock.setTime(new Date(MORNING.getTime() + 20_000));
      expect(
        Number(clock.element.querySelector('[data-testid="agenda-leader-r1"]')?.getAttribute("y2"))
      ).toBeCloseTo(220, 4);

      // Anchor removed from panel on next tick: leader disappears and floating label returns.
      anchors = new Map();
      clock.setTime(new Date(MORNING.getTime() + 30_000));
      expect(leaderIds(clock.element)).toEqual([]);
      expect(cardIds(clock.element)).toEqual(["r1"]);
    });

    it("updates leaders via setAgendaLayout, suppresses left-side leaders on right->left flips, restores on left->right, and no-ops when unchanged (#267)", () => {
      const box: AgendaCardAnchor = { x: 1, y: 270, width: 180, height: 60 };
      let activeAnchors = anchorMap([["r1", box]]);
      const clock = build(
        [
          input("r1", 2.5, 3.0, { title: LONG_TITLE }),
          input("l1", 8.5, 9.0, { title: LONG_TITLE }),
        ],
        {
          labelMargin: 244.1,
          agendaSide: "right",
          panelEdgeX: 844.1,
          panelAnchors: () => activeAnchors,
        }
      );

      const beforeLine = clock.element.querySelector('[data-testid="agenda-leader-r1"]');
      expect(beforeLine).not.toBeNull();

      clock.setAgendaLayout("right", 844.1);
      expect(clock.element.querySelector('[data-testid="agenda-leader-r1"]')).toBe(beforeLine);

      clock.setAgendaLayout("right", 800);
      expect(Number(clock.element.querySelector('[data-testid="agenda-leader-r1"]')?.getAttribute("x2"))).toBeCloseTo(
        801,
        4
      );

      activeAnchors = anchorMap([["l1", box]]);
      clock.setAgendaLayout("left", -244.1);
      expect(leaderIds(clock.element)).toEqual([]);
      expect(cardIds(clock.element)).toEqual(["l1", "r1"]);

      // Flipping back to right restores right-side leader cleanly.
      activeAnchors = anchorMap([["r1", box]]);
      clock.setAgendaLayout("right", 844.1);
      expect(leaderIds(clock.element)).toEqual(["r1"]);
      expect(cardIds(clock.element)).toEqual(["l1"]);
      expect(Number(clock.element.querySelector('[data-testid="agenda-leader-r1"]')?.getAttribute("x2"))).toBeCloseTo(
        845.1,
        4
      );

      clock.setAgendaLayout("right", null);
      expect(leaderIds(clock.element)).toEqual([]);
      expect(cardIds(clock.element)).toEqual(["l1", "r1"]);
    });
  });

  describe("ticking", () => {
    it("re-points the hands on every tick", () => {
      const clock = build([], { showSeconds: true });
      const hand = clock.element.querySelector('[data-testid="second-hand"]');
      const before = hand?.getAttribute("transform");

      clock.setTime(new Date(MORNING.getTime() + 30_000));

      expect(hand?.getAttribute("transform")).not.toBe(before);
    });

    it("does not rebuild the arcs for a tick within the same calendar minute", () => {
      // The tick runs every second; rebuilding the tree that often would be 86,400 needless
      // reconstructions a day on a device meant to run untouched for weeks. Both ticks here land
      // after the event's own end, so nothing is draining and nothing should rebuild.
      const clock = build([input("a", 2, 4)]);
      const arc = clock.element.querySelector('path[data-testid="event-arc-a"]');

      clock.setTime(new Date(MORNING.getTime() + 30_000));

      expect(clock.element.querySelector('path[data-testid="event-arc-a"]')).toBe(arc);
    });

    it("rebuilds the arcs once the rolling window has moved into a new minute", () => {
      // Unlike the old fixed 12-hour period, which rebuilt only on rollover, the rolling window
      // (#25) moves continuously — so every calendar minute is a rebuild, whether or not any
      // event's own state changed.
      const clock = build([input("a", 2, 4)]);
      const arc = clock.element.querySelector('path[data-testid="event-arc-a"]');

      clock.setTime(new Date(MORNING.getTime() + 70_000));

      expect(clock.element.querySelector('path[data-testid="event-arc-a"]')).not.toBe(arc);
    });

    it("drops an event once the rolling window has moved past it", () => {
      // The payoff #25 exists for: an event ages off the band as the window slides forward,
      // rather than staying drawn until the next twice-daily rollover.
      const clock = build([input("a", 2, 4)]);
      expect(testIds(arcs(clock.element))).toEqual(["event-arc-a"]);

      clock.setTime(new Date(2026, 7, 15, 10, 30, 0)); // window becomes [7:30, 18:30)

      expect(testIds(arcs(clock.element))).toEqual([]);
    });

    it("brings a future event onto the band as the window advances", () => {
      // The symmetric half of the same payoff: look-ahead is never exhausted the way the fixed
      // period's was near its own end (the issue's own "15 minutes of future left at 11:45").
      const clock = build([input("a", 20, 21)]); // outside the initial [1:00, 12:00) window
      expect(testIds(arcs(clock.element))).toEqual([]);

      clock.setTime(new Date(2026, 7, 15, 13, 30, 0)); // window becomes [10:30, 21:30)

      expect(testIds(arcs(clock.element))).toEqual(["event-arc-a"]);
    });

    it("rebuilds every tick while an event drains, then again once it fully elapses", () => {
      // #28: a still-running event is no longer a static state between rollovers — the boundary
      // moves every second, so the tick can no longer assume nothing changes mid-event either.
      const clock = build([input("lesson", 9.5, 10)]);
      const before = clock.element.querySelector('path[data-arc-part="fill"]');
      expect(before?.getAttribute("fill-opacity")).toBe("0.85");
      expect(clock.element.querySelector('[data-arc-part="outline"]')).toBeNull();

      clock.setTime(new Date(2026, 7, 15, 9, 45, 0));
      const draining = clock.element.querySelector('path[data-arc-part="fill"]');
      expect(draining).not.toBe(before);
      expect(draining?.getAttribute("fill-opacity")).toBe("0.85");
      expect(clock.element.querySelector('[data-arc-part="outline"]')).not.toBeNull();

      clock.setTime(new Date(2026, 7, 15, 9, 50, 0));
      expect(clock.element.querySelector('path[data-arc-part="fill"]')).not.toBe(draining);

      clock.setTime(new Date(2026, 7, 15, 10, 15, 0));
      const after = clock.element.querySelector('path[data-arc-part="fill"]');

      expect(after?.getAttribute("fill-opacity")).toBe("0");
      expect(clock.element.querySelector('[data-arc-part="separator"]')).toBeNull();
      expect(clock.element.querySelector('[data-arc-part="outline"]')).not.toBeNull();
    });

    it("rebuilds the arcs the moment an event finishes, even within the same minute", () => {
      // Elapsed arcs are drawn hollow (#26), so a tick can no longer assume nothing about an arc
      // changes between minute-boundary rebuilds — the elapsed check is a backstop alongside the
      // minute check for exactly this case. Timed to start and end entirely within one calendar
      // minute, and not yet started at build time, so neither the minute check nor drain's
      // in-progress check (#28) is what triggers the rebuild — isolating the elapsed check alone.
      const brief = {
        startDate: new Date(2026, 7, 15, 10, 0, 10).toISOString(),
        endDate: new Date(2026, 7, 15, 10, 0, 40).toISOString(),
      };
      const clock = build(
        [input("brief", 9.5, 10, brief)],
        { time: new Date(2026, 7, 15, 10, 0, 0) }
      );
      const before = clock.element.querySelector('path[data-arc-part="fill"]');
      expect(before?.getAttribute("fill-opacity")).toBe("0.85");
      expect(clock.element.querySelector('[data-arc-part="halo"]')).toBeNull();

      clock.setTime(new Date(2026, 7, 15, 10, 0, 50)); // same minute, event now elapsed
      const after = clock.element.querySelector('path[data-arc-part="fill"]');

      expect(after?.getAttribute("fill-opacity")).toBe("0");
      expect(clock.element.querySelector('[data-arc-part="separator"]')).toBeNull();
      expect(clock.element.querySelector('[data-arc-part="outline"]')).not.toBeNull();
    });

    it("flips the period indicator across noon", () => {
      const clock = build([]);
      expect(clock.element.querySelector('[data-testid="period-indicator"]')?.textContent).toBe(
        "AM"
      );

      clock.setTime(AFTERNOON);

      expect(clock.element.querySelector('[data-testid="period-indicator"]')?.textContent).toBe(
        "PM"
      );
    });
  });

  describe("setEvents", () => {
    it("replaces the arcs", () => {
      const clock = build([input("a", 2, 4)]);

      clock.setEvents([input("b", 5, 6), input("c", 7, 8)]);

      expect(testIds(arcs(clock.element))).toEqual(["event-arc-b", "event-arc-c"]);
    });

    it("clears the labels of events that are gone", () => {
      const clock = build([input("a", 2, 3, { title: LONG_TITLE })]);
      expect(clock.element.querySelector('[data-testid="floating-label-a"]')).not.toBeNull();

      clock.setEvents([]);

      expect(clock.element.querySelector('[data-testid="floating-label-a"]')).toBeNull();
    });
  });

  /**
   * #85's switch, over #34's geometry. The scale change is a redraw of everything — the band's
   * degrees-per-minute, the window it filters against, both numeral rings and both hand lengths —
   * so the cases worth holding are the ones a partial redraw would leave behind.
   */
  describe("setScale", () => {
    it("redraws the band at the other scale's resolution", () => {
      // 20 minutes: 10° on a 12-hour revolution, 120° on a 60-minute one.
      const clock = build([input("a", 4 + 5 / 60, 4 + 25 / 60)]);
      expect(arcSpanDegrees(arcs(clock.element)[0])).toBeCloseTo(10, 3);

      clock.setScale("1h");

      expect(arcSpanDegrees(arcs(clock.element)[0])).toBeCloseTo(120, 3);
    });

    it("redraws the face, which the arcs alone would leave on the old scale", () => {
      // The inner hour ring exists only on the 1-hour dial. `clockFace` resolves its numerals and
      // both hand lengths at construction, so a `setScale` that rebuilt only the arcs would leave a
      // 12-hour face reading a band running twelve times faster — the one picture ADR 0008's whole
      // argument is about, arrived at from inside.
      const clock = build([]);
      const innerRing = () => clock.element.querySelectorAll('[data-testid^="hour-number-inner-"]');
      expect(innerRing()).toHaveLength(0);

      clock.setScale("1h");
      expect(innerRing()).toHaveLength(12);

      clock.setScale("12h");
      expect(innerRing()).toHaveLength(0);
    });

    it("keeps the face last, so the hands still paint over the labels", () => {
      const clock = build([input("a", 2, 3, { title: LONG_TITLE })]);

      clock.setScale("1h");

      expect(testIds(clock.element.children)).toEqual([
        "event-arcs-layer",
        "agenda-leaders-layer",
        "floating-labels-layer",
        "clock-face",
      ]);
    });

    it("draws the face at the current time rather than at the one the dial opened on", () => {
      // The hands would jump back to the load frame otherwise, which is the same class of defect
      // #152 was: two drawings on one page disagreeing about when they are.
      const clock = build([]);
      clock.setTime(AFTERNOON);

      clock.setScale("1h");

      expect(clock.element.getAttribute("aria-label")).toContain("1:00:00 PM");
    });

    it("does nothing when asked for the scale it is already drawing", () => {
      const clock = build([input("a", 4 + 5 / 60, 4 + 25 / 60)]);
      const before = clock.element.querySelector('[data-testid="clock-face"]');

      clock.setScale("12h");

      expect(clock.element.querySelector('[data-testid="clock-face"]')).toBe(before);
      expect(arcSpanDegrees(arcs(clock.element)[0])).toBeCloseTo(10, 3);
    });

    it("keeps the same element, which is the node the host fades", () => {
      // `main.ts` cross-fades one node rather than two dials, so the swap must not replace the SVG.
      const clock = build([]);
      const element = clock.element;

      clock.setScale("1h");

      expect(clock.element).toBe(element);
    });
  });

  describe("live preference setters (#275)", () => {
    it("toggles the second hand in place via setShowSeconds while preserving current time and scale", () => {
      const clock = build([], { showSeconds: true, scale: "1h" });
      clock.setTime(AFTERNOON);
      expect(clock.element.querySelector('[data-testid="second-hand"]')).not.toBeNull();

      clock.setShowSeconds(false);
      expect(clock.element.querySelector('[data-testid="second-hand"]')).toBeNull();
      expect(clock.element.querySelectorAll('[data-testid^="hour-number-inner-"]')).toHaveLength(12);
      expect(clock.element.querySelector('[data-testid="period-indicator"]')?.textContent).toBe("PM");
      expect(testIds(clock.element.children)).toEqual([
        "event-arcs-layer",
        "agenda-leaders-layer",
        "floating-labels-layer",
        "clock-face",
      ]);

      // No-op when unchanged keeps the exact clock face DOM node.
      const faceBefore = clock.element.querySelector('[data-testid="clock-face"]');
      clock.setShowSeconds(false);
      expect(clock.element.querySelector('[data-testid="clock-face"]')).toBe(faceBefore);

      clock.setShowSeconds(true);
      expect(clock.element.querySelector('[data-testid="second-hand"]')).not.toBeNull();
    });

    it("toggles arc and floating-card durations in place via setShowDurations", () => {
      const cardLines = (el: SVGSVGElement, id: string) =>
        [...el.querySelectorAll(`[data-testid^="floating-label-text-${id}-"]`)].map(
          (node) => node.textContent ?? ""
        );
      const clock = build(
        [
          input("wide", 2, 5),
          input("card", 6, 6.5, { title: LONG_TITLE }),
        ],
        { showDurations: true }
      );
      expect(clock.element.querySelector('[data-testid="event-duration-wide"]')).not.toBeNull();
      expect(cardLines(clock.element, "card").slice(-1)).toEqual(["30 min"]);

      clock.setShowDurations(false);
      expect(clock.element.querySelector('[data-testid="event-duration-wide"]')).toBeNull();
      expect(cardLines(clock.element, "card").slice(-1)).not.toEqual(["30 min"]);

      clock.setShowDurations(true);
      expect(clock.element.querySelector('[data-testid="event-duration-wide"]')).not.toBeNull();
      expect(cardLines(clock.element, "card").slice(-1)).toEqual(["30 min"]);
    });
  });

  describe("accessible name", () => {
    it.each([
      [[], "0 events"],
      [[input("a", 2, 4)], "1 event"],
      [[input("a", 2, 4), input("b", 5, 6)], "2 events"],
    ])("counts %#: %s", (events, expected) => {
      expect(build(events).element.getAttribute("aria-label")).toContain(expected);
    });

    it("keeps the stated time current as the clock ticks", () => {
      const clock = build([]);

      clock.setTime(AFTERNOON);

      expect(clock.element.getAttribute("aria-label")).toContain("1:00:00 PM");
    });
  });
});

/**
 * The 1-hour scale (#34). The mode exists because a classroom day is mostly sub-hour events and
 * the 12-hour band draws them all as slivers; these pin that the band actually runs at twelve
 * times the resolution, and against the right window.
 */
describe("analogClock at the 1-hour scale", () => {
  /** MORNING is 4:00, so the 1-hour window is [3:55, 4:50). */
  const oneHour = (events: ClockEventInput[]) => build(events, { scale: "1h" });

  it("draws a 20-minute event at 120° rather than 10°", () => {
    const event = [input("a", 4 + 5 / 60, 4 + 25 / 60)];

    expect(arcSpanDegrees(arcs(oneHour(event).element)[0])).toBeCloseTo(120, 3);
    expect(arcSpanDegrees(arcs(build(event).element)[0])).toBeCloseTo(10, 3);
  });

  /**
   * The complaint #32 was opened about: `MIN_ARC_DEGREES` floors anything under 15 minutes at
   * 7.5°, so on the 12-hour dial a 5-minute and a 15-minute event are drawn *identically*. At 6°
   * per minute the floor stops binding and the two are told apart again.
   */
  it("stops drawing a 5- and a 15-minute event identically", () => {
    const spanAt = (scale: "12h" | "1h", minutes: number) =>
      arcSpanDegrees(
        arcs(build([input("a", 4 + 5 / 60, 4 + (5 + minutes) / 60)], { scale }).element)[0]
      );

    expect(spanAt("12h", 5)).toBeCloseTo(spanAt("12h", 15), 3);
    expect(spanAt("1h", 5)).toBeCloseTo(30, 3);
    expect(spanAt("1h", 15)).toBeCloseTo(90, 3);
  });

  it("shows only what overlaps 5 minutes back and 50 ahead", () => {
    const { element } = oneHour([
      input("in-progress", 3 + 50 / 60, 4 + 10 / 60),
      input("just-ended", 3 + 40 / 60, 3 + 56 / 60),
      input("long-gone", 3, 3 + 30 / 60),
      input("soon", 4 + 30 / 60, 4 + 45 / 60),
      input("beyond", 5, 5 + 30 / 60),
    ]);

    expect(new Set(arcs(element).map((arc) => arc.getAttribute("data-testid")))).toEqual(
      new Set(["event-arc-in-progress", "event-arc-just-ended", "event-arc-soon"])
    );
  });

  it("spans the same 330° band as the 12-hour dial, leaving the same gap", () => {
    const trackSpan = (scale: "12h" | "1h") =>
      arcSpanDegrees(
        build([], { scale }).element.querySelector('[data-testid="window-track"]')!
      );

    expect(trackSpan("1h")).toBeCloseTo(330, 3);
    expect(trackSpan("12h")).toBeCloseTo(330, 3);
  });

  it("passes the scale to the face, which draws the hour numbers on their own ring", () => {
    expect(
      oneHour([]).element.querySelectorAll('[data-testid^="hour-number-inner-"]')
    ).toHaveLength(12);
    expect(build([]).element.querySelectorAll('[data-testid^="hour-number-inner-"]')).toHaveLength(
      0
    );
  });

  /**
   * Every 1-hour window wraps past twelve o'clock unless `now` sits within 5 minutes of the hour,
   * so this is the ordinary case rather than an edge one (#33). An arc on the far side of the wrap
   * must still be drawn the short way round — the failure mode is a 15-minute event painted as
   * 345° of dial.
   */
  it("draws an event past the wrap the short way round", () => {
    const wrapping = analogClock({
      events: [input("a", 5 + 5 / 60, 5 + 20 / 60)],
      time: new Date(2026, 7, 15, 4, 45, 0),
      scale: "1h",
    });

    expect(arcSpanDegrees(arcs(wrapping.element)[0])).toBeCloseTo(90, 3);
  });

  /**
   * `assignRings` rebases every angle onto the window's start before sorting, and defaults that
   * origin to 0 — a no-op only while the window stays inside `[0, 360)`. A 1-hour window at 10:45
   * runs 240°–570°, so rebased onto 0 an event past the wrap sorts *before* one before it, and
   * interval partitioning walked in the wrong order puts two overlapping events on the same ring.
   * The later one is then drawn at identical radii and is invisible — the worst failure this dial
   * has, since an event that is not there cannot be read at any size.
   */
  it("stacks two events that overlap across the top of the hour", () => {
    const wrapping = analogClock({
      events: [input("a", 10 + 50 / 60, 11 + 10 / 60), input("b", 11, 11 + 5 / 60)],
      time: new Date(2026, 7, 15, 10, 45, 0),
      scale: "1h",
    });

    const radii = arcs(wrapping.element).map((arc) => arcRadii(arc));
    expect(radii).toHaveLength(2);
    expect(radii[0].outer).not.toBeCloseTo(radii[1].outer, 3);
    expect(radii[0].inner).not.toBeCloseTo(radii[1].inner, 3);
  });

  it("keeps rebuilding as the window rolls", () => {
    const clock = oneHour([input("a", 4 + 30 / 60, 4 + 45 / 60)]);
    const before = clock.element.querySelector('[data-testid="window-track"]')?.getAttribute("d");

    clock.setTime(new Date(MORNING.getTime() + 70_000));

    expect(clock.element.querySelector('[data-testid="window-track"]')?.getAttribute("d")).not.toBe(
      before
    );
  });
});

/**
 * The board's spare width, granted to the labels (#30 item 1, ADR 0009).
 *
 * The margin is stated from the viewBox, so these are the same numbers the ADR and
 * `docs/brainstorms/2026-08-21-label-placement-fork.md` quote: 50.4 inherited, 172.1 on a 16:10
 * board as it renders, 234.5 on a 16:9 one.
 */
describe("analogClock's label margin", () => {
  const INHERITED = OUTER_RADIUS * 2 * 0.1 - 8;
  const SIXTEEN_NINE = 234.5;

  /** An event every half hour with a title too long for its arc, so cards land all round the dial. */
  const SWEEP = Array.from({ length: 22 }, (_unused, index) =>
    input(`s${index}`, 1 + index / 2, 1 + index / 2 + 25 / 60, { title: LONG_TITLE })
  );

  function cards(margin?: number | null): { x: number; width: number; y: number; height: number }[] {
    const { element } = build(SWEEP, margin === undefined ? {} : { labelMargin: margin });
    const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')];

    expect(rects.length, "no card was drawn").toBeGreaterThan(8);
    return rects.map((rect) => ({
      x: Number(rect.getAttribute("x")),
      width: Number(rect.getAttribute("width")),
      y: Number(rect.getAttribute("y")),
      height: Number(rect.getAttribute("height")),
    }));
  }

  /** How far past the viewBox the widest card reaches, on the horizontal axis alone. */
  function widestReach(margin?: number | null): number {
    return cards(margin).reduce(
      (most, card) => Math.max(most, -card.x, card.x + card.width - SIZE),
      0
    );
  }

  it.each([
    ["nothing passed", undefined],
    ["an explicit null, which is what an unmeasurable page yields", null],
    ["a margin below the inherited allowance, which the floor absorbs", 10],
  ])("keeps the inherited allowance for %s", (_label, margin) => {
    expect(widestReach(margin)).toBeLessThanOrEqual(INHERITED + 1e-9);
  });

  /**
   * The property the whole change exists for, asserted on the drawn output rather than on the
   * geometry it came from: a granted margin has to reach the *renderer*, and the renderer is the
   * layer that converts the viewBox figure into `ClockBox.labelAllowance`.
   */
  it("spends a granted margin, and stays inside it", () => {
    const granted = widestReach(SIXTEEN_NINE);

    expect(granted).toBeGreaterThan(INHERITED);
    expect(granted).toBeLessThanOrEqual(SIXTEEN_NINE + 1e-9);
  });

  /**
   * More characters a line, measured as *fewer lines for the same titles* — which is the property a
   * viewer sees. Not the longest single line: a card at twelve o'clock already has 65 characters a
   * line at the inherited allowance, so the widest line on the dial is capped by the title's own
   * length and does not move. The sides are where the margin is spent.
   */
  it("wraps the same titles onto fewer lines once the margin is granted", () => {
    const lineCount = (margin?: number | null) =>
      build(SWEEP, margin === undefined ? {} : { labelMargin: margin }).element.querySelectorAll(
        '[data-testid^="floating-label-text-"]'
      ).length;

    expect(lineCount(SIXTEEN_NINE)).toBeLessThan(lineCount());
  });

  it("re-grants the margin without rebuilding for an unchanged one", () => {
    const clock = build(SWEEP);
    const before = clock.element.querySelector('[data-testid="floating-labels-layer"]')?.innerHTML;

    clock.setLabelMargin(null);
    expect(
      clock.element.querySelector('[data-testid="floating-labels-layer"]')?.innerHTML
    ).toBe(before);

    clock.setLabelMargin(SIXTEEN_NINE);
    expect(
      clock.element.querySelector('[data-testid="floating-labels-layer"]')?.innerHTML
    ).not.toBe(before);
  });

  /**
   * Vertical reach is `#display`'s padding to pay for and #121's to argue about.
   *
   * **This asserted `granted ≤ inherited`, on the reasoning that "a wider card is a *shorter* one —
   * it needs fewer lines for the same title — so this cannot regress". #183 falsified that**, and
   * the test earned its keep by being an assertion rather than the reasoning: a wider card is
   * shorter, but it also overlaps more neighbours *horizontally*, so the displacement pass has to
   * spread the stack further vertically to separate them. Measured on this sweep of 22 identical
   * over-long titles, granting the margin went from 11.3 units of reach to 42.9.
   *
   * Fewer cards reach at all — three against the inherited allowance's six — and the fixture does
   * not move: worst reach there is 49.08 units at `?now=19:45&freeze=1`, identical before and after,
   * and already further than this sweep reaches. So the comparison retired here was a proxy that
   * stopped tracking the thing it was named for, not a bound being breached.
   *
   * What replaces it is the bound that actually exists and that the old test never asserted: a
   * card's centre stays inside the clamp band, which is the 10% of dial height `Styles.html` sizes
   * the frame from. That is absolute rather than comparative, so it cannot drift with the sweep.
   * The two reach figures are pinned beside it so any future movement in either is still caught —
   * the same "guard on a known regression rather than a fix" the #98 clearance figures are.
   */
  it("keeps every card's centre inside the frame the page reserves", () => {
    const allowance = (SIZE - 16) * 0.1;

    for (const margin of [undefined, SIXTEEN_NINE]) {
      for (const card of cards(margin)) {
        const centre = card.y + card.height / 2;

        expect(centre).toBeGreaterThanOrEqual(8 - allowance - 1e-9);
        expect(centre).toBeLessThanOrEqual(SIZE - 8 + allowance + 1e-9);
      }
    }
  });

  it("reaches 11.3 units past the dial box unmargined and 39.2 with 16:9 granted on the ring (#230)", () => {
    const tallest = (margin?: number | null) => {
      const { element } = build(SWEEP, {
        labelPlacement: "ring",
        ...(margin === undefined ? {} : { labelMargin: margin }),
      });
      const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
        (rect) => ({
          y: Number(rect.getAttribute("y")),
          height: Number(rect.getAttribute("height")),
        })
      );
      return rects.reduce((most, card) => Math.max(most, -card.y, card.y + card.height - SIZE), 0);
    };

    expect(tallest()).toBeCloseTo(11.3, 1);
    expect(tallest(SIXTEEN_NINE)).toBeCloseTo(39.2, 1);
  });

});

/**
 * README's ring-thickness figures, asserted against the dial that produces them.
 *
 * #150 put `15.56`, `75.92` and `35.68` into README prose and guarded none of them — in the file
 * `clock-pin.test.ts` already reads through `?raw` for exactly this reason, whose docstring says
 * "prose is the copy nothing checks … That was the second time in two days". Move
 * `ARC_BAND_RATIO`, `RING_GAP_RATIO` or `MIN_RING_THICKNESS_RATIO` and every other spec stays green
 * while README goes on telling a reviewer to reach for a 35.68-unit ring that no longer exists
 * (#153).
 *
 * Read off the rendered `d` attributes rather than recomputed from the ratios: a second copy of
 * `(band − (depth − 1) × gap) / depth` here would keep agreeing with README after the renderer's
 * own formula had moved, which is the failure one level down.
 */
describe("the ring thicknesses README states in prose", () => {
  /** The 12-hour fixture at load, which is the dial README's figures describe. */
  const FIXTURE_ANCHOR = new Date(2026, 7, 18, 4, 0, 0, 0);
  const FIXTURE_NOW = new Date(FIXTURE_ANCHOR.getTime() + 3 * 60 * 60 * 1000);

  function thicknessOf(id: string): number {
    const { element } = analogClock({
      events: sampleEvents(FIXTURE_ANCHOR),
      time: FIXTURE_NOW,
    });
    const arc = element.querySelector(`path[data-testid="event-arc-${id}"]`);
    if (!arc) throw new Error(`the fixture no longer draws an arc "${id}"`);

    const { outer, inner } = arcRadii(arc);
    return outer - inner;
  }

  /**
   * Same reader as `clock-pin.test.ts`'s, and deliberately a copy of the *helper* rather than of
   * any figure: a reworded sentence has to fail loudly here, not silently assert nothing.
   */
  function readmeSays(pattern: RegExp): RegExpExecArray {
    const found = pattern.exec(readme);

    if (!found) {
      throw new Error(
        `README no longer carries ${pattern} — the sentence moved or was reworded, so this guard ` +
          `is asserting nothing. Fix the pattern or restore the figures.`
      );
    }
    return found;
  }

  it("draws the draining arc and a lone arc at the two widths README names", () => {
    const [, clustered, lone] = readmeSays(
      /renders at that\s+cluster's ([\d.]+)-unit ring rather than a lone arc's ([\d.]+)/
    );

    // "n" 🟡 Tidy Up and Line Up — the drain in the default picture — and "d" 🟡 🍽️ Lunch, the
    // isolated arc the fixture carries precisely so a whole-band width is on screen beside it.
    expect(thicknessOf("n")).toBeCloseTo(Number(clustered), 1);
    expect(thicknessOf("d")).toBeCloseTo(Number(lone), 1);
  });

  it("draws the unconfounded drain at the width README sends a reviewer to", () => {
    const [, twoDeep] = readmeSays(/⚫ Staff Debrief draws it\s+at ([\d.]+) units, clear of the cluster/);

    // "w" ⚫ Staff Debrief, two deep with 🟤 ⚽ — the pin README points at for drain geometry.
    expect(thicknessOf("w")).toBeCloseTo(Number(twoDeep), 1);
  });

  /**
   * The claim that makes the two figures above mean anything: the thin one is thin *because* it is
   * in the cluster. Without this, both could drift to the same number and the prose would still
   * parse.
   */
  it("keeps the drain thinner than the arc it sends a reviewer to instead", () => {
    expect(thicknessOf("n")).toBeLessThan(thicknessOf("w"));
    expect(thicknessOf("w")).toBeLessThan(thicknessOf("d"));
  });
});

/**
 * #138 promoted default: cards confined to two side sectors ([45°, 135°] and its mirror) at the
 * board-solved `bandClearingLocus`, with `?labels=ring` and `?locus=<number>|wide|clear` retained
 * as overrides for comparison and fallback.
 */
describe("analogClock's side placement default (#138)", () => {
  /**
   * The grant these specs stand in for, **measured rather than quoted**: 244.1 units at 1920×1080
   * and 175.0 at 1920×1200, panel drawn and `#status` hidden, read off the built preview by dividing
   * the dial's own spare width by its 1.38966 px/unit scale. #213's pair, and the pair the plan's
   * locus tables are computed at.
   *
   * Not the 234.5 / 172.1 the block above still carries. Those are the superseded figures the fourth
   * amendment to ADR 0009 tells a reader to stop briefing this spike off — they are the same
   * quantity 8.4% low, because a margin is a count of viewBox units and ADR 0008's bar changed the
   * dial's rendered size. Every radius derived here would be understated by the same 8.4%, which is
   * precisely the error the plan opens by correcting.
   */
  const SIXTEEN_NINE = 244.1;
  const SIXTEEN_TEN = 175.0;
  const RING_LOCUS = OUTER_RADIUS * 1.02;

  /** An event every half hour with a title too long for its arc, so cards land all round the dial. */
  const SWEEP = Array.from({ length: 22 }, (_unused, index) =>
    input(`s${index}`, 1 + index / 2, 1 + index / 2 + 25 / 60, { title: LONG_TITLE })
  );

  function labelsLayer(overrides: Partial<AnalogClockParams>): string {
    return (
      build(SWEEP, overrides).element.querySelector('[data-testid="floating-labels-layer"]')
        ?.innerHTML ?? ""
    );
  }

  /**
   * Each card's centre offset from the dial's vertical axis.
   *
   * The horizontal axis and not the bearing, because the bearing of a *drawn* card is not the
   * bearing it was placed at: the displacement pass moves a centre vertically (#134), which rotates
   * it off the locus. `x` is untouched by that, so `|x − cx|` is the one reading that still answers
   * for the placement rather than for the pass after it.
   */
  function horizontalOffsets(overrides: Partial<AnalogClockParams>): number[] {
    const { element } = build(SWEEP, { labelMargin: SIXTEEN_NINE, ...overrides });
    const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')];

    expect(rects.length, "no card was drawn").toBeGreaterThan(8);
    return rects.map((rect) =>
      Math.abs(Number(rect.getAttribute("x")) + Number(rect.getAttribute("width")) / 2 - CX)
    );
  }

  /**
   * Each card's closest approach to the dial's centre — the reading #98 is about, and the one a
   * horizontal offset cannot give: a card enters the band by its nearest *corner*, so the quantity
   * is the distance from the centre to the rect rather than to its inner edge.
   */
  function cardClearances(overrides: Partial<AnalogClockParams>): number[] {
    const { element } = build(SWEEP, { labelMargin: SIXTEEN_NINE, ...overrides });
    const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')];

    expect(rects.length, "no card was drawn").toBeGreaterThan(8);
    return rects.map((rect) => {
      const x = Number(rect.getAttribute("x"));
      const y = Number(rect.getAttribute("y"));
      const width = Number(rect.getAttribute("width"));
      const height = Number(rect.getAttribute("height"));

      return Math.hypot(
        Math.max(x - CX, CX - (x + width), 0),
        Math.max(y - CY, CY - (y + height), 0)
      );
    });
  }

  it("defaults to side placement at the band-clearing locus", () => {
    expect(labelsLayer({ labelMargin: SIXTEEN_NINE })).toBe(
      labelsLayer({ labelMargin: SIXTEEN_NINE, labelPlacement: "sides", labelLocus: "clear" })
    );
  });

  it("keeps the legacy ring at its shipped locus when asked via labelPlacement: 'ring'", () => {
    expect(labelsLayer({ labelMargin: SIXTEEN_NINE, labelPlacement: "ring" })).toBe(
      labelsLayer({ labelMargin: SIXTEEN_NINE, labelPlacement: "ring", labelLocus: null })
    );
    expect(labelsLayer({ labelMargin: SIXTEEN_NINE, labelPlacement: "ring" })).not.toBe(
      labelsLayer({ labelMargin: SIXTEEN_NINE })
    );
  });

  it("keeps every card out of the wedge at twelve and six", () => {
    // A card at the sector's own edge sits at `R·sin 45°` from the axis; anything nearer the axis
    // than that is in the wedge the spike exists to empty.
    const edge = RING_LOCUS * Math.sin(Math.PI / 4);

    for (const offset of horizontalOffsets({ labelPlacement: "sides" })) {
      expect(offset).toBeGreaterThanOrEqual(edge - 1e-6);
    }
  });

  it("is a real change: the ring does put cards in that wedge", () => {
    // Without this the assertion above could pass on a dial that draws no card near the axis
    // anyway, and the spike would be measuring the fixture rather than the placement.
    const edge = RING_LOCUS * Math.sin(Math.PI / 4);

    expect(Math.min(...horizontalOffsets({ labelPlacement: "ring" }))).toBeLessThan(edge);
  });

  it("uses both sides rather than piling one", () => {
    const { element } = build(SWEEP, {
      labelMargin: SIXTEEN_NINE,
      labelPlacement: "sides",
    });
    const centres = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
      (rect) => Number(rect.getAttribute("x")) + Number(rect.getAttribute("width")) / 2
    );

    expect(centres.some((x) => x > CX)).toBe(true);
    expect(centres.some((x) => x < CX)).toBe(true);
  });

  it("moves every card outward for a wider locus", () => {
    const ring = horizontalOffsets({ labelPlacement: "sides", labelLocus: null });
    const wider = horizontalOffsets({ labelPlacement: "sides", labelLocus: 380 });

    expect(Math.max(...wider)).toBeGreaterThan(Math.max(...ring));
    expect(Math.min(...wider)).toBeGreaterThan(Math.min(...ring));
  });

  it("derives 'wide' from the granted margin, which is what makes it track the board", () => {
    // ADR 0009's circle is the midpoint of the band's outer edge and the board's: at the measured
    // 244.1-unit grant that is (292 + 544.1) / 2 = 418.05, and at 175.0 it is 383.5 — the two the
    // plan's tables walk.
    const nine = Math.max(...horizontalOffsets({ labelPlacement: "sides", labelLocus: "wide" }));
    const ten = Math.max(
      ...horizontalOffsets({ labelPlacement: "sides", labelLocus: "wide", labelMargin: SIXTEEN_TEN })
    );

    expect(nine).toBeGreaterThan(ten);
  });

  it("falls back to the ring locus for 'wide' on a page that could not measure a board", () => {
    expect(labelsLayer({ labelLocus: "wide" })).toBe(labelsLayer({ labelLocus: null }));
  });

  /**
   * The claim README and two docstrings made about `wide` until a render checked it: that ADR 0009's
   * circle is *the band-clearing one*. It is not, and the reason is not the ADR's three-o'clock
   * premise — it is that the ADR solves for a card of width `m + 8` and the shipped rule sizes a card
   * to the whole granted margin, so the card that actually lands there is far wider than the one the
   * radius was solved for and its inner edge reaches back over the band.
   *
   * Asserted as an inequality against the band rather than at a fixed figure: the point is the
   * direction of the error, and pinning 246.8 would make this fail on any legitimate change to card
   * sizing while saying nothing more.
   */
  it("does not clear the band at 'wide', which is what the ADR's circle is named for", () => {
    // The band's outer edge is `OUTER_RADIUS` itself — arcs are drawn outward from it (#74).
    const bandOuter = OUTER_RADIUS;
    const clearances = cardClearances({ labelPlacement: "sides", labelLocus: "wide" });

    expect(Math.min(...clearances)).toBeLessThan(bandOuter);
  });

  /**
   * And the radius that does clear it, so the pair reads as a measurement rather than as a complaint
   * about `wide`. 452 is the figure the plan's table lands on for the measured 16:9 grant.
   */
  it("clears the band at the radius measured for it", () => {
    // The band's outer edge is `OUTER_RADIUS` itself — arcs are drawn outward from it (#74).
    const bandOuter = OUTER_RADIUS;
    const clearances = cardClearances({ labelPlacement: "sides", labelLocus: 452 });

    expect(Math.min(...clearances)).toBeGreaterThanOrEqual(bandOuter);
  });

  it("applies the locus to the ring as well, so the fork can be walked either way", () => {
    expect(labelsLayer({ labelPlacement: "ring", labelLocus: 380 })).not.toBe(
      labelsLayer({ labelPlacement: "ring" })
    );
  });

  /**
   * `?locus=clear` is the arm the maintainer's ranking selects — no card over an arc's content —
   * and the reason it is a *name* rather than a number the reviewer could type. A typed 452 clears
   * at 16:9 and costs 16:10 all but two characters a line; the solved radius tracks the board.
   */
  it("clears the band at the solved locus, on either board's grant", () => {
    // The band's outer edge is `OUTER_RADIUS` itself — arcs are drawn outward from it (#74).
    for (const margin of [SIXTEEN_NINE, 175.0]) {
      const clearances = cardClearances({
        labelPlacement: "sides",
        labelLocus: "clear",
        labelMargin: margin,
      });

      expect(Math.min(...clearances)).toBeGreaterThanOrEqual(OUTER_RADIUS);
    }
  });

  it("solves further out than 'wide', which is what the 45.2 units were", () => {
    const wide = cardClearances({ labelPlacement: "sides", labelLocus: "wide" });
    const clear = cardClearances({ labelPlacement: "sides", labelLocus: "clear" });

    expect(Math.min(...wide)).toBeLessThan(OUTER_RADIUS);
    expect(Math.min(...clear)).toBeGreaterThan(Math.min(...wide));
  });

  it("falls back to the ring locus for 'clear' on a board too narrow to hold one", () => {
    // Below ADR 0009's 75.4-unit knee the clearing radius lands past the board's own edge, and
    // `bandClearingLocus` answers null rather than putting a card off-screen.
    expect(labelsLayer({ labelLocus: "clear", labelMargin: 50.4 })).toBe(
      labelsLayer({ labelLocus: null, labelMargin: 50.4 })
    );
  });

  /**
   * The property the renders found and no table predicted: **a widened locus is only usable on the
   * sides.** Measured on the fixture at the three pins #138 names, 1920×1080 and 1920×1200 with
   * `#status` hidden — every radius above the shipped one leaves cards overlapping on the ring (4
   * pairs across the three pins from R = 320 upward, one of them hiding 339.4 × 32.6 units of a
   * title at `?now=19:00&freeze=1`) and **none at all on the sides, at every radius tested**.
   *
   * The mechanism is the mismatched budget #138 is built on, arriving as the thing that decides the
   * fork rather than as the thing that motivates it: a wider card needs more vertical separation, the
   * ring has none to give at twelve and six, and `displaceVertically` runs out of band. So the locus
   * is what recovers the titles and clears the band, and side placement is what makes a locus that
   * does either one survivable.
   *
   * Counted as pairs rather than asserted card by card, and the ring half is asserted too: without
   * it this would pass on a dial that draws no colliding card at all and would be measuring the
   * fixture instead of the placement.
   */
  it("leaves no card overlapping at a widened locus, where the ring does", () => {
    /** The fixture at one of #138's pins, anchored the way `?now=HH:00&freeze=1` anchors it. */
    const overlappingPairs = (hour: number, overrides: Partial<AnalogClockParams>): number => {
      const at = new Date(2026, 7, 18, hour, 0, 0, 0);
      const { element } = analogClock({
        events: sampleEvents(fixtureAnchor(null, at)),
        time: at,
        labelMargin: SIXTEEN_NINE,
        ...overrides,
      });
      const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
        (rect) => ({
          x: Number(rect.getAttribute("x")),
          y: Number(rect.getAttribute("y")),
          width: Number(rect.getAttribute("width")),
          height: Number(rect.getAttribute("height")),
        })
      );

      expect(rects.length, `no card was drawn at ${hour}:00`).toBeGreaterThan(3);
      return rects.filter((rect, index) =>
        rects.some((other, otherIndex) => otherIndex > index && rectsOverlap(rect, other))
      ).length;
    };

    for (const hour of [11, 13, 19]) {
      expect(overlappingPairs(hour, { labelPlacement: "sides", labelLocus: 380 })).toBe(0);
    }
    expect(
      [11, 13, 19].reduce(
        (total, hour) => total + overlappingPairs(hour, { labelPlacement: "ring", labelLocus: 380 }),
        0
      )
    ).toBeGreaterThan(0);
  });

  /**
   * How far the deepest connector runs *inside* the band, where it cuts over the arcs.
   *
   * Sampled along the segment rather than solved: a chord's minimum radius has a closed form, but
   * what matters is the arc-length spent below `OUTER_RADIUS`, and the segment can enter and leave.
   * 2000 samples put the quantisation at ~0.1 units on the longest connector the dial draws.
   */
  function deepestConnectorIntrusion(hour: number, overrides: Partial<AnalogClockParams>): number {
    const at = new Date(2026, 7, 18, hour, 0, 0, 0);
    const { element } = analogClock({
      events: sampleEvents(fixtureAnchor(null, at)),
      time: at,
      labelMargin: SIXTEEN_NINE,
      ...overrides,
    });
    const connectors = [
      ...element.querySelectorAll('[data-testid^="floating-label-connector-"]'),
    ];

    expect(connectors.length, `no connector was drawn at ${hour}:00`).toBeGreaterThan(3);

    return Math.max(
      ...connectors.map((line) => {
        const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) =>
          Number(line.getAttribute(name))
        );
        const steps = 2000;
        const step = Math.hypot(x2 - x1, y2 - y1) / steps;
        let inside = 0;
        for (let index = 0; index < steps; index += 1) {
          const t = (index + 0.5) / steps;
          const radius = Math.hypot(x1 + (x2 - x1) * t - CX, y1 + (y2 - y1) * t - CY);
          if (radius < OUTER_RADIUS) inside += step;
        }
        return inside;
      })
    );
  }

  /**
   * #138 predicted a connector cutting across the band under side placement, the issue's later
   * corrections withdrew the prediction, and the renders put it back — but **only at the narrow end
   * of the locus range**, which is the part neither the issue nor the plan had separated.
   *
   * Measured on the fixture at `?now=11:00&freeze=1` and the 244.1-unit grant: **129.8 units of
   * connector inside the band, across 25.9° of it.** That is the shipped locus, so it is what
   * `?labels=sides` alone draws, and it is the measured half of "at today's radius the sides are a
   * plain regression".
   *
   * **Only that one reading is asserted, and the reason is a limit of this suite.** How intrusion
   * moves with the locus is not measurable here: jsdom has no text metrics, so a card is sized from
   * the fallback rather than from its title, and the sequence it computes (127.0 → 103.4 → 0.0 at
   * R = 297.84 / 340 / 452) is monotone where the browser's is not — 129.8 → 48.9 → 60.7, the
   * band-clearing locus *worse* than the middle one, because a connector has to reach an arc that is
   * inside the band however far out its card sits. Asserting the ordering would encode jsdom's
   * fiction and pass forever; the browser sweep on the PR is the record for the shape.
   *
   * Held at all because both earlier claims about this were wrong in opposite directions — #138
   * predicted the crossing, its corrections withdrew it — and neither was measured.
   */
  it("drives a connector deep into the band at the shipped locus", () => {
    expect(
      deepestConnectorIntrusion(11, { labelPlacement: "sides", labelLocus: RING_LOCUS })
    ).toBeGreaterThan(100);
  });

  const FIXTURE_PINS: ReadonlyArray<readonly [number, number]> = [
    [11, 0],
    [13, 0],
    [19, 0],
    [3, 0],
    [4, 15],
  ];

  const readLabelRects = (root: SVGSVGElement) =>
    [...root.querySelectorAll('[data-testid^="floating-label-rect-"]')].map((rect) => ({
      id: rect.getAttribute("data-testid")?.replace("floating-label-rect-", "") ?? "",
      x: Number(rect.getAttribute("x")),
      y: Number(rect.getAttribute("y")),
      width: Number(rect.getAttribute("width")),
      height: Number(rect.getAttribute("height")),
    }));

  const bandDistance = (r: { x: number; y: number; width: number; height: number }) =>
    Math.hypot(
      Math.max(r.x - CX, CX - (r.x + r.width), 0),
      Math.max(r.y - CY, CY - (r.y + r.height), 0)
    );

  const drawFixturePin = (hour: number, minute: number, labelMargin: number) => {
    const at = new Date(2026, 7, 18, hour, minute, 0, 0);
    return analogClock({ events: sampleEvents(fixtureAnchor(null, at)), time: at, labelMargin })
      .element;
  };

  /** #117 / #138 Q1.3: every connector draws visible pixels strictly outside its card rect. */
  it.each([
    ["16:9", SIXTEEN_NINE],
    ["16:10", SIXTEEN_TEN],
  ])("draws visible connectors outside every card rect under default placement on %s (#117)", (_board, margin) => {
    for (const [hour, minute] of FIXTURE_PINS) {
      const element = drawFixturePin(hour, minute, margin);
      const rects = readLabelRects(element);
      expect(rects.length, `no card drawn at ${hour}:${minute}`).toBeGreaterThan(3);

      for (const { id, x, y, width, height } of rects) {
        const line = element.querySelector(`[data-testid="floating-label-connector-${id}"]`);
        expect(line, `missing connector for ${id}`).not.toBeNull();

        const x1 = Number(line?.getAttribute("x1"));
        const y1 = Number(line?.getAttribute("y1"));
        const x2 = Number(line?.getAttribute("x2"));
        const y2 = Number(line?.getAttribute("y2"));

        const anchorInside = x1 >= x && x1 <= x + width && y1 >= y && y1 <= y + height;
        expect(anchorInside, `anchor inside card rect for ${id} at ${hour}:${minute}`).toBe(false);

        const onVerticalEdge =
          (Math.abs(x2 - x) < 0.01 || Math.abs(x2 - (x + width)) < 0.01) &&
          y2 >= y - 0.01 &&
          y2 <= y + height + 0.01;
        const onHorizontalEdge =
          (Math.abs(y2 - y) < 0.01 || Math.abs(y2 - (y + height)) < 0.01) &&
          x2 >= x - 0.01 &&
          x2 <= x + width + 0.01;
        expect(onVerticalEdge || onHorizontalEdge, `connector not on edge for ${id}`).toBe(true);
        expect(Math.hypot(x2 - x1, y2 - y1), `connector length for ${id}`).toBeGreaterThan(10);
      }
    }
  });

  const cardsOverlap = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number }
  ) =>
    // 0.001u tolerance matches roundCoord(4 decimals) on abutting edges.
    a.x < b.x + b.width - 0.001 &&
    b.x < a.x + a.width - 0.001 &&
    a.y < b.y + b.height - 0.001 &&
    b.y < a.y + a.height - 0.001;

  /** #138 Q1.2: both 16:9 and 16:10 achieve 0 band covers and 0 card overlaps across fixture pins. */
  it.each([
    ["16:9", SIXTEEN_NINE],
    ["16:10", SIXTEEN_TEN],
  ])("achieves 0 band covers and 0 card overlaps across fixture pins on %s", (_board, margin) => {
    for (const [hour, minute] of FIXTURE_PINS) {
      const rects = readLabelRects(drawFixturePin(hour, minute, margin));
      expect(rects.length).toBeGreaterThan(3);

      for (let i = 0; i < rects.length; i += 1) {
        expect(bandDistance(rects[i]), `band cover at ${hour}:${minute}`).toBeGreaterThanOrEqual(
          OUTER_RADIUS - 1e-6
        );

        for (let j = i + 1; j < rects.length; j += 1) {
          expect(cardsOverlap(rects[i], rects[j]), `card overlap at ${hour}:${minute}`).toBe(false);
        }
      }
    }
  });

  /** Regression for #138 Q1.4 notice-on margin inflation; see `noticeFreeDialBox` and plan Q1.4. */
  it("reproduces the notice-on inflation trap at raw 345.0u and avoids it at notice-free 244.1u (#138 Q1.4)", () => {
    const at = new Date(2026, 7, 18, 19, 0, 0, 0);
    const pin = { origin: at, frozen: true, displaced: true };
    const view = dialWindow(at, dialScale("12h"));
    const events = recurringSampleEvents(TWELVE_HOUR_FIXTURE, fixtureAnchor(pin, at), view);

    const measure = (labelMargin: number, labelLocus: AnalogClockParams["labelLocus"]) => {
      const rects = readLabelRects(analogClock({ events, time: at, labelMargin, labelLocus }).element);
      const maxWidth = Math.max(...rects.map((r) => r.width));
      const minDist = Math.min(...rects.map(bandDistance));
      const maxVerticalReach = Math.max(...rects.map((r) => Math.max(-r.y, r.y + r.height - SIZE)));
      return { maxWidth, minDist, maxVerticalReach };
    };

    const rawFixed = measure(345.0, 452);
    expect(rawFixed.maxWidth).toBeCloseTo(429.5, 1);
    expect(rawFixed.minDist).toBeLessThan(OUTER_RADIUS);

    const rawClear = measure(345.0, "clear");
    const stableClear = measure(SIXTEEN_NINE, "clear");
    expect(rawClear.maxWidth).toBeGreaterThan(400);
    expect(rawClear.maxWidth).toBeGreaterThan(stableClear.maxWidth);
    // #70 promotes the 4-deep cluster out to floating cards (10 cards total at 19:00), so the
    // unfixed raw-margin inflation pushes the stacked side pile past 55u while notice-free stays
    // strictly inside it.
    expect(rawClear.maxVerticalReach).toBeGreaterThan(stableClear.maxVerticalReach);

    expect(stableClear.minDist).toBeGreaterThanOrEqual(OUTER_RADIUS);
    expect(stableClear.maxVerticalReach).toBeLessThan(55);
    expect(stableClear.maxWidth).toBeLessThan(400);
  });

  it("targets horizontal connectors (y1 ≈ y2) for uncrowded side cards on 16:9", () => {
    const { element } = build(
      [
        input("upperRight", 1.2, 1.7, { title: LONG_TITLE }),
        input("lowerLeft", 7.0, 7.5, { title: LONG_TITLE }),
      ],
      { labelMargin: SIXTEEN_NINE }
    );

    for (const id of ["upperRight", "lowerLeft"]) {
      const line = element.querySelector(`[data-testid="floating-label-connector-${id}"]`);
      expect(line, `missing connector for ${id}`).not.toBeNull();
      const y1 = Number(line?.getAttribute("y1"));
      const y2 = Number(line?.getAttribute("y2"));
      expect(Math.abs(y1 - y2)).toBeLessThan(0.01);
    }
  });

  /** #138 Q1.3: `displaceVertically` remains active as a safety net when a side sector saturates. */
  it("keeps displaceVertically as a safety net when a side sector saturates", () => {
    const crowdedRight = Array.from({ length: 8 }, (_unused, index) =>
      input(`r${index}`, 1.2 + index * 0.4, 1.6 + index * 0.4, { title: PILE_TITLE })
    );
    const rects = readLabelRects(build(crowdedRight, { labelMargin: SIXTEEN_NINE }).element);

    expect(rects).toHaveLength(8);
    for (let i = 0; i < rects.length; i += 1) {
      expect(rects[i].x + rects[i].width / 2).toBeGreaterThan(CX);
      for (let j = i + 1; j < rects.length; j += 1) {
        expect(rectsOverlap(rects[i], rects[j])).toBe(false);
      }
    }
  });

  /**
   * #180 merge-fallback gating sweep: 24 half-hour pins across 16:9 (1920x1080) and 16:10
   * (1920x1200) on the real fixture with #138 + #146 + #172 + dynamic L/R agenda.
   */
  it.each([
    ["1920x1080 (16:9)", 1920, 1080],
    ["1920x1200 (16:10)", 1920, 1200],
  ])("passes #180 24-pin gating invariants on %s with dynamic L/R vs fixed right", (_label, vw, vh) => {
    const padding = (Math.min(vw, vh) * 7.3) / 100;
    const barHeight = Math.max(53.6, (vh * 8.2) / 100);
    const board = { width: vw - 2 * padding, height: vh - barHeight - 2 * padding };
    const panelLayout = choosePanelMode(board, SIZE, LABEL_MARGIN_KNEE_UNITS);
    expect(panelLayout).not.toBeNull();
    const { mode, widthUnits } = panelLayout!;
    const panelPx = (board.height * widthUnits) / SIZE;
    const dialBox = { width: board.width - panelPx, height: board.height };
    const labelMargin = labelMarginUnits(dialBox, board.width, SIZE, widthUnits)!;
    const scale = dialScale("12h");

    const runSweep = (preference: "auto" | "right") => {
      let currentSide: "right" | "left" = "right";
      let totalLeaders = 0;
      let totalOrphans = 0;
      let totalOverlaps = 0;
      let totalBandCovers = 0;
      let peakSideOccupancy = 0;

      for (let step = 0; step < 24; step += 1) {
        const hour = Math.floor(step / 2);
        const minute = (step % 2) * 30;
        const at = new Date(2026, 7, 18, hour, minute, 0, 0);
        const pin = { origin: at, frozen: true, displaced: true };
        const view = dialWindow(at, scale);
        const periodStart = dialOrigin(at, scale);
        const events = recurringSampleEvents(TWELVE_HOUR_FIXTURE, fixtureAnchor(pin, at), view);

        const panel = agendaPanel({ events, time: at, mode });
        const upcomingAngles = agendaUpcomingMidpointAngles(
          events,
          at,
          panel.namedIds(),
          periodStart,
          scale.periodMinutes,
          view.windowStart,
          view.windowEnd
        );
        currentSide = chooseAgendaSide({ preference, currentSide, upcomingAngles });
        panel.setAgendaSide(currentSide);
        const anchors = panel.cardAnchors();

        const baseline = analogClock({
          events,
          time: at,
          labelMargin,
          panelAnchors: () => null,
        }).element;
        const baselineIds = new Set(readLabelRects(baseline).map((r) => r.id));

        const { element } = analogClock({
          events,
          time: at,
          labelMargin,
          agendaSide: currentSide,
          panelAnchors: () => anchors,
        });

        const rects = readLabelRects(element);
        const rectIds = new Set(rects.map((r) => r.id));
        const leaderEls = [...element.querySelectorAll('[data-testid^="agenda-leader-"]')];
        const leaderIds = new Set(
          leaderEls.map((el) => el.getAttribute("data-testid")?.replace("agenda-leader-", "") ?? "")
        );

        for (const id of baselineIds) {
          const inRects = rectIds.has(id);
          const inLeaders = leaderIds.has(id);
          expect(inRects && inLeaders).toBe(false);
          if (!inRects && !inLeaders) totalOrphans += 1;
        }

        totalLeaders += leaderIds.size;
        if (currentSide === "left") {
          expect(leaderEls).toHaveLength(0);
        }
        const edgeX = SIZE + labelMargin;

        for (const line of leaderEls) {
          const id = line.getAttribute("data-testid")?.replace("agenda-leader-", "") ?? "";
          const x1 = Number(line.getAttribute("x1"));
          const y1 = Number(line.getAttribute("y1"));
          const x2 = Number(line.getAttribute("x2"));
          const y2 = Number(line.getAttribute("y2"));
          expect(clearsTangentWindow({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: CX, y: CY })).toBe(
            true
          );
          for (const rect of rects) {
            expect(segmentIntersectsRect({ x: x1, y: y1 }, { x: x2, y: y2 }, rect)).toBe(false);
          }
          const card = anchors.get(id)!;
          expect(x2).toBeCloseTo(edgeX + card.x, 3);
          expect(y2).toBeCloseTo(card.y + card.height / 2, 3);
        }

        let leftCount = 0;
        let rightCount = 0;
        for (let i = 0; i < rects.length; i += 1) {
          if (rects[i].x + rects[i].width / 2 < CX) leftCount += 1;
          else rightCount += 1;

          if (bandDistance(rects[i]) < OUTER_RADIUS - 1e-6) totalBandCovers += 1;
          for (let j = i + 1; j < rects.length; j += 1) {
            if (cardsOverlap(rects[i], rects[j])) totalOverlaps += 1;
          }
        }
        peakSideOccupancy = Math.max(peakSideOccupancy, leftCount, rightCount);
      }

      return {
        totalLeaders,
        totalOrphans,
        totalOverlaps,
        totalBandCovers,
        peakSideOccupancy,
      };
    };

    const autoStats = runSweep("auto");
    const fixedRightStats = runSweep("right");

    expect(autoStats.totalOrphans).toBe(0);
    expect(fixedRightStats.totalOrphans).toBe(0);
    expect(autoStats.totalOverlaps).toBe(0);
    expect(fixedRightStats.totalOverlaps).toBe(0);
    expect(autoStats.totalBandCovers).toBe(0);
    expect(fixedRightStats.totalBandCovers).toBe(0);
    // Option O3 (#267) suppresses left-side leaders, so auto emits only right-side leaders
    // (0 on 1920x1080's 24 half-hour pins where fixed-right is already 0; 4 on 1920x1200).
    expect(autoStats.totalLeaders).toBeLessThanOrEqual(fixedRightStats.totalLeaders);
    if (vh === 1200) {
      expect(autoStats.totalLeaders).toBeGreaterThan(0);
    }
    // #70 promotes all 5 members of the 4-deep cluster into the card/leader pipeline, and #212 adds
    // the unified 1h sub-hour stress cases (t, u, v, shortened x), raising peak single-side
    // occupancy from 8 to 10 while preserving 0 overlaps, 0 band covers, and 0 orphans.
    expect(autoStats.peakSideOccupancy).toBeLessThanOrEqual(10);
  });

  it.each([
    ["1920x1080 (16:9)", 1920, 1080],
    ["1920x1200 (16:10)", 1920, 1200],
  ])("passes 1h unified-fixture invariants (0 overlaps, 0 band covers, 0 orphans) on %s (#212)", (_label, vw, vh) => {
    const padding = (Math.min(vw, vh) * 7.3) / 100;
    const barHeight = Math.max(53.6, (vh * 8.2) / 100);
    const board = { width: vw - 2 * padding, height: vh - barHeight - 2 * padding };
    const panelLayout = choosePanelMode(board, SIZE, LABEL_MARGIN_KNEE_UNITS)!;
    const panelPx = (board.height * panelLayout.widthUnits) / SIZE;
    const dialBox = { width: board.width - panelPx, height: board.height };
    const labelMargin = labelMarginUnits(dialBox, board.width, SIZE, panelLayout.widthUnits)!;
    const scale1h = ONE_HOUR_SCALE;

    let currentSide: "right" | "left" = "right";
    for (const [hour, minute] of [...FIXTURE_PINS, [2, 0] as const]) {
      const at = new Date(2026, 7, 18, hour, minute, 0, 0);
      const pin = { origin: at, frozen: true, displaced: true };
      const view = dialWindow(at, scale1h);
      const periodStart = dialOrigin(at, scale1h);
      const events = recurringSampleEvents(demoFixture("1h"), fixtureAnchor(pin, at, "1h"), view);

      const panel = agendaPanel({ events, time: at, mode: panelLayout.mode });
      const upcomingAngles = agendaUpcomingMidpointAngles(
        events,
        at,
        panel.namedIds(),
        periodStart,
        scale1h.periodMinutes,
        view.windowStart,
        view.windowEnd
      );
      currentSide = chooseAgendaSide({ preference: "auto", currentSide, upcomingAngles });
      panel.setAgendaSide(currentSide);
      const anchors = panel.cardAnchors();

      const baseline = analogClock({
        events,
        time: at,
        scale: "1h",
        labelMargin,
        panelAnchors: () => null,
      }).element;
      const baselineIds = new Set(readLabelRects(baseline).map((r) => r.id));

      const { element } = analogClock({
        events,
        time: at,
        scale: "1h",
        labelMargin,
        agendaSide: currentSide,
        panelAnchors: () => anchors,
      });

      const rects = readLabelRects(element);
      const rectIds = new Set(rects.map((r) => r.id));
      const leaderIds = new Set(
        [...element.querySelectorAll('[data-testid^="agenda-leader-"]')].map(
          (el) => el.getAttribute("data-testid")?.replace("agenda-leader-", "") ?? ""
        )
      );

      for (const id of baselineIds) {
        expect(rectIds.has(id) && leaderIds.has(id)).toBe(false);
        expect(rectIds.has(id) || leaderIds.has(id)).toBe(true);
      }
      for (let i = 0; i < rects.length; i += 1) {
        expect(bandDistance(rects[i])).toBeGreaterThanOrEqual(OUTER_RADIUS - 1e-6);
        for (let j = i + 1; j < rects.length; j += 1) {
          expect(cardsOverlap(rects[i], rects[j])).toBe(false);
        }
      }
    }
  });
});

describe("floatingLabelGeometry deduplication (#224)", () => {
  it("runs floatingLabelGeometry at most once per (card, duration-state, cardAngle) across sides, ring, pile, and agenda leaders", () => {
    const spy = vi.spyOn(floatingLabelModule, "floatingLabelGeometry");

    try {
      const uniqueCallCount = (fn: () => void) => {
        spy.mockClear();
        fn();
        const tuples = spy.mock.calls.map(([params]) => {
          const hasDuration = params.duration !== undefined ? 1 : 0;
          return `${params.id}|${hasDuration}|${params.cardAngle ?? "anchor"}`;
        });
        expect(tuples.length).toBe(new Set(tuples).size);
        return tuples.length;
      };

      // Single isolated card in "sides" mode with duration: pre-pass computes (duration, targetAngle),
      // cardAngle === targetAngle so grownGeoms reuses it, and floatingLabel reuses the winning geometry.
      // Total: 2 calls (1 grown/target + 1 title-only/target) instead of 4.
      expect(
        uniqueCallCount(() => {
          build([input("single", 2, 2.5, { title: LONG_TITLE })]);
        })
      ).toBe(2);

      // Single isolated card with showDurations: false: pre-pass computes title-only at targetAngle,
      // reused by baseGeoms and floatingLabel -> 1 call instead of 3.
      expect(
        uniqueCallCount(() => {
          build([input("single-nodur", 2, 2.5, { title: LONG_TITLE })], { showDurations: false });
        })
      ).toBe(1);

      // Pile with non-zero vertical nudges and ring fallback.
      expect(uniqueCallCount(() => build(pile))).toBeGreaterThan(0);
      expect(uniqueCallCount(() => build(pile, { labelPlacement: "ring" }))).toBe(pile.length * 2);

      // Multi-card fixture with agenda panel leaders (exercises fixed-point loop re-entry).
      const pinTime = new Date(2026, 7, 15, 4, 15, 0);
      const anchor = fixtureAnchor({ origin: pinTime, frozen: true, displaced: true }, pinTime, "12h");
      const events = sampleEvents(anchor);
      const panel = agendaPanel({ events, time: pinTime });
      expect(
        uniqueCallCount(() => {
          analogClock({
            events,
            time: pinTime,
            labelMargin: 234.5,
            panelAnchors: () => panel.cardAnchors(),
          });
        })
      ).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("analogClock setPreviewMode (#277)", () => {
  it("rebuilds the face in place with F4 styling and exit button, preserving scale, second hand, time, and events", () => {
    const onExitPreview = vi.fn();
    const clock = build([input("a", 2, 4)], { scale: "1h", showSeconds: true });

    expect(clock.element.querySelector('[data-testid="clock-preview-exit"]')).toBeNull();
    expect(
      clock.element.querySelector('[data-testid="clock-face"]')?.hasAttribute("data-preview-mode")
    ).toBe(false);

    clock.setPreviewMode(true, onExitPreview);
    expect(
      clock.element.querySelector('[data-testid="clock-face"]')?.getAttribute("data-preview-mode")
    ).toBe("true");
    expect(clock.element.querySelector('[data-testid="hour-number-inner-12"]')).not.toBeNull();
    expect(clock.element.querySelector('[data-testid="second-hand"]')).not.toBeNull();
    expect(arcs(clock.element)).toHaveLength(1);
    const exitBtn = clock.element.querySelector('[data-testid="clock-preview-exit"]');
    expect(exitBtn).not.toBeNull();
    exitBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onExitPreview).toHaveBeenCalledTimes(1);

    // Scale and second-hand toggles preserve preview mode and exit button.
    clock.setScale("12h");
    expect(
      clock.element.querySelector('[data-testid="clock-face"]')?.getAttribute("data-preview-mode")
    ).toBe("true");
    expect(clock.element.querySelector('[data-testid="clock-preview-exit"]')).not.toBeNull();

    clock.setShowSeconds(false);
    expect(
      clock.element.querySelector('[data-testid="clock-face"]')?.getAttribute("data-preview-mode")
    ).toBe("true");
    expect(clock.element.querySelector('[data-testid="second-hand"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="clock-preview-exit"]')).not.toBeNull();

    // Exiting preview restores unstyled dark theme and removes the exit button.
    clock.setPreviewMode(false);
    expect(
      clock.element.querySelector('[data-testid="clock-face"]')?.hasAttribute("data-preview-mode")
    ).toBe(false);
    expect(clock.element.querySelector('[data-testid="clock-preview-exit"]')).toBeNull();
  });
});

describe("analogClock panelYOffset and refreshLeaders (#268 L1)", () => {
  it("applies panelYOffset to leader y2 and re-renders only when anchors change on refreshLeaders()", () => {
    const events = [input("long-1", 2.75, 3.05)];
    events[0].title = "Parent Teacher Conference Planning Committee";
    let anchors = new Map<string, AgendaCardAnchor>([
      ["long-1", { x: 0.85, y: 270, width: 250, height: 60, panelWidth: 252 }],
    ]);

    const clock = analogClock({
      events,
      time: MORNING,
      labelMargin: 234.5,
      panelAnchors: () => anchors,
      agendaSide: "right",
      panelEdgeX: 700,
      panelYOffset: -50,
    });

    const leader = clock.element.querySelector('[data-testid="agenda-leader-long-1"]');
    expect(leader).not.toBeNull();
    expect(Number(leader?.getAttribute("y2"))).toBeCloseTo(-50 + 270 + 30, 3);

    // Shifting yOffset via setAgendaLayout updates y2 immediately.
    clock.setAgendaLayout("right", 700, 10);
    const updated = clock.element.querySelector('[data-testid="agenda-leader-long-1"]');
    expect(Number(updated?.getAttribute("y2"))).toBeCloseTo(10 + 270 + 30, 3);

    // No-op refreshLeaders leaves DOM node identity untouched when anchors match.
    clock.refreshLeaders();
    expect(clock.element.querySelector('[data-testid="agenda-leader-long-1"]')).toBe(updated);

    // Updating anchor y and calling refreshLeaders moves y2 without advancing the clock.
    anchors = new Map<string, AgendaCardAnchor>([
      ["long-1", { x: 0.85, y: 240, width: 250, height: 60, panelWidth: 252 }],
    ]);
    clock.refreshLeaders();
    expect(
      Number(clock.element.querySelector('[data-testid="agenda-leader-long-1"]')?.getAttribute("y2"))
    ).toBeCloseTo(10 + 240 + 30, 3);

    // Dropping the scrolled-out card removes its leader and restores its floating label.
    anchors = new Map();
    clock.refreshLeaders();
    expect(clock.element.querySelector('[data-testid="agenda-leader-long-1"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="floating-label-rect-long-1"]')).not.toBeNull();
  });
});

describe("analogClock panel-facing floating label gutter (#294)", () => {
  const halfStroke = cardStrokeWidth(OUTER_RADIUS * 0.06) / 2;
  const SWEEP = Array.from({ length: 16 }, (_unused, index) =>
    input(`g${index}`, 1 + index * 0.5, 1 + index * 0.5 + 20 / 60, { title: LONG_TITLE })
  );

  it.each([
    ["1920x1080 wide right", 208.11, "right" as const, 600 + 208.11],
    ["1920x1080 wide left", 208.11, "left" as const, -208.11],
    ["1920x1200 narrow right", 173.5, "right" as const, 600 + 173.5],
    ["1920x1200 narrow left", 173.5, "left" as const, -173.5],
  ])(
    "keeps every card including half-stroke clear of panelEdgeX by >= PANEL_LABEL_GUTTER_UNITS on %s",
    (_label, labelMargin, agendaSide, panelEdgeX) => {
      const { element } = analogClock({
        events: SWEEP,
        time: MORNING,
        labelMargin,
        agendaSide,
        panelEdgeX,
      });
      const rects = [...element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
        (rect) => ({
          x: Number(rect.getAttribute("x")),
          width: Number(rect.getAttribute("width")),
          y: Number(rect.getAttribute("y")),
          height: Number(rect.getAttribute("height")),
        })
      );
      expect(rects.length).toBeGreaterThan(4);

      for (const rect of rects) {
        if (agendaSide === "right") {
          expect(panelEdgeX - (rect.x + rect.width + halfStroke)).toBeGreaterThanOrEqual(
            PANEL_LABEL_GUTTER_UNITS - 1e-6
          );
        } else {
          expect(rect.x - halfStroke - panelEdgeX).toBeGreaterThanOrEqual(
            PANEL_LABEL_GUTTER_UNITS - 1e-6
          );
        }
        // Band-clearing invariant stays intact on both sides.
        const dist = Math.hypot(
          Math.max(rect.x - CX, CX - (rect.x + rect.width), 0),
          Math.max(rect.y - CY, CY - (rect.y + rect.height), 0)
        );
        expect(dist).toBeGreaterThanOrEqual(OUTER_RADIUS - 1e-6);
      }
    }
  );

  it("leaves outer side width unchanged and applies no gutter when panelEdgeX is null", () => {
    const labelMargin = 208.11;
    const base = analogClock({
      events: SWEEP,
      time: MORNING,
      labelMargin,
      agendaSide: "right",
      panelEdgeX: null,
    }).element;
    const withRightPanel = analogClock({
      events: SWEEP,
      time: MORNING,
      labelMargin,
      agendaSide: "right",
      panelEdgeX: 600 + labelMargin,
    }).element;

    const readBySide = (el: SVGSVGElement) => {
      const rects = [...el.querySelectorAll('[data-testid^="floating-label-rect-"]')].map((r) => ({
        id: r.getAttribute("data-testid")!,
        x: Number(r.getAttribute("x")),
        width: Number(r.getAttribute("width")),
      }));
      return {
        left: rects.filter((r) => r.x + r.width / 2 < CX),
        right: rects.filter((r) => r.x + r.width / 2 >= CX),
      };
    };

    const baseSides = readBySide(base);
    const panelSides = readBySide(withRightPanel);
    expect(panelSides.left).toEqual(baseSides.left);
    expect(Math.max(...panelSides.right.map((r) => r.x + r.width + halfStroke))).toBeLessThanOrEqual(
      600 + labelMargin - PANEL_LABEL_GUTTER_UNITS + 1e-6
    );
    expect(Math.max(...baseSides.right.map((r) => r.x + r.width))).toBeGreaterThan(
      600 + labelMargin - PANEL_LABEL_GUTTER_UNITS
    );
  });

  it("dynamically shifts the gutter when setAgendaLayout flips side or hides the panel", () => {
    const labelMargin = 208.11;
    const clock = analogClock({
      events: SWEEP,
      time: MORNING,
      labelMargin,
      agendaSide: "right",
      panelEdgeX: 600 + labelMargin,
    });
    const maxRight = () =>
      Math.max(
        ...[...clock.element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
          (r) => Number(r.getAttribute("x")) + Number(r.getAttribute("width")) + halfStroke
        )
      );
    const minLeft = () =>
      Math.min(
        ...[...clock.element.querySelectorAll('[data-testid^="floating-label-rect-"]')].map(
          (r) => Number(r.getAttribute("x")) - halfStroke
        )
      );

    expect(600 + labelMargin - maxRight()).toBeGreaterThanOrEqual(PANEL_LABEL_GUTTER_UNITS - 1e-6);

    clock.setAgendaLayout("left", -labelMargin, 0);
    expect(minLeft() - -labelMargin).toBeGreaterThanOrEqual(PANEL_LABEL_GUTTER_UNITS - 1e-6);

    clock.setAgendaLayout("left", null, 0);
    expect(minLeft()).toBeLessThan(-labelMargin + PANEL_LABEL_GUTTER_UNITS);
  });
});

describe("analogClock showElapsedFloatingLabels (#295)", () => {
  it("suppresses elapsed overflowing cards and leaders when false while keeping arcs and hit targets", () => {
    const events = [
      input("past-overflow", 1, 1.3, { title: LONG_TITLE }),
      input("active-overflow", 3.75, 4.25, { title: LONG_TITLE }),
    ];
    const clock = analogClock({
      events,
      time: MORNING,
      labelMargin: 208.11,
      showElapsedFloatingLabels: false,
      interactive: true,
    });

    expect(clock.element.querySelector('[data-testid="floating-label-past-overflow"]')).toBeNull();
    expect(
      clock.element.querySelector('[data-testid="floating-label-active-overflow"]')
    ).not.toBeNull();

    const pastArc = clock.element.querySelector('[data-testid="event-arc-past-overflow"]');
    expect(pastArc).not.toBeNull();
    expect(pastArc?.closest('[data-event-id="past-overflow"][role="button"]')).not.toBeNull();

    clock.setShowElapsedFloatingLabels(true);
    expect(
      clock.element.querySelector('[data-testid="floating-label-past-overflow"]')
    ).not.toBeNull();

    clock.setShowElapsedFloatingLabels(false);
    expect(clock.element.querySelector('[data-testid="floating-label-past-overflow"]')).toBeNull();
  });

  it("drops an active event's floating card on tick when it becomes elapsed in Upcoming mode", () => {
    const events = [
      input("ending-soon", 2.5, 3.01, {
        title: LONG_TITLE,
        endDate: new Date(2026, 7, 15, 3, 0, 36).toISOString(),
      }),
    ];
    const clock = analogClock({
      events,
      time: new Date(2026, 7, 15, 3, 0, 0),
      labelMargin: 208.11,
      showElapsedFloatingLabels: false,
    });

    expect(
      clock.element.querySelector('[data-testid="floating-label-ending-soon"]')
    ).not.toBeNull();

    // Advance past 03:00:36 so the event finishes mid-minute; elapsedChanged rebuilds immediately.
    clock.setTime(new Date(2026, 7, 15, 3, 0, 37));
    expect(clock.element.querySelector('[data-testid="floating-label-ending-soon"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="event-arc-ending-soon"]')).not.toBeNull();
  });

  it("unblocks an active event's agenda leader when blocking elapsed cards are suppressed in Upcoming mode", () => {
    const at = new Date(2026, 7, 15, 3, 0, 0, 0);
    // Elapsed event sits directly between the active event's ray and its panel anchor.
    const events = [
      input("blocking-elapsed", 2.0, 2.5, { title: LONG_TITLE }),
      input("active-target", 3.1, 3.35, { title: LONG_TITLE }),
    ];
    const anchors = new Map<string, AgendaCardAnchor>([
      ["blocking-elapsed", { x: 0.85, y: 120, width: 250, height: 60, panelWidth: 252 }],
      ["active-target", { x: 0.85, y: 270, width: 250, height: 60, panelWidth: 252 }],
    ]);

    const clock = analogClock({
      events,
      time: at,
      labelMargin: 208.11,
      agendaSide: "right",
      panelEdgeX: 600 + 208.11,
      panelAnchors: () => anchors,
      showElapsedFloatingLabels: false,
    });

    expect(clock.element.querySelector('[data-testid="floating-label-blocking-elapsed"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="agenda-leader-blocking-elapsed"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="agenda-leader-active-target"]')).not.toBeNull();
    expect(clock.element.querySelector('[data-testid="floating-label-active-target"]')).toBeNull();
  });

  it("suppresses elapsed cluster cards at 04:15 in Upcoming mode while keeping Staff Debrief un-orphaned", () => {
    const at = new Date(2026, 7, 18, 4, 15, 0, 0);
    const events = sampleEvents(fixtureAnchor({ origin: at, frozen: true, displaced: true }, at));
    const panel = agendaPanel({ events, time: at, mode: "wide", agendaMode: "scrolling" });
    panel.setAgendaSide("right");
    const labelMargin = 208.11;

    const clock = analogClock({
      events,
      time: at,
      labelMargin,
      agendaSide: "right",
      panelEdgeX: 600 + labelMargin,
      panelAnchors: () => panel.cardAnchors(),
      showElapsedFloatingLabels: false,
    });

    // Elapsed cluster cards are suppressed in Upcoming mode.
    expect(clock.element.querySelector('[data-testid="floating-label-n"]')).toBeNull();
    expect(clock.element.querySelector('[data-testid="agenda-leader-n"]')).toBeNull();
    // Staff Debrief ("w") sits at 4:15 while the post-#268 top-anchored panel places it at the top,
    // so its ray fails clearsTangentWindow and it remains cleanly shown as a floating card (not orphaned).
    expect(
      clock.element.querySelector('[data-testid="floating-label-w"]') ??
        clock.element.querySelector('[data-testid="agenda-leader-w"]')
    ).not.toBeNull();

    // Full day restores elapsed overflowing cards/leaders.
    panel.setAgendaMode("day");
    clock.setShowElapsedFloatingLabels(true);
    expect(
      clock.element.querySelector('[data-testid="floating-label-n"]') ??
        clock.element.querySelector('[data-testid="agenda-leader-n"]')
    ).not.toBeNull();
  });

  it("updates clock-face period indicator and arc/label durations live via setTimeFormat and setLocale (#282)", () => {
    const clock = analogClock({
      events: [input("solo", 5, 6.5, { title: "Music" })],
      time: MORNING,
      timeFormat: "12h",
      locale: "en",
    });

    const indicator = () =>
      clock.element.querySelector('[data-testid="period-indicator"]');
    const arcGroup = () =>
      clock.element.querySelector('[data-testid="event-arc-group-solo"]');

    expect(indicator()?.textContent).toBe("AM");
    expect(arcGroup()?.getAttribute("aria-label")).toContain("1 hr 30");

    clock.setLocale("zhHans");
    expect(indicator()?.textContent).toBe("上午");
    expect(arcGroup()?.getAttribute("aria-label")).toContain("1小时30分");

    clock.setTimeFormat("24h");
    expect(indicator()?.getAttribute("display")).toBe("none");

    clock.setLocale("es");
    expect(indicator()?.getAttribute("display")).toBe("none");
    expect(arcGroup()?.getAttribute("aria-label")).toContain("1 h 30");

    clock.setTimeFormat("12h");
    expect(indicator()?.getAttribute("display")).toBeNull();
    expect(indicator()?.textContent).toBe("a. m.");
  });

  it("keeps overflowing 12:00 floating cards clear of the centered above-dial header slot in both sides and ring modes (#283, #298)", () => {
    const noonTime = new Date(2026, 8, 15, 11, 30, 0);
    const sixteenNineMargin = 244.1;
    const headerZone = { x: CX - 210, y: -56.74, width: 420, height: 56.74 };
    const eventAtTwelve: ClockEventInput = {
      id: "noon-overflow",
      title: "🔴 Super Long Special Assembly and Student Showcase Presentation Planning Meeting",
      startDate: new Date(2026, 8, 15, 11, 45, 0).toISOString(),
      endDate: new Date(2026, 8, 15, 12, 15, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#ef4444",
    };

    // Sides mode with wide 16:9 margin: card stays cleanly to the right of the centered header zone.
    const sidesClock = analogClock({
      events: [eventAtTwelve],
      time: noonTime,
      labelMargin: sixteenNineMargin,
      labelPlacement: "sides",
      hasHeader: true,
    });
    const sidesRectEl = sidesClock.element.querySelector(
      '[data-testid="floating-label-rect-noon-overflow"]'
    );
    expect(sidesRectEl).not.toBeNull();
    const sidesRect = {
      x: Number(sidesRectEl?.getAttribute("x")),
      y: Number(sidesRectEl?.getAttribute("y")),
      width: Number(sidesRectEl?.getAttribute("width")),
      height: Number(sidesRectEl?.getAttribute("height")),
    };
    expect(rectsOverlap(sidesRect, headerZone)).toBe(false);
    expect(sidesRect.x).toBeGreaterThanOrEqual(headerZone.x + headerZone.width - 0.01);

    // Ring mode directly at 12:00: card shifts cleanly below headerZone.
    const ringClock = analogClock({
      events: [eventAtTwelve],
      time: noonTime,
      labelMargin: sixteenNineMargin,
      labelPlacement: "ring",
      hasHeader: true,
    });
    const ringRectEl = ringClock.element.querySelector(
      '[data-testid="floating-label-rect-noon-overflow"]'
    );
    expect(ringRectEl).not.toBeNull();
    const ringRect = {
      x: Number(ringRectEl?.getAttribute("x")),
      y: Number(ringRectEl?.getAttribute("y")),
      width: Number(ringRectEl?.getAttribute("width")),
      height: Number(ringRectEl?.getAttribute("height")),
    };
    expect(rectsOverlap(ringRect, headerZone)).toBe(false);
    expect(ringRect.y).toBeGreaterThanOrEqual(headerZone.y + headerZone.height - 0.01);

    // Toggling hasHeader off and on updates the clearance live.
    ringClock.setHasHeader(false);
    const unguardedRect = ringClock.element.querySelector(
      '[data-testid="floating-label-rect-noon-overflow"]'
    );
    expect(Number(unguardedRect?.getAttribute("y"))).toBeLessThan(0);
    ringClock.setHasHeader(true);
    const reguardedRect = ringClock.element.querySelector(
      '[data-testid="floating-label-rect-noon-overflow"]'
    );
    expect(Number(reguardedRect?.getAttribute("y"))).toBeGreaterThanOrEqual(0);
  });
});
