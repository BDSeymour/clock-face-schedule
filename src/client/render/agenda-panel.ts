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
  type AllDayBandPlan,
  type ClockEventInput,
  type PanelMode,
  type Rect,
  type TimeFormat,
  ALL_DAY_FONT_SIZE,
  PANEL_CARD_FONT_SIZE,
  PANEL_CARD_GAP,
  PANEL_MODE_WIDTH,
  PANEL_WIDTH_UNITS,
  agendaEntries,
  allDayEntries,
  planAgendaCards,
  planAllDayBand,
  roundCoord,
} from "../../shared/clock";
import { svg } from "../svg";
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

/** Default narrow column viewBox width, in the dial's own units. */
export const PANEL_VIEWBOX_WIDTH = PANEL_WIDTH_UNITS;
export const PANEL_VIEWBOX_HEIGHT = DIAL_VIEWBOX_SIZE;

export interface AgendaPanelParams {
  events: ClockEventInput[];
  time: Date;
  /**
   * Whether each card states its event's length (#178) — the teacher's `showEventDurations`,
   * resolved once by the host and handed to `agendaEntries`. Controls only the duration portion;
   * formatted clock times always render (#169).
   */
  showDurations?: boolean;
  /** Clock time display format (`"12h"` with superscript `A`/`P`, or `"24h"` zero-padded) (#169). */
  timeFormat?: TimeFormat;
  /** Adaptive layout mode (`"wide"` `252u` shared trailing line, or `"narrow"` `183u` separate lines). */
  mode?: PanelMode;
}

export type AgendaCardAnchor = Rect;

export interface AgendaPanelHandle {
  element: SVGSVGElement;
  /** Replace the event set and rebuild the column. */
  setEvents(events: ClockEventInput[]): void;
  /**
   * Advance the panel's clock.
   *
   * Rebuilds only when the set of cards actually changes, which is what an event ending looks like
   * from here.
   */
  setTime(time: Date): void;
  /** Switch the column's adaptive width and trailing-line layout (`"wide"` 252u vs `"narrow"` 183u). */
  setMode(mode: PanelMode): void;
  /**
   * The event ids the column is currently naming (#172).
   */
  namedIds(): Set<string>;
  /**
   * Geometry of every visible agenda card in panel viewBox units, keyed by event id (#172).
   * Single source of truth for cross-SVG agenda leader endpoints (`y + height / 2`, border `x`).
   */
  cardAnchors(): Map<string, AgendaCardAnchor>;
}

/**
 * Which all-day pills and timed cards are up, cheaply comparable — the rebuild trigger.
 */
function cardKey(band: AllDayBandPlan, cards: AgendaCard[]): string {
  const allDayPart = `${band.overflowCount}:${band.pills
    .map((pill) => `${pill.id}:${pill.text}:${pill.width}`)
    .join("|")}`;
  const cardsPart = cards.map((card) => `${card.id}@${card.y}`).join("\n");
  return `${allDayPart}\n---\n${cardsPart}`;
}

export function agendaPanel({
  events,
  time,
  showDurations = true,
  timeFormat = "12h",
  mode = "narrow",
}: AgendaPanelParams): AgendaPanelHandle {
  let currentMode: PanelMode = mode;
  let currentWidth = PANEL_MODE_WIDTH[currentMode];

  const element = svg("svg", {
    "data-testid": "agenda-panel",
    viewBox: `0 0 ${currentWidth} ${PANEL_VIEWBOX_HEIGHT}`,
    width: currentWidth,
    height: PANEL_VIEWBOX_HEIGHT,
  });

  const allDayLayer = svg("g", { "data-testid": "agenda-allday-layer" });
  const layer = svg("g", { "data-testid": "agenda-cards-layer" });
  element.append(allDayLayer, layer);

  let currentEvents = events;
  let currentTime = time;
  let renderedKey: string | null = null;
  /** What the column is naming, for the dial's leader/anchor rule (#172). */
  let namedIds = new Set<string>();
  let anchors = new Map<string, AgendaCardAnchor>();

  function render(): void {
    const allDayStroke = cardStrokeWidth(ALL_DAY_FONT_SIZE);
    const band = planAllDayBand(allDayEntries(currentEvents, currentTime), {
      width: currentWidth,
      fontSize: ALL_DAY_FONT_SIZE,
      strokeWidth: allDayStroke,
    });
    const topOffset = band.bandHeight > 0 ? roundCoord(band.bandHeight + PANEL_CARD_GAP) : 0;

    const { cards } = planAgendaCards(
      agendaEntries(currentEvents, currentTime, showDurations, timeFormat),
      {
        width: currentWidth,
        height: Math.max(0, PANEL_VIEWBOX_HEIGHT - topOffset),
        fontSize: PANEL_CARD_FONT_SIZE,
        padding: { x: RECT_PADDING_X, y: RECT_PADDING_Y },
        strokeWidth: cardStrokeWidth(PANEL_CARD_FONT_SIZE),
        sharedTrailingLine: currentMode === "wide",
      }
    );
    const shiftedCards =
      topOffset > 0
        ? cards.map((card) => ({ ...card, y: roundCoord(card.y + topOffset) }))
        : cards;

    // Set before the early return, not after it: the ids and anchors are what the column is
    // naming whether or not this call had to repaint, and the dial reads them on its own schedule.
    namedIds = new Set(shiftedCards.map((card) => card.id));
    anchors = new Map(
      shiftedCards.map((card) => [
        card.id,
        { x: card.x, y: card.y, width: card.width, height: card.height },
      ])
    );

    const key = cardKey(band, shiftedCards);
    if (key === renderedKey) return;
    renderedKey = key;

    allDayLayer.textContent = "";
    for (const pill of band.pills) {
      allDayLayer.append(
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

    layer.textContent = "";
    for (const card of shiftedCards) {
      layer.append(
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
        })
      );
    }
  }

  render();

  return {
    element,
    setEvents(next: ClockEventInput[]): void {
      currentEvents = next;
      renderedKey = null;
      render();
    },
    setTime(next: Date): void {
      currentTime = next;
      render();
    },
    setMode(next: PanelMode): void {
      if (next === currentMode) return;
      currentMode = next;
      currentWidth = PANEL_MODE_WIDTH[currentMode];
      element.setAttribute("viewBox", `0 0 ${currentWidth} ${PANEL_VIEWBOX_HEIGHT}`);
      element.setAttribute("width", String(currentWidth));
      renderedKey = null;
      render();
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
