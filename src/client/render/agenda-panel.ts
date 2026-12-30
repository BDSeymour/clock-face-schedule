/**
 * The agenda panel beside the dial (#39, #174 × #169, ADR 0009) — a column of event cards in the
 * adaptive `183u` (16:10 narrow) or `252u` (16:9 wide) allocation on the right.
 *
 * **Why the panel exists rather than being more dial.** #70's decision: a three-deep cluster's arc
 * titles render at 6.24 units, which is 7.0 mm on a 4 ft board and legible to about a metre. The
 * band keeps those titles — dropping an event's name outright is worse — and the panel becomes the
 * surface that answers *"what is that arc"* from the back of the room, at 21.2576 units — the size a
 * lone arc's own title renders at, so the panel never out-shouts the band it serves (#174).
 *
 * Drawn as its own SVG rather than inside the dial's. Its viewBox is `183 × 600` (narrow) or
 * `252 × 600` (wide) against the dial's `600 × 600` and `Styles.html` matches it via
 * `aspect-ratio: var(--panel-units, 183) / 600`, so **a unit is the same length in both drawings**.
 * Sharing the dial's SVG would instead put the panel inside a square that fits the shorter axis,
 * and the panel is not square.
 *
 * Geometry and text come from `src/shared/clock/panel-layout.ts`, which is node-testable; the paint
 * is `eventCardNodes` (#38), so a card here and a floating label cannot be restyled independently.
 */
import {
  type AgendaCard,
  type AgendaMode,
  type AllDayBandPlan,
  type ClockEventInput,
  type PanelMode,
  type Rect,
  type ResolvedAgendaSide,
  type TextWidthMeasurer,
  type TimeFormat,
  ALL_DAY_FONT_SIZE,
  DURATION_MIN_FONT_SIZE,
  PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS,
  PANEL_BOTTOM_DEFAULT_WIDTH_UNITS,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_CARD_FONT_SIZE,
  PANEL_CARD_GAP,
  PANEL_MODE_WIDTH,
  PANEL_NARROW_WIDTH_UNITS,
  PANEL_WIDTH_UNITS,
  agendaEntries,
  allDayEntries,
  eventGapEntry,
  findConcurrentGroups,
  planAgendaCards,
  planAllDayBand,
  planBottomAllDayBand,
  planBottomStripCards,
  roundCoord,
} from "../../shared/clock";
import { prefersReducedMotion } from "../scale-swap";
import { svg } from "../svg";
import { measureCardTextWidth } from "../text-measure";
import { DIAL_VIEWBOX_SIZE } from "./analog-clock";
import {
  CARD_FONT_STACK,
  RECT_CORNER_RADIUS,
  RECT_PADDING_X,
  RECT_PADDING_Y,
  cardStrokeWidth,
  eventCardNodes,
} from "./event-card";

const ID_PREFIX = "agenda-card";
const SPINE_STROKE_WIDTH = 2.5;
const SPINE_CORNER_RADIUS = 2;

/** Default narrow column viewBox width, in the dial's own units. */
export const PANEL_VIEWBOX_WIDTH = PANEL_WIDTH_UNITS;
export const PANEL_VIEWBOX_HEIGHT = DIAL_VIEWBOX_SIZE;

export interface AgendaPanelParams {
  events: ClockEventInput[];
  time: Date;
  /**
   * Whether each card states its event's length (#178) — the teacher's `showEventDurations`,
   * resolved once by the host and handed to `agendaEntries`. Controls only the duration portion;
   * formatted clock times render independently, under `showDigitalTimes` (#169, #241).
   */
  showDurations?: boolean;
  /**
   * Whether each timed card prints its clock time range (#241). `false` leaves the title, the
   * duration (when `showDurations`) and the progress bar, so a board can teach "how long" without
   * "what o'clock". Defaults `true`.
   */
  showDigitalTimes?: boolean;
  /** Clock time display format (`"12h"` with superscript `A`/`P`, or `"24h"` zero-padded) (#169). */
  timeFormat?: TimeFormat;
  /** Adaptive layout mode (`"wide"` `252u`, `"narrow"` `183u`, or `"bottom"` horizontal strip). */
  mode?: PanelMode;
  /** Optional viewBox width override when `mode === "bottom"` (computed from container aspect). */
  bottomWidth?: number;
  /** Resolved dial side for mirroring the G1 concurrency spine toward the clock face (#40). */
  agendaSide?: ResolvedAgendaSide;
  /** Display mode (`"scrolling"` upcoming + gap card, or `"day"` whole local day with elapsed dimmed) (#41). */
  agendaMode?: AgendaMode;
  /** Optional text width measurer (#230); defaults to browser `measureCardTextWidth`. */
  measureWidth?: TextWidthMeasurer;
  /** Opt-in interactive hit targets on timed agenda cards and all-day pills (#231). */
  interactive?: boolean;
}

export interface AgendaCardAnchor extends Rect {
  /** Active column viewBox width so `analog-clock` resolves mirrored right-edge borders on left side. */
  panelWidth?: number;
}

export interface AgendaPanelHandle {
  element: SVGSVGElement;
  /** Replace the event set and rebuild the column. */
  setEvents(events: ClockEventInput[]): void;
  /**
   * Advance the panel's clock.
   *
   * Rebuilds only when the set of cards or live playhead state actually changes.
   */
  setTime(time: Date): void;
  /**
   * Switch the column's adaptive width and trailing-line layout (`"wide"` 252u, `"narrow"` 183u,
   * or `"bottom"` horizontal strip with optional aspect-matched `bottomWidthUnits`).
   */
  setMode(mode: PanelMode, bottomWidthUnits?: number): void;
  /** Update the clock-facing side (`"right"` or `"left"`) for the G1 concurrency spine (#40). */
  setAgendaSide(side: ResolvedAgendaSide): void;
  /** Switch between `"scrolling"` and whole-day `"day"` agenda modes (#41). */
  setAgendaMode(mode: AgendaMode): void;
  /** Toggle duration text on timed agenda cards in place (#275). */
  setShowDurations(show: boolean): void;
  /** Toggle clock time ranges on timed agenda cards in place (#275). */
  setShowDigitalTimes(show: boolean): void;
  /** Switch between `"12h"` and `"24h"` clock time formatting in place (#275). */
  setTimeFormat(format: TimeFormat): void;
  /**
   * The event ids the column is currently naming (#172), excluding synthetic gap cards.
   */
  namedIds(): Set<string>;
  /**
   * Geometry of every visible timed agenda card in panel viewBox units, keyed by event id (#172).
   * Single source of truth for cross-SVG agenda leader endpoints (`y + height / 2`, border `x`).
   */
  cardAnchors(): Map<string, AgendaCardAnchor>;
}

/**
 * Which all-day pills, timed/gap cards, and playhead state are up — the rebuild trigger.
 * Quantizes `progressRemaining` to 0.5% steps (`Math.round(p * 200)`) so live progress bars
 * repaint smoothly without rebuilding on idle ticks.
 */
function cardKey(
  band: AllDayBandPlan,
  cards: AgendaCard[],
  mode: PanelMode,
  width: number,
  height: number,
  agendaMode: AgendaMode,
  agendaSide: ResolvedAgendaSide
): string {
  const allDayPart = `${band.overflowCount}:${band.pills
    .map((pill) => `${pill.id}:${pill.text}:${pill.width}:${pill.y}`)
    .join("|")}`;
  const cardsPart = cards
    .map((card) => {
      const progressStep =
        card.progressRemaining !== undefined && Number.isFinite(card.progressRemaining)
          ? Math.round(card.progressRemaining * 200)
          : "";
      return [
        card.id,
        card.x,
        card.y,
        card.width,
        card.height,
        card.isActive ? "1" : "0",
        card.isElapsed ? "1" : "0",
        card.duration ?? "",
        card.subtitle ?? "",
        progressStep,
      ].join(":");
    })
    .join("\n");
  return `${mode}:${width}x${height}:${agendaMode}:${agendaSide}\n${allDayPart}\n---\n${cardsPart}`;
}

function concurrencySpinePath(
  firstCard: AgendaCard,
  lastCard: AgendaCard,
  side: ResolvedAgendaSide,
  panelWidth: number
): string {
  const topY = roundCoord(firstCard.y + RECT_CORNER_RADIUS);
  const bottomY = roundCoord(lastCard.y + lastCard.height - RECT_CORNER_RADIUS);
  const r = SPINE_CORNER_RADIUS;
  const dir = side === "right" ? 1 : -1;
  const spineX = roundCoord(side === "right" ? 2.5 : panelWidth - 2.5);
  const tickX = roundCoord(spineX + dir * 4);
  const cornerX = roundCoord(spineX + dir * r);

  return [
    `M ${tickX} ${topY}`,
    `L ${cornerX} ${topY}`,
    `Q ${spineX} ${topY} ${spineX} ${topY + r}`,
    `L ${spineX} ${bottomY - r}`,
    `Q ${spineX} ${bottomY} ${cornerX} ${bottomY}`,
    `L ${tickX} ${bottomY}`,
  ].join(" ");
}

export function agendaPanel({
  events,
  time,
  showDurations = true,
  showDigitalTimes = true,
  timeFormat = "12h",
  mode = "narrow",
  bottomWidth,
  agendaSide = "right",
  agendaMode = "scrolling",
  measureWidth = measureCardTextWidth,
  interactive = false,
}: AgendaPanelParams): AgendaPanelHandle {
  let currentMode: PanelMode = mode;
  let currentAgendaSide: ResolvedAgendaSide = agendaSide;
  let currentAgendaMode: AgendaMode = agendaMode;
  let currentShowDurations = showDurations;
  let currentShowDigitalTimes = showDigitalTimes;
  let currentTimeFormat: TimeFormat = timeFormat;
  let currentWidth =
    currentMode === "bottom"
      ? bottomWidth && Number.isFinite(bottomWidth) && bottomWidth > 0
        ? roundCoord(bottomWidth)
        : PANEL_BOTTOM_DEFAULT_WIDTH_UNITS
      : PANEL_MODE_WIDTH[currentMode];
  let currentHeight =
    currentMode === "bottom" ? PANEL_BOTTOM_HEIGHT_UNITS : PANEL_VIEWBOX_HEIGHT;

  const element = svg("svg", {
    "data-testid": "agenda-panel",
    viewBox: `0 0 ${currentWidth} ${currentHeight}`,
    width: currentWidth,
    height: currentHeight,
  });

  const allDayLayer = svg("g", { "data-testid": "agenda-allday-layer" });
  const layer = svg("g", { "data-testid": "agenda-cards-layer" });
  const concurrencyLayer = svg("g", { "data-testid": "agenda-concurrency-layer" });
  element.append(allDayLayer, layer, concurrencyLayer);

  let currentEvents = events;
  let currentTime = time;
  let renderedKey: string | null = null;
  let pendingRafId: number | null = null;
  let previousCardYs = new Map<string, number>();
  let previousCardXs = new Map<string, number>();
  let namedIds = new Set<string>();
  let anchors = new Map<string, AgendaCardAnchor>();

  function render(animateAdvance = false): void {
    const isBottom = currentMode === "bottom";
    const allDayStroke = cardStrokeWidth(ALL_DAY_FONT_SIZE);
    const cardStroke = cardStrokeWidth(PANEL_CARD_FONT_SIZE);
    const canShowBottomAllDay =
      isBottom &&
      currentWidth >= PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS + PANEL_CARD_GAP + PANEL_NARROW_WIDTH_UNITS;
    const band = isBottom
      ? canShowBottomAllDay
        ? planBottomAllDayBand(allDayEntries(currentEvents, currentTime), {
            width: PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS,
            height: currentHeight,
            fontSize: ALL_DAY_FONT_SIZE,
            strokeWidth: allDayStroke,
            measureWidth,
          })
        : { pills: [], overflowCount: 0, overflowBadge: null, bandHeight: 0 }
      : planAllDayBand(allDayEntries(currentEvents, currentTime), {
          width: currentWidth,
          fontSize: ALL_DAY_FONT_SIZE,
          strokeWidth: allDayStroke,
          measureWidth,
        });
    const topOffset =
      !isBottom && band.bandHeight > 0 ? roundCoord(band.bandHeight + PANEL_CARD_GAP) : 0;
    const bottomStartX =
      isBottom && (band.pills.length > 0 || band.overflowBadge !== null)
        ? roundCoord(PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS + PANEL_CARD_GAP + cardStroke / 2)
        : roundCoord(cardStroke / 2);

    const baseEntries = agendaEntries(
      currentEvents,
      currentTime,
      currentShowDurations,
      currentTimeFormat,
      currentAgendaMode,
      currentShowDigitalTimes
    );
    const gapEntry =
      currentAgendaMode === "scrolling" ? eventGapEntry(currentEvents, currentTime) : null;
    const entries = gapEntry ? [gapEntry, ...baseEntries] : baseEntries;

    const { cards } = isBottom
      ? planBottomStripCards(entries, {
          width: currentWidth,
          height: currentHeight,
          fontSize: PANEL_CARD_FONT_SIZE,
          padding: { x: RECT_PADDING_X, y: RECT_PADDING_Y },
          strokeWidth: cardStroke,
          startX: bottomStartX,
          measureWidth,
        })
      : planAgendaCards(entries, {
          width: currentWidth,
          height: Math.max(0, currentHeight - topOffset),
          fontSize: PANEL_CARD_FONT_SIZE,
          padding: { x: RECT_PADDING_X, y: RECT_PADDING_Y },
          strokeWidth: cardStroke,
          sharedTrailingLine: currentMode === "wide",
          agendaSide: currentAgendaSide,
          measureWidth,
        });
    const shiftedCards =
      topOffset > 0
        ? cards.map((card) => ({ ...card, y: roundCoord(card.y + topOffset) }))
        : cards;

    // Exclude synthetic gap cards from dial leader anchors & label suppression (#40).
    const timedCards = shiftedCards.filter((card) => !card.isGap);

    // Set before the early return, not after it: the ids and anchors are what the column is
    // naming whether or not this call had to repaint, and the dial reads them on its own schedule.
    // Bottom mode draws no cross-SVG side leaders, so cardAnchors() stays empty there (#171).
    namedIds = new Set(timedCards.map((card) => card.id));
    anchors = isBottom
      ? new Map()
      : new Map(
          timedCards.map((card) => [
            card.id,
            {
              x: card.x,
              y: card.y,
              width: card.width,
              height: card.height,
              panelWidth: currentWidth,
            },
          ])
        );

    const key = cardKey(
      band,
      shiftedCards,
      currentMode,
      currentWidth,
      currentHeight,
      currentAgendaMode,
      currentAgendaSide
    );
    if (key === renderedKey) return;
    renderedKey = key;

    if (pendingRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(pendingRafId);
      pendingRafId = null;
    }

    allDayLayer.textContent = "";
    for (const pill of band.pills) {
      const pillGroup = svg("g", {
        "data-testid": `agenda-allday-group-${pill.id}`,
        "data-event-id": pill.id,
        class: interactive ? "event-interactive" : undefined,
        role: interactive ? "button" : undefined,
        tabindex: interactive ? 0 : undefined,
        "aria-label": interactive ? `All-day event: ${pill.title}` : undefined,
      });
      pillGroup.append(
        ...eventCardNodes({
          idPrefix: "agenda-allday",
          id: pill.id,
          x: pill.x,
          y: pill.y,
          width: pill.width,
          height: pill.height,
          color: pill.color,
          lines: pill.text.length > 0 ? [pill.text] : [],
          fontSize: ALL_DAY_FONT_SIZE,
        })
      );
      allDayLayer.append(pillGroup);
    }
    if (band.overflowBadge) {
      const badge = band.overflowBadge;
      allDayLayer.append(
        svg("rect", {
          "data-testid": "agenda-allday-overflow",
          x: badge.x,
          y: badge.y,
          width: badge.width,
          height: badge.height,
          rx: RECT_CORNER_RADIUS,
          ry: RECT_CORNER_RADIUS,
          fill: "var(--card)",
          stroke: "var(--border)",
          "stroke-width": allDayStroke,
        }),
        svg(
          "text",
          {
            "data-testid": "agenda-allday-overflow-text",
            x: roundCoord(badge.x + badge.width / 2),
            y: roundCoord(badge.y + badge.height / 2),
            "text-anchor": "middle",
            "dominant-baseline": "central",
            "font-size": ALL_DAY_FONT_SIZE,
            "font-family": CARD_FONT_STACK,
            fill: "var(--card-foreground)",
          },
          [badge.text]
        )
      );
    }

    const reducedMotion = prefersReducedMotion();
    const shouldAnimate =
      animateAdvance && currentAgendaMode === "scrolling" && !reducedMotion;
    const animatedNodes: { node: SVGElement; axis: "x" | "y" }[] = [];

    layer.textContent = "";
    if (shiftedCards.length === 0) {
      layer.append(
        svg(
          "text",
          {
            "data-testid": "agenda-empty-state",
            x: isBottom
              ? roundCoord(bottomStartX + (currentWidth - bottomStartX) / 2)
              : roundCoord(currentWidth / 2),
            y: isBottom
              ? roundCoord(currentHeight / 2)
              : roundCoord(topOffset + (currentHeight - topOffset) / 2),
            "text-anchor": "middle",
            "dominant-baseline": "central",
            "font-size": DURATION_MIN_FONT_SIZE,
            "font-family": CARD_FONT_STACK,
            fill: "var(--muted-foreground)",
          },
          ["All done for today"]
        )
      );
    } else {
      for (const card of shiftedCards) {
        const isInteractiveCard = interactive && !card.isGap;
        const wrapperAttrs: Record<string, string | number | undefined> = {
          class: isInteractiveCard ? "agenda-card-group event-interactive" : "agenda-card-group",
          "data-testid": card.isGap ? "agenda-card-gap" : `agenda-card-group-${card.id}`,
          "data-event-id": card.isGap ? undefined : card.id,
          role: isInteractiveCard ? "button" : undefined,
          tabindex: isInteractiveCard ? 0 : undefined,
          "aria-label": isInteractiveCard ? `Event: ${card.title}` : undefined,
        };
        if (card.isElapsed) {
          wrapperAttrs["data-elapsed"] = "true";
          wrapperAttrs["opacity"] = "0.55";
        }

        const wrapper = svg("g", wrapperAttrs);
        wrapper.append(
          ...eventCardNodes({
            idPrefix: ID_PREFIX,
            id: card.id,
            x: card.x,
            y: card.y,
            width: card.width,
            height: card.height,
            color: card.color,
            lines: card.styledLines,
            fontSize: PANEL_CARD_FONT_SIZE,
            variant: card.isGap ? "gap" : "single",
            progressRemaining: card.progressRemaining,
          })
        );

        if (shouldAnimate && !card.isGap) {
          if (isBottom) {
            const prevX = previousCardXs.get(card.id);
            const deltaX = prevX !== undefined ? roundCoord(prevX - card.x) : 0;
            if (deltaX > 0.5) {
              wrapper.style.transition = "none";
              wrapper.style.transform = `translateX(${deltaX}px)`;
              animatedNodes.push({ node: wrapper, axis: "x" });
            }
          } else {
            const prevY = previousCardYs.get(card.id);
            const deltaY = prevY !== undefined ? roundCoord(prevY - card.y) : 0;
            if (deltaY > 0.5) {
              wrapper.style.transition = "none";
              wrapper.style.transform = `translateY(${deltaY}px)`;
              animatedNodes.push({ node: wrapper, axis: "y" });
            }
          }
        }

        layer.append(wrapper);
      }
    }

    concurrencyLayer.textContent = "";
    if (!isBottom) {
      const groups = findConcurrentGroups(timedCards);
      groups.forEach((group, idx) => {
        const firstCard = timedCards[group.startIndex];
        const lastCard = timedCards[group.endIndex];
        const spine = svg("path", {
          "data-testid": `agenda-concurrency-spine-${idx}`,
          d: concurrencySpinePath(firstCard, lastCard, currentAgendaSide, currentWidth),
          fill: "none",
          stroke: "var(--muted-foreground)",
          "stroke-width": SPINE_STROKE_WIDTH,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        });

        if (shouldAnimate) {
          const firstPrevY = previousCardYs.get(firstCard.id);
          const groupDeltaY =
            firstPrevY !== undefined ? roundCoord(firstPrevY - firstCard.y) : 0;
          const uniformShift =
            groupDeltaY > 0.5 &&
            timedCards.slice(group.startIndex, group.endIndex + 1).every((card) => {
              const py = previousCardYs.get(card.id);
              return py !== undefined && Math.abs(roundCoord(py - card.y) - groupDeltaY) <= 0.5;
            });
          if (uniformShift) {
            spine.setAttribute("class", "agenda-card-group");
            spine.style.transition = "none";
            spine.style.transform = `translateY(${groupDeltaY}px)`;
            animatedNodes.push({ node: spine, axis: "y" });
          }
        }

        concurrencyLayer.append(spine);
      });
    }

    if (animatedNodes.length > 0 && typeof requestAnimationFrame === "function") {
      if (typeof animatedNodes[0].node.getBoundingClientRect === "function") {
        void animatedNodes[0].node.getBoundingClientRect();
      }
      pendingRafId = requestAnimationFrame(() => {
        pendingRafId = null;
        for (const { node, axis } of animatedNodes) {
          node.style.transition = "";
          node.style.transform = axis === "x" ? "translateX(0)" : "translateY(0)";
        }
      });
    }

    previousCardYs = new Map(timedCards.map((card) => [card.id, card.y]));
    previousCardXs = new Map(timedCards.map((card) => [card.id, card.x]));
  }

  function invalidateAndRender(): void {
    renderedKey = null;
    previousCardYs.clear();
    previousCardXs.clear();
    render(false);
  }

  render(false);

  return {
    element,
    setEvents(next: ClockEventInput[]): void {
      currentEvents = next;
      invalidateAndRender();
    },
    setTime(next: Date): void {
      currentTime = next;
      render(true);
    },
    setMode(next: PanelMode, bottomWidthUnits?: number): void {
      const nextWidth =
        next === "bottom"
          ? bottomWidthUnits && Number.isFinite(bottomWidthUnits) && bottomWidthUnits > 0
            ? roundCoord(bottomWidthUnits)
            : PANEL_BOTTOM_DEFAULT_WIDTH_UNITS
          : PANEL_MODE_WIDTH[next];
      const nextHeight = next === "bottom" ? PANEL_BOTTOM_HEIGHT_UNITS : PANEL_VIEWBOX_HEIGHT;
      if (next === currentMode && nextWidth === currentWidth && nextHeight === currentHeight) {
        return;
      }
      currentMode = next;
      currentWidth = nextWidth;
      currentHeight = nextHeight;
      element.setAttribute("viewBox", `0 0 ${currentWidth} ${currentHeight}`);
      element.setAttribute("width", String(currentWidth));
      element.setAttribute("height", String(currentHeight));
      invalidateAndRender();
    },
    setAgendaSide(next: ResolvedAgendaSide): void {
      if (next === currentAgendaSide) return;
      currentAgendaSide = next;
      invalidateAndRender();
    },
    setAgendaMode(next: AgendaMode): void {
      if (next === currentAgendaMode) return;
      currentAgendaMode = next;
      invalidateAndRender();
    },
    setShowDurations(next: boolean): void {
      if (next === currentShowDurations) return;
      currentShowDurations = next;
      invalidateAndRender();
    },
    setShowDigitalTimes(next: boolean): void {
      if (next === currentShowDigitalTimes) return;
      currentShowDigitalTimes = next;
      invalidateAndRender();
    },
    setTimeFormat(next: TimeFormat): void {
      if (next === currentTimeFormat) return;
      currentTimeFormat = next;
      invalidateAndRender();
    },
    namedIds(): Set<string> {
      return new Set(namedIds);
    },
    cardAnchors(): Map<string, AgendaCardAnchor> {
      const copy = new Map<string, AgendaCardAnchor>();
      for (const [id, box] of anchors) {
        copy.set(id, { ...box });
      }
      return copy;
    },
  };
}
