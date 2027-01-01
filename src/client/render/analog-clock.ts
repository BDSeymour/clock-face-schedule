/**
 * The dial: event arcs, floating labels, the clock face, and the tick that drives them.
 * Ported from next-digital-wall-calendar's `analog-clock/analog-clock.tsx`.
 */
import {
  type ClockBox,
  type ClockEventInput,
  type DialScaleId,
  type DisplayLocale,
  type Point,
  type ResolvedAgendaSide,
  type TimeFormat,
  ARC_BAND_RATIO,
  DIAL_VIEWBOX_SIZE,
  EDGE_MARGIN,
  PANEL_LABEL_GUTTER_UNITS,
  adrBandClearingCircle,
  angleForTime,
  assignRings,
  bandClearingLocus,
  calculateTrueArcAngles,
  combineTitleWithEmoji,
  computeArcTitleLayout,
  defaultHeaderClearZone,
  dialOrigin,
  dialScale,
  dialWindow,
  elapsedEventIds,
  eventsToClockEvents,
  filterEventsForPeriod,
  formatEventDuration,
  formatLocaleTime,
  hasEventInProgress,
  horizontalAllowance,
  labelVerticalBand,
  planAgendaLeaders,
  planOptionalLines,
  polarToCartesian,
  roundCoord,
  sectorTarget,
  sideCardAngles,
  sideForAngle,
} from "../../shared/clock";
import { svg } from "../svg";
import type { AgendaCardAnchor } from "./agenda-panel";
import { clockFace } from "./clock-face";
import { MAX_ON_ARC_TITLE_DEPTH, arcEdgeStrokeWidth, eventArc } from "./event-arc";
import { cardStrokeWidth } from "./event-card";
import {
  type FloatingLabelGeometry,
  type FloatingLabelParams,
  CONNECTOR_OPACITY,
  connectorColor,
  floatingLabel,
  floatingLabelGeometry,
  maxLabelCardHeight,
} from "./floating-label";
import { windowTrack } from "./window-track";

// Re-exported from `src/shared/clock/dial-geometry.ts` (#193) so client modules and tests keep
// importing dial geometry from the renderer without restating the three viewBox constants.
export { ARC_BAND_RATIO, DIAL_VIEWBOX_SIZE, EDGE_MARGIN };
const FACE_GAP_RATIO = 0.04;

/**
 * Floor on one ring's thickness, as a fraction of the band.
 *
 * Below this an arc cannot read as anything at all, so the dial stops opening rings rather than
 * drawing slivers. It is also a correctness floor: past roughly eighteen deep the old arithmetic
 * produced *negative* thickness and rendered the arcs inside out.
 *
 * Events past the cap share the innermost ring and overlap each other. Imperfect, but nothing
 * vanishes — losing an event outright is worse on a display whose job is showing what is coming.
 */
const MIN_RING_THICKNESS_RATIO = 0.16;

/**
 * Span below which an arc renders neither emoji nor title. Overflow routing reuses it: a label
 * pointing at something narrower than this would point at a sliver nobody can see.
 */
const EMOJI_MIN_SPAN_DEGREES = 10;

/**
 * Gap between concentric rings, as a fraction of the band, with an absolute floor.
 *
 * Exported, with `ARC_BAND_RATIO`, so that `event-arc.test.ts` can model the ring the dial actually
 * divides rather than restating these numbers: an arc's title has to clear what that arc strokes on
 * its own edges (#67), and a suite carrying its own copy of the band would stay green while asserting
 * about a ring the dial no longer draws.
 */
export const RING_GAP_RATIO = 0.06;
export const RING_GAP_MIN = 2;

/**
 * How many rings a band of this thickness can carry before they stop reading as arcs.
 *
 * Exported for the reason `ARC_BAND_RATIO` and `RING_GAP_RATIO` are: so a suite can hold something
 * against the cap the dial actually applies rather than against a literal. The fixture specs need
 * it in particular (#209) — their depth bounds are derived from the fixture itself, deliberately,
 * so nothing in them notices a fixture deepened past what the band can divide.
 */
export function maxRingsForBand(arcThickness: number): number {
  const ringGap = Math.max(RING_GAP_MIN, arcThickness * RING_GAP_RATIO);
  return Math.max(
    1,
    Math.floor((arcThickness + ringGap) / (arcThickness * MIN_RING_THICKNESS_RATIO + ringGap))
  );
}

/**
 * Floating labels sit this far beyond the band, as a fraction of the dial's radius.
 *
 * Was 0.6 of the *band*, which put the label ring at 337 units on a dial whose frame is only 300
 * from the centre — so at 3 and 9 o'clock a label's centre was off-screen entirely and the clamp
 * had to drag it back across the dial (#21). A small fraction of the radius keeps every centre
 * inside the frame while still clearing the band.
 *
 * Exported for the same reason `ARC_BAND_RATIO` is: `dial-frame.test.ts` asks how far a card's
 * *height* would reach at twelve o'clock, and the only honest way to ask that is against the locus a
 * card starts from. Reading it back off a rendered card's radius conflates height with the vertical
 * displacement pass (#134), which moves a centre off this circle and inflates the answer.
 */
export const LABEL_RADIUS_RATIO = 0.02;

/**
 * Label text size, as a fraction of the dial's radius.
 *
 * Deliberately **not** derived from the arc band the way in-arc titles are. A label sits outside
 * the dial, so band thickness is arbitrary to it — and since thickness divides by overlap depth, a
 * band-derived size meant an event in a three-deep cluster got a label a third the size of its
 * neighbour's for no reason a viewer could see. Slightly smaller than an arc title, which it can
 * afford: the card is a light chip carrying dark text rather than text curved over a colour.
 */
const LABEL_FONT_SIZE_RATIO = 0.06;

/**
 * Deterministic key for visible agenda card anchors so `setTime` detects both membership changes
 * and card-position shifts (e.g. an earlier card dropping out of the column).
 */
function panelAnchorsKey(anchors: ReadonlyMap<string, AgendaCardAnchor> | null): string {
  if (!anchors || anchors.size === 0) return "";
  return [...anchors.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, box]) => `${id}:${box.x},${box.y},${box.width},${box.height},${box.panelWidth ?? ""}`)
    .join("\n");
}
/** Which calendar minute `time` falls in — the arcs' rebuild granularity now the window rolls. */
function minuteKey(time: Date): number {
  return Math.floor(time.getTime() / 60_000);
}

export interface AnalogClockParams {
  events: ClockEventInput[];
  size?: number;
  /** Band width in viewBox units. Defaults to `ARC_BAND_RATIO` of the dial's radius. */
  arcThickness?: number;
  showSeconds?: boolean;
  /**
   * The instant the first frame is drawn at.
   *
   * Required, and not because a default would be hard to write. It read `new Date()` until #152,
   * which is a clock read outside #72's `?now` / `?freeze` seam — and #152 was the *host* reading
   * that seam twice on the way up, so the dial and the demo fixture's anchor disagreed by however
   * long the load took. Making the caller name the instant is what keeps one load frame to one
   * clock read; a default is the same silent-omission hazard the build footer is generated to
   * avoid (ADR 0002).
   */
  time: Date;
  /**
   * Which time scale the dial runs at (#34): the inherited 12-hour revolution, or a 60-minute one
   * at twelve times the resolution. Chooses the band's degrees-per-minute, its angle origin, its
   * drawn window, and which of the face's two scales is emphasised.
   */
  scale?: DialScaleId;
  /**
   * How far past the viewBox a floating label's edge may reach, per side, in viewBox units — the
   * board's spare width as ADR 0009 allocates it and the host measures it (#30 item 1).
   *
   * Stated from the *viewBox* because that is what every figure on the subject is in: 50.4 is what
   * the renderer assumed before this existed, 234.5 is what a 16:9 board grants and 172.1 a 16:10
   * one. `ClockBox.labelAllowance` is the same quantity measured from the dial's own box,
   * `EDGE_MARGIN` further out, and the conversion happens here because this is the only place that
   * knows both numbers.
   *
   * Omitted — or `null`, which is what a page with no layout yields — leaves the inherited
   * allowance in place. The geometry never spends less than that either way.
   */
  labelMargin?: number | null;
  /**
   * Whether any surface on the dial states how long an event is (#178) — the teacher's
   * `showEventDurations`, resolved once by the host and handed down.
   *
   * It reaches two surfaces from here: the arc's own second line and the floating card's trailing
   * one. Off does not merely remove text from either. The arc gets back the line #35 takes under a
   * one-line title, and every card is cleared against one line fewer — `fitLabelToClearedWidth`
   * starts at `MAX_LINES + 1` whenever a trailing line is *offered*, so a card that offers a
   * duration is charged for it whether or not it ever draws one (#183).
   */
  showDurations?: boolean;
  /**
   * Visible agenda cards keyed by event id (#172, Decision #4 Wave 2). Read at render time so
   * leaders stay synced with the panel's column. Returning `null` (or an empty map) indicates no
   * visible panel, keeping every overflowing arc on its own floating label.
   */
  panelAnchors?: () => ReadonlyMap<string, AgendaCardAnchor> | null;
  /** Which side of the dial the agenda panel occupies (`'right'` or `'left'`). Defaults to `'right'`. */
  agendaSide?: ResolvedAgendaSide;
  /**
   * Clock-facing panel edge X in `#dial` viewBox coordinates (`panelBox.left` for `'right'`,
   * `panelBox.right` for `'left'`), or `null` when the panel is hidden. Omitting it (`undefined`)
   * in unmeasurable unit tests falls back to `size + labelMargin` when `'right'`. Left-side
   * leaders are suppressed (#267), so `'left'` always returns `null` from `effectivePanelEdgeX`.
   */
  panelEdgeX?: number | null;
  /**
   * Vertical offset of the agenda scrollport's top edge in `#dial` viewBox coordinates (#268 L1).
   * Defaults to `0` so unmeasurable unit tests keep `target.y = card.y + card.height / 2`.
   */
  panelYOffset?: number;
  /**
   * Where a floating label's card is allowed to sit — #138's two side sectors by default, or the
   * legacy ring when requested via `?labels=ring` for comparison/fallback.
   */
  labelPlacement?: LabelPlacement;
  /**
   * The radius a card's centre sits on, overriding `LABEL_RADIUS_RATIO` (#138).
   *
   * Defaults to `"clear"` (`bandClearingLocus`) under `"sides"` and to `null` (the shipped ring
   * locus `297.84`) under `"ring"`, so `?labels=ring` falls back to the pre-#138 ring cleanly
   * instead of running a widened locus on the ring where cards collide at twelve and six.
   *
   * A number in viewBox units, or one of two names that track the board through its granted margin:
   *
   * - `"wide"` — ADR 0009's circle, the *widest* candidate and not a clearing one. Rendered on the
   *   sides it measures **246.8 against the band's 292 at 16:9**, so a card is 45.2 units inside the
   *   band; the ADR solves three o'clock only and `adrBandClearingCircle` says so.
   * - `"clear"` — `bandClearingLocus`, the radius at which **no card covers the band at any bearing
   *   the sector allows**. 460.5 on 16:9 and 435.4 on 16:10 at the measured grants.
   *
   * `"clear"` exists because a typed number cannot do its job on both boards: `?locus=452` clears at
   * 16:9 and costs 16:10 all but **2 characters a line**, where the radius solved for 16:10 leaves 5.
   * Works on the ring as well as the sides when explicitly requested.
   */
  labelLocus?: LabelLocus;
  /**
   * Whether elapsed overflowing events emit floating label cards or agenda leaders (#295).
   * Defaults to `true` for standalone callers/tests; the host wires this to `agendaMode === "day"`
   * so `Upcoming` mode keeps the dial focused on active and upcoming events while keeping elapsed
   * arcs, on-arc titles/emojis, and Event Details Card hit targets intact.
   */
  showElapsedFloatingLabels?: boolean;
  /** Opt-in interactive hit targets on event arcs and floating labels (#231). */
  interactive?: boolean;
  /** UI-initiated frozen preview mode (#277). */
  previewMode?: boolean;
  /** Called when the user activates the preview exit button (`⏩`) on the clock face. */
  onExitPreview?: () => void;
  /** Clock time display format controlling center period indicator visibility (#282 L4-A). */
  timeFormat?: TimeFormat;
  /** Display locale for center period indicator and arc/label durations (#282). */
  locale?: DisplayLocale;
  /**
   * Whether the centered above-dial header slot is visible (#283, #298). When `true`, overflowing
   * floating label cards near 12 o'clock keep clear of the upper `--label-frame` header zone.
   */
  hasHeader?: boolean;
}

/** #138's fork, as something a render can be asked for. */
export type LabelPlacement = "ring" | "sides";

/**
 * A locus radius in viewBox units, or one of two derived from the granted margin: `"wide"` is ADR
 * 0009's three-o'clock circle, and `"clear"` the radius at which no card covers the band at any
 * bearing the sector allows.
 */
export type LabelLocus = number | "wide" | "clear" | null;

export interface AnalogClockHandle {
  element: SVGSVGElement;
  /**
   * Advance the clock. Re-points the hands every call; the arcs are rebuilt once a calendar
   * minute, since the rolling window (#25) moves continuously but a tick runs every second.
   */
  setTime(time: Date): void;
  /** Replace the event set and rebuild the arcs. */
  setEvents(events: ClockEventInput[]): void;
  /**
   * Redraw the dial at the other time scale (#85's switch, over #34's geometry).
   *
   * A redraw and not a transition: the two scales share no drawn element — different outer
   * numerals, a second numeral ring, different hand lengths, and an arc set taken from a different
   * window at a different degrees-per-minute — so there is nothing to tween. The host is expected
   * to hide the change behind a fade; this call is the instant it happens.
   *
   * The `<svg>` element itself survives, which is what lets the host fade **one** node rather than
   * cross-dissolving two dials that would each cost a full layout. A no-op when the scale is
   * already the one showing.
   */
  setScale(scale: DialScaleId): void;
  /**
   * Re-grant the labels' margin after the page has been re-laid-out (#30 item 1).
   *
   * A no-op when the value has not changed, so a host may call it on every `resize` without
   * rebuilding the arcs for a resize that did not move the board's edges.
   */
  setLabelMargin(margin: number | null): void;
  /**
   * Update the active agenda panel side, clock-facing edge X coordinate, and optional vertical
   * scrollport offset in `#dial` viewBox coordinates (#172, #268 L1).
   * No-op when none have changed.
   */
  setAgendaLayout(side: ResolvedAgendaSide, panelEdgeX: number | null, panelYOffset?: number): void;
  /**
   * Re-evaluate cross-panel leaders and fallback floating labels when scrollport anchors shift
   * without advancing the clock (#268 L1). No-op when anchors are unchanged.
   */
  refreshLeaders(): void;
  /** Toggle the second hand in place by rebuilding only the clock face (#275). */
  setShowSeconds(show: boolean): void;
  /** Toggle duration text on arcs and floating cards in place (#275). */
  setShowDurations(show: boolean): void;
  /** Toggle elapsed-event floating cards and agenda leaders in place (#295). */
  setShowElapsedFloatingLabels(show: boolean): void;
  /** Toggle UI-initiated Bright Fuchsia F4 preview mode in place (#277). */
  setPreviewMode(active: boolean, onExitPreview?: () => void): void;
  /** Update the clock-face period indicator visibility for `"12h"` / `"24h"` in place (#282). */
  setTimeFormat(format: TimeFormat): void;
  /** Update center period indicator and arc/label durations for `locale` in place (#282). */
  setLocale(locale: DisplayLocale): void;
  /** Update whether the centered above-dial header slot reserves 12:00 clearance (#283, #298). */
  setHasHeader(hasHeader: boolean): void;
}

export function analogClock({
  events,
  size = DIAL_VIEWBOX_SIZE,
  arcThickness: arcThicknessOverride,
  showSeconds = false,
  time,
  scale: scaleId = "12h",
  labelMargin = null,
  showDurations = true,
  panelAnchors,
  agendaSide = "right",
  panelEdgeX,
  panelYOffset = 0,
  labelPlacement = "sides",
  labelLocus = labelPlacement === "sides" ? "clear" : null,
  showElapsedFloatingLabels = true,
  interactive = false,
  previewMode = false,
  onExitPreview,
  timeFormat = "12h",
  locale = "en",
  hasHeader = false,
}: AnalogClockParams): AnalogClockHandle {
  /**
   * Both re-bound by `setScale`, so the parameter is the dial's opening scale rather than its
   * only one. Every read of either is inside `renderEvents`, which runs again on the way out.
   */
  let scale = dialScale(scaleId);
  const cx = size / 2;
  const cy = size / 2;
  const outerRadius = size / 2 - EDGE_MARGIN;
  const arcThickness = arcThicknessOverride ?? outerRadius * ARC_BAND_RATIO;
  /** Inner edge of the arc band — the floor for the innermost ring. */
  const clockRadius = outerRadius - arcThickness;
  const faceRadius = clockRadius - outerRadius * FACE_GAP_RATIO;

  const ringGap = Math.max(RING_GAP_MIN, arcThickness * RING_GAP_RATIO);
  const maxRings = maxRingsForBand(arcThickness);

  const labelRadius = outerRadius * (1 + LABEL_RADIUS_RATIO);
  const labelFontSize = roundCoord(outerRadius * LABEL_FONT_SIZE_RATIO);
  const halfCardStroke = cardStrokeWidth(labelFontSize) / 2;

  /**
   * The locus a card's centre sits on this render (#138).
   *
   * A function rather than a constant because both names are derived from the granted margin, which
   * `setLabelMargin` re-hands on every resize — the same reason `layoutBox` is rebuilt per render.
   * Either without a grant falls back to the ring: both are measured from the *board's* edge, and a
   * page that could not measure one has no board to put a card against. `"clear"` falls back for a
   * second reason as well — a margin below ADR 0009's knee puts the clearing radius past the board's
   * own edge, and `bandClearingLocus` answers `null` rather than drawing a card off-screen.
   */
  function sideLoci(clockBox: ClockBox): { left: number; right: number } {
    if (typeof labelLocus === "number") return { left: labelLocus, right: labelLocus };
    if (labelLocus === "clear" && grantedMargin !== null) {
      const cardHeight = maxLabelCardHeight(labelFontSize);
      const solveSide = (side: "left" | "right"): number => {
        const effectiveMargin = Math.max(0, horizontalAllowance(clockBox, side) - EDGE_MARGIN);
        return (
          bandClearingLocus({
            bandOuterRadius: outerRadius,
            halfViewBox: size / 2,
            margin: effectiveMargin,
            cardHeight,
          }) ?? labelRadius
        );
      };
      return {
        left: solveSide("left"),
        right: solveSide("right"),
      };
    }
    if (labelLocus === "wide" && grantedMargin !== null) {
      const wide = adrBandClearingCircle(outerRadius, size / 2 + grantedMargin);
      return { left: wide, right: wide };
    }
    return { left: labelRadius, right: labelRadius };
  }

  /** Units past the viewBox a card may reach; re-granted on resize, so read at render time. */
  let grantedMargin = labelMargin;
  let currentAgendaSide: ResolvedAgendaSide = agendaSide;
  let currentPanelEdgeX: number | null | undefined = panelEdgeX;
  let currentPanelYOffset = Number.isFinite(panelYOffset) ? panelYOffset : 0;

  function effectivePanelEdgeX(): number | null {
    // Option O3 (#267, docs/REJECTED.md): keep left-side agenda top-to-bottom and suppress
    // cross-panel leaders on the left so overflowing arcs use floating labels cleanly.
    if (currentAgendaSide !== "right") return null;
    if (currentPanelEdgeX === null) return null;
    if (typeof currentPanelEdgeX === "number") {
      return Number.isFinite(currentPanelEdgeX) ? currentPanelEdgeX : null;
    }
    if (grantedMargin === null) return null;
    return size + grantedMargin;
  }

  /**
   * Clock-facing panel edge X used to reserve the panel-facing floating label gutter (#294).
   * Unlike `effectivePanelEdgeX()` (which suppresses left-side leaders per #267), the gutter
   * protects whichever side a visible side agenda panel occupies.
   */
  function gutterPanelEdgeX(hasAnchors: boolean): number | null {
    if (currentPanelEdgeX === null) return null;
    if (typeof currentPanelEdgeX === "number") {
      return Number.isFinite(currentPanelEdgeX) ? currentPanelEdgeX : null;
    }
    if (!hasAnchors || grantedMargin === null) return null;
    return currentAgendaSide === "right" ? size + grantedMargin : -grantedMargin;
  }

  /**
   * Rebuilt per render rather than captured, so `setLabelMargin` and `setAgendaLayout` keep the
   * box, its asymmetric panel-facing gutter (#294), and the width/clamp helpers in exact agreement.
   */
  function layoutBox(panelEdge: number | null): ClockBox {
    const baseAllowance = grantedMargin === null ? undefined : grantedMargin + EDGE_MARGIN;
    const box: ClockBox = {
      top: cy - outerRadius,
      bottom: cy + outerRadius,
      left: cx - outerRadius,
      right: cx + outerRadius,
      height: outerRadius * 2,
      width: outerRadius * 2,
      // The margin is stated from the viewBox and the box's own edge is `EDGE_MARGIN` inside it.
      labelAllowance: baseAllowance,
    };

    if (panelEdge !== null) {
      const inset = PANEL_LABEL_GUTTER_UNITS + halfCardStroke;
      if (currentAgendaSide === "right") {
        // Cap against `size + grantedMargin` so a visible #status row (which shrinks #dial height
        // and inflates raw `panelEdgeX` outward) cannot widen cards (#138 Q1.4).
        const cappedEdge =
          grantedMargin === null ? panelEdge : Math.min(panelEdge, size + grantedMargin);
        const rightAllowance = cappedEdge - inset - box.right;
        box.rightLabelAllowance = rightAllowance;
      } else {
        const cappedEdge =
          grantedMargin === null ? panelEdge : Math.max(panelEdge, -grantedMargin);
        const leftAllowance = box.left - (cappedEdge + inset);
        box.leftLabelAllowance = leftAllowance;
      }
    }

    return box;
  }

  const element = svg("svg", {
    "data-testid": "analog-clock",
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    role: "img",
    // Floating labels sit beyond the nominal box by design.
    overflow: "visible",
  });

  const arcsLayer = svg("g", { "data-testid": "event-arcs-layer" });
  const leadersLayer = svg("g", { "data-testid": "agenda-leaders-layer" });
  const labelsLayer = svg("g", { "data-testid": "floating-labels-layer" });
  let currentShowSeconds = showSeconds;
  let currentShowDurations = showDurations;
  let currentShowElapsedFloatingLabels = showElapsedFloatingLabels;
  let currentPreviewMode = previewMode;
  let currentOnExitPreview = onExitPreview;
  let currentTimeFormat: TimeFormat = timeFormat;
  let currentLocale: DisplayLocale = locale;
  let currentHasHeader = hasHeader;
  const headerClearZone = defaultHeaderClearZone(cx, 0);
  let face = clockFace({
    faceRadius,
    cx,
    cy,
    time,
    showSeconds: currentShowSeconds,
    scale: scaleId,
    timeFormat: currentTimeFormat,
    locale: currentLocale,
    previewMode: currentPreviewMode,
    onExitPreview: currentOnExitPreview,
  });

  function rebuildFace(): void {
    const replacement = clockFace({
      faceRadius,
      cx,
      cy,
      time: currentTime,
      showSeconds: currentShowSeconds,
      scale: scaleId,
      timeFormat: currentTimeFormat,
      locale: currentLocale,
      previewMode: currentPreviewMode,
      onExitPreview: currentOnExitPreview,
    });
    element.replaceChild(replacement.element, face.element);
    face = replacement;
  }

  // Leaders sit behind floating labels and face; face paints last so hands cover any bleed.
  element.append(arcsLayer, leadersLayer, labelsLayer, face.element);

  let currentTime = time;
  let currentEvents = events;
  let renderedCount = 0;
  /** Size only — the change detector for arcs whose event has finished since the last tick. */
  let elapsedCount = 0;
  /** The rolling window moves continuously, so the change detector is the calendar minute. */
  let renderedMinute = minuteKey(time);
  /**
   * The panel's visible card anchors as of the last render (#172).
   *
   * The panel rebuilds when its column changes, which is a trigger none of the dial's other three
   * cover: an event entering or leaving the column shifts or drops anchors with nothing on the band
   * changing. Keying on the anchor map keeps leaders and fallback labels synchronized on every tick.
   */
  let renderedAnchorsKey = "";

  function describe(): void {
    const plural = renderedCount === 1 ? "event" : "events";
    element.setAttribute(
      "aria-label",
      `Analog clock showing ${formatLocaleTime(currentTime, currentTimeFormat, currentLocale, { seconds: true })} with ${renderedCount} ${plural}`
    );
  }

  function renderEvents(): void {
    arcsLayer.textContent = "";
    leadersLayer.textContent = "";
    labelsLayer.textContent = "";

    // One read per render, feeding both leader planning and the rebuild key (#152).
    const anchors = panelAnchors?.() ?? null;
    renderedAnchorsKey = panelAnchorsKey(anchors);

    const clockBox = layoutBox(gutterPanelEdgeX(anchors !== null && anchors.size > 0));
    const loci = sideLoci(clockBox);
    const locusForAngle = (angle: number): number =>
      sideForAngle(angle) === "left" ? loci.left : loci.right;

    // The origin is the angle origin only — it never moves the window, which rolls continuously
    // with the time (#25) rather than jumping at a period boundary. Both come from the scale
    // (#34): a 12-hour dial takes the AM/PM boundary and #25's 3h-behind/8h-ahead range, a 1-hour
    // dial the top of the containing hour and 5 minutes behind / 50 ahead.
    const periodStart = dialOrigin(currentTime, scale);
    const { windowStart, windowEnd } = dialWindow(currentTime, scale);

    arcsLayer.append(
      windowTrack({
        cx,
        cy,
        outerRadius,
        windowStartAngle: angleForTime(windowStart, periodStart, scale.periodMinutes),
        windowEndAngle: angleForTime(windowEnd, periodStart, scale.periodMinutes),
      })
    );

    // All-day events drop out here — they have no start or end angle and belong beside the dial.
    const resolved = eventsToClockEvents(
      filterEventsForPeriod(currentEvents, windowStart, windowEnd),
      periodStart,
      windowStart,
      windowEnd,
      scale.periodMinutes
    );
    renderedCount = resolved.length;

    const elapsed = elapsedEventIds(currentEvents, currentTime);
    elapsedCount = elapsed.size;

    // Same angle space as every event's own start/end: a zero-width "event" sitting at `now`.
    // On the 1-hour scale that lands exactly where the minute hand points, so the drain boundary
    // (#28) becomes the minute hand's own edge without anything here having to say so.
    const nowAngle = calculateTrueArcAngles(
      currentTime,
      currentTime,
      periodStart,
      windowStart,
      windowEnd,
      scale.periodMinutes
    ).startAngle;

    // True angles, not drawn ones: a five-minute event widened to the 7.5° minimum must not
    // appear to clash with a neighbour six minutes later, or every arc on the dial pays for a
    // phantom that is not there.
    const rings = assignRings(
      resolved.map((event) => ({
        id: event.id,
        startAngle: event.trueStartAngle,
        endAngle: event.trueEndAngle,
      })),
      // `assignRings` rebases onto this before sorting, and its default of 0 is only a no-op for a
      // window that stays inside `[0, 360)` — which stopped being true when the window started
      // rolling (#25), and on the 1-hour scale holds for five minutes in every sixty: swept over
      // the hour, only 10:05 through 10:09 keep both edges in range (10:05 gives 0°–330°, 10:45
      // gives 240°–570°). Rebased onto 0, an event at 380° sorts *before* one at 30°, and interval
      // partitioning walked in the wrong order silently stacks two overlapping events onto the
      // same ring: the later one is drawn at identical radii, entirely hidden beneath the earlier.
      angleForTime(windowStart, periodStart, scale.periodMinutes)
    );

    const overflowing: { startAngle: number; params: FloatingLabelParams }[] = [];

    for (const event of resolved) {
      const assigned = rings.get(event.id) ?? { ringIndex: 0, clusterDepth: 1 };

      // Depth is per overlap cluster, so an event with the band to itself keeps all of it however
      // crowded the rest of the period is. Capped so rings never fall below a readable thickness;
      // anything past the cap shares the innermost ring rather than disappearing.
      const depth = Math.min(assigned.clusterDepth, maxRings);
      const ringIndex = Math.min(assigned.ringIndex, depth - 1);

      // A lone arc fills the band, giving its emoji and title the most radial room available.
      const gap = depth > 1 ? ringGap : 0;
      const ringThickness = (arcThickness - (depth - 1) * gap) / depth;

      const ringOuterRadius = outerRadius - ringIndex * (ringThickness + gap);
      const ringInnerRadius = Math.max(ringOuterRadius - ringThickness, clockRadius);
      const arcSpan = event.endAngle - event.startAngle;

      const displayTitle = combineTitleWithEmoji(event.cleanTitle, event.eventEmoji);

      // Computed once and shared with the label below: two independent derivations of
      // didOverflow could disagree and render a title twice, or not at all.
      //
      // The stroke is the elapsed outline the arc will draw on this ring's own edges — the thing a
      // two-line title has to stay clear of (#67). Derived from the thickness the arc is *drawn*
      // with rather than the nominal one, since the innermost ring can be clipped by the band's own
      // inner edge, and passed whether or not the event has elapsed: text that shifted at the moment
      // an event finished would twitch on the wall.
      const layout = computeArcTitleLayout({
        title: displayTitle,
        arcSpan,
        innerRadius: ringInnerRadius,
        outerRadius: ringOuterRadius,
        edgeStrokeWidth: arcEdgeStrokeWidth(ringOuterRadius - ringInnerRadius, arcThickness),
      });
      const fullDurationDegrees = event.durationMinutes * (360 / scale.periodMinutes);
      // A cluster deeper than `MAX_ON_ARC_TITLE_DEPTH` never carries its title on the arc, fit or no
      // fit (#70): the title goes to a card or an agenda leader like any overflowing one, and the
      // arc keeps its emoji at full ring height. Read off the cluster, not the capped `depth`, so a
      // cluster deeper than `maxRings` — whose extra members share the innermost ring — is caught too.
      const isDeepCluster = assigned.clusterDepth > MAX_ON_ARC_TITLE_DEPTH;
      const eligibleForOverflow =
        arcSpan >= EMOJI_MIN_SPAN_DEGREES ||
        (fullDurationDegrees > 0 && fullDurationDegrees < EMOJI_MIN_SPAN_DEGREES);
      const isOverflow = (isDeepCluster || layout.fit.didOverflow) && eligibleForOverflow;

      const isElapsed = elapsed.has(event.id);
      arcsLayer.append(
        eventArc({
          event,
          cx,
          cy,
          innerRadius: ringInnerRadius,
          outerRadius: ringOuterRadius,
          layout,
          forceHideTitle: isOverflow || isDeepCluster,
          isElapsed,
          bandThickness: arcThickness,
          nowAngle,
          showDuration: currentShowDurations,
          deepClusterEmoji: isDeepCluster,
          interactive,
          locale: currentLocale,
        })
      );

      if (isOverflow && (currentShowElapsedFloatingLabels || !isElapsed)) {
        overflowing.push({
          startAngle: event.startAngle,
          params: {
            id: event.id,
            text: displayTitle,
            anchorAngle: (event.startAngle + event.endAngle) / 2,
            anchorRadius: ringOuterRadius,
            labelRadius: locusForAngle((event.startAngle + event.endAngle) / 2),
            color: event.color,
            cx,
            cy,
            clockBox,
            faceRadius,
            fontSize: labelFontSize,
            // Empty for anything under a minute, which `fitLabelToWidth` then treats as a line
            // whose width is zero — so pass undefined instead and leave the card at its title. The
            // same path the whole dial takes with durations switched off (#178).
            duration: currentShowDurations
              ? formatEventDuration(event.durationMinutes, currentLocale) || undefined
              : undefined,
            interactive,
            headerClearZone: currentHasHeader ? headerClearZone : null,
          },
        });
      }
    }

    // Clockwise, so labels stack down the page in the order a reader scans the dial.
    overflowing.sort((a, b) => a.startAngle - b.startAngle);

    // Decision #4 Wave 2 (#172 + #217): partition overflowing arcs via deterministic fixed-point
    // planning into clean agenda leaders (tangent-clearing AND corridor-clear against every
    // remaining floating label's final rect) vs kept floating labels (side placement + optional
    // durations + vertical displacement). Every overflowing arc gets either a leader or its own
    // floating label — zero orphan suppressions.
    const edgeX = effectivePanelEdgeX();
    const leaderTarget = (id: string): Point | null => {
      if (edgeX === null || !anchors) return null;
      const card = anchors.get(id);
      if (!card) return null;
      return {
        x: edgeX + card.x,
        y: currentPanelYOffset + card.y + card.height / 2,
      };
    };

    interface KeptLabelLayout {
      placedParams: FloatingLabelParams[];
      titleOnly: FloatingLabelParams[];
      accepted: boolean[];
      nudges: number[];
      geometries: FloatingLabelGeometry[];
    }

    const geometryCache = new Map<string, FloatingLabelGeometry>();
    const geometryFor = (
      origIndex: number,
      params: FloatingLabelParams,
      cardAngle: number | undefined
    ): FloatingLabelGeometry => {
      const hasDuration = params.duration !== undefined;
      const key = `${origIndex}|${hasDuration ? 1 : 0}|${cardAngle ?? "anchor"}`;
      const cached = geometryCache.get(key);
      if (cached) return cached;
      const computed = floatingLabelGeometry({
        ...params,
        ...(cardAngle === undefined ? {} : { cardAngle }),
        verticalNudge: 0,
      });
      geometryCache.set(key, computed);
      return computed;
    };

    const verticalBand = labelVerticalBand(clockBox);
    const { leaders, keptIndices, layout } = planAgendaLeaders<KeptLabelLayout>({
      candidates: overflowing.map(({ params }) => ({
        id: params.id,
        anchor: polarToCartesian(cx, cy, params.anchorRadius, params.anchorAngle),
        target: leaderTarget(params.id),
      })),
      center: { x: cx, y: cy },
      layoutKept: (indices) => {
        const placedParams = indices.map((index) => ({ ...overflowing[index].params }));

        if (labelPlacement === "sides" && placedParams.length > 0) {
          const assignSide = (side: "right" | "left", sideRadius: number) => {
            const members = placedParams
              .map((params, position) => ({ params, position }))
              .filter(({ params }) => sideForAngle(params.anchorAngle) === side);
            if (members.length === 0) return;
            const angles = sideCardAngles(
              members.map(({ params, position }) => {
                const targetAngle = sectorTarget(
                  params.anchorAngle,
                  params.anchorRadius,
                  sideRadius
                );
                return {
                  anchorAngle: params.anchorAngle,
                  anchorRadius: params.anchorRadius,
                  cardHeight: geometryFor(indices[position], params, targetAngle).rect.height,
                };
              }),
              sideRadius
            );
            members.forEach(({ position }, idx) => {
              placedParams[position].cardAngle = angles[idx];
            });
          };
          assignSide("right", loci.right);
          assignSide("left", loci.left);
        }

        const titleOnly: FloatingLabelParams[] = placedParams.map((params) => ({
          ...params,
          duration: undefined,
        }));
        const baseGeoms = titleOnly.map((params, position) =>
          geometryFor(indices[position], params, params.cardAngle)
        );
        const grownGeoms = placedParams.map((params, position) =>
          params.duration === undefined
            ? null
            : geometryFor(indices[position], params, params.cardAngle)
        );

        const { accepted, nudges } = planOptionalLines(
          placedParams.map((_params, position) => ({
            base: baseGeoms[position].rect,
            grown: grownGeoms[position]?.rect ?? null,
          })),
          cy,
          verticalBand
        );

        const geometries = placedParams.map((_params, position) =>
          accepted[position] ? (grownGeoms[position] ?? baseGeoms[position]) : baseGeoms[position]
        );

        const rects = geometries.map((geom, position) => {
          const dy = nudges[position];
          return dy === 0 ? geom.rect : { ...geom.rect, y: geom.rect.y + dy };
        });

        return {
          rects,
          layout: { placedParams, titleOnly, accepted, nudges, geometries },
        };
      },
    });

    leadersLayer.append(
      ...leaders.map((leader) =>
        svg("line", {
          "data-testid": `agenda-leader-${leader.id}`,
          x1: roundCoord(leader.anchor.x),
          y1: roundCoord(leader.anchor.y),
          x2: roundCoord(leader.target.x),
          y2: roundCoord(leader.target.y),
          stroke: connectorColor(overflowing[leader.index].params.color),
          "stroke-opacity": CONNECTOR_OPACITY,
          "stroke-width": cardStrokeWidth(labelFontSize),
        })
      )
    );

    labelsLayer.append(
      ...keptIndices.map((_origIndex, position) => {
        const chosen = layout.accepted[position]
          ? layout.placedParams[position]
          : layout.titleOnly[position];
        const dy = layout.nudges[position];
        return floatingLabel(
          dy === 0 ? chosen : { ...chosen, verticalNudge: dy },
          layout.geometries[position]
        );
      })
    );

    renderedMinute = minuteKey(currentTime);
  }

  renderEvents();
  describe();

  return {
    element,

    setTime(next: Date): void {
      currentTime = next;
      face.setTime(next);

      // Arcs used to be rebuilt only on period rollover, since nothing else about them changed
      // between rollovers. The window now moves continuously (#25), so that trigger is replaced
      // by a calendar-minute check instead — the finest grain that still keeps the tick's
      // per-second DOM work at zero the rest of the time, and a period rollover is always also a
      // minute change, so nothing is lost by dropping the old rollover check specifically. Two
      // triggers still need finer-than-a-minute granularity: an elapsed arc is drawn differently
      // (#26), so an event finishing has to rebuild immediately rather than waiting up to a
      // minute; and a still-running event drains continuously (#28), so rebuild every tick for as
      // long as anything is actually in progress.
      // A fourth trigger since #172: the panel's column changes on its own schedule, so a label
      // discharged for an agenda leader has to return or update the moment the panel drops or
      // shifts its card.
      const minuteChanged = minuteKey(next) !== renderedMinute;
      const elapsedChanged = elapsedEventIds(currentEvents, next).size !== elapsedCount;
      const anchorsChanged = panelAnchorsKey(panelAnchors?.() ?? null) !== renderedAnchorsKey;
      if (
        minuteChanged ||
        elapsedChanged ||
        anchorsChanged ||
        hasEventInProgress(currentEvents, next)
      ) {
        renderEvents();
      }
      describe();
    },

    setEvents(next: ClockEventInput[]): void {
      currentEvents = next;
      renderEvents();
      describe();
    },

    setScale(next: DialScaleId): void {
      if (next === scaleId) return;
      scaleId = next;
      scale = dialScale(next);

      // `clockFace` resolves its numerals, its two rings and both hand lengths at construction, so
      // the face is rebuilt rather than re-pointed — and built at `currentTime`, not at the `time`
      // this dial opened on, or the hands would jump back to the load frame.
      rebuildFace();

      // `replaceChild` keeps the face last, which is the order that matters: the hands paint over
      // any label bleeding toward the centre.
      renderEvents();
      describe();
    },

    setLabelMargin(margin: number | null): void {
      if (margin === grantedMargin) return;
      grantedMargin = margin;
      renderEvents();
      describe();
    },

    setAgendaLayout(side: ResolvedAgendaSide, edgeX: number | null, yOffset = 0): void {
      const normalizedEdge = edgeX !== null && Number.isFinite(edgeX) ? edgeX : null;
      const normalizedYOffset = Number.isFinite(yOffset) ? yOffset : 0;
      if (
        side === currentAgendaSide &&
        normalizedEdge === currentPanelEdgeX &&
        normalizedYOffset === currentPanelYOffset
      ) {
        return;
      }
      currentAgendaSide = side;
      currentPanelEdgeX = normalizedEdge;
      currentPanelYOffset = normalizedYOffset;
      renderEvents();
      describe();
    },

    refreshLeaders(): void {
      const anchorsChanged = panelAnchorsKey(panelAnchors?.() ?? null) !== renderedAnchorsKey;
      if (!anchorsChanged) return;
      renderEvents();
      describe();
    },

    setShowSeconds(next: boolean): void {
      if (next === currentShowSeconds) return;
      currentShowSeconds = next;
      rebuildFace();
    },

    setShowDurations(next: boolean): void {
      if (next === currentShowDurations) return;
      currentShowDurations = next;
      renderEvents();
      describe();
    },

    setShowElapsedFloatingLabels(next: boolean): void {
      if (next === currentShowElapsedFloatingLabels) return;
      currentShowElapsedFloatingLabels = next;
      renderEvents();
      describe();
    },

    setPreviewMode(active: boolean, nextOnExitPreview?: () => void): void {
      if (active === currentPreviewMode && nextOnExitPreview === currentOnExitPreview) return;
      currentPreviewMode = active;
      currentOnExitPreview = nextOnExitPreview;
      rebuildFace();
    },

    setTimeFormat(next: TimeFormat): void {
      if (next === currentTimeFormat) return;
      currentTimeFormat = next;
      face.setTimeFormat(next);
      describe();
    },

    setLocale(next: DisplayLocale): void {
      if (next === currentLocale) return;
      currentLocale = next;
      face.setLocale(next);
      renderEvents();
      describe();
    },

    setHasHeader(next: boolean): void {
      if (next === currentHasHeader) return;
      currentHasHeader = next;
      renderEvents();
      describe();
    },
  };
}
