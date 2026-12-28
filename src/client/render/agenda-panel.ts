/**
 * The agenda panel beside the dial (#39, ADR 0009) — a column of event cards in the 180 units the
 * allocation holds on the right.
 *
 * **Why the panel exists rather than being more dial.** #70's decision: a three-deep cluster's arc
 * titles render at 6.24 units, which is 7.0 mm on a 4 ft board and legible to about a metre. The
 * band keeps those titles — dropping an event's name outright is worse — and the panel becomes the
 * surface that answers *"what is that arc"* from the back of the room, at 21.2576 units — the size a
 * lone arc's own title renders at, so the panel never out-shouts the band it serves (#174).
 *
 * Drawn as its own SVG rather than inside the dial's. Its viewBox is `180 × 600` against the dial's
 * `600 × 600` and the stylesheet gives it exactly `0.3` of the dial's box, so **a unit is the same
 * length in both drawings** and ADR 0009's figures are the numbers in this file. Sharing the dial's
 * SVG would instead put the panel inside a square that fits the shorter axis, and the panel is not
 * square.
 *
 * Geometry and text come from `src/shared/clock/panel-layout.ts`, which is node-testable; the paint
 * is `eventCardNodes` (#38), so a card here and a floating label cannot be restyled independently.
 */
import {
  type AgendaCard,
  type ClockEventInput,
  type PanelMode,
  type TimeFormat,
  PANEL_CARD_FONT_SIZE,
  PANEL_NARROW_WIDTH_UNITS,
  PANEL_WIDE_WIDTH_UNITS,
  PANEL_WIDTH_UNITS,
  agendaEntries,
  planAgendaCards,
} from "../../shared/clock";
import { svg } from "../svg";
import { DIAL_VIEWBOX_SIZE } from "./analog-clock";
import { RECT_PADDING_X, RECT_PADDING_Y, cardStrokeWidth, eventCardNodes } from "./event-card";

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
}

function widthForMode(mode: PanelMode): number {
  return mode === "wide" ? PANEL_WIDE_WIDTH_UNITS : PANEL_NARROW_WIDTH_UNITS;
}

/**
 * Which cards are up, cheaply comparable — the rebuild trigger.
 */
function cardKey(cards: AgendaCard[]): string {
  return cards.map((card) => card.id).join("\n");
}

export function agendaPanel({
  events,
  time,
  showDurations = true,
  timeFormat = "12h",
  mode = "narrow",
}: AgendaPanelParams): AgendaPanelHandle {
  let currentMode: PanelMode = mode;
  let currentWidth = widthForMode(currentMode);

  const element = svg("svg", {
    "data-testid": "agenda-panel",
    viewBox: `0 0 ${currentWidth} ${PANEL_VIEWBOX_HEIGHT}`,
    width: currentWidth,
    height: PANEL_VIEWBOX_HEIGHT,
  });

  const layer = svg("g", { "data-testid": "agenda-cards-layer" });
  element.append(layer);

  let currentEvents = events;
  let currentTime = time;
  let renderedKey: string | null = null;
  /** What the column is naming, for the dial's suppression rule (#172). */
  let namedIds = new Set<string>();

  function render(): void {
    const { cards } = planAgendaCards(
      agendaEntries(currentEvents, currentTime, showDurations, timeFormat),
      {
        width: currentWidth,
        height: PANEL_VIEWBOX_HEIGHT,
        fontSize: PANEL_CARD_FONT_SIZE,
        padding: { x: RECT_PADDING_X, y: RECT_PADDING_Y },
        strokeWidth: cardStrokeWidth(PANEL_CARD_FONT_SIZE),
        sharedTrailingLine: currentMode === "wide",
      }
    );

    // Set before the early return, not after it: the ids are what the column is naming whether or
    // not this call had to repaint, and the dial reads them on its own schedule.
    namedIds = new Set(cards.map((card) => card.id));

    const key = cardKey(cards);
    if (key === renderedKey) return;
    renderedKey = key;

    layer.textContent = "";
    for (const card of cards) {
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
      currentWidth = widthForMode(currentMode);
      element.setAttribute("viewBox", `0 0 ${currentWidth} ${PANEL_VIEWBOX_HEIGHT}`);
      element.setAttribute("width", String(currentWidth));
      renderedKey = null;
      render();
    },
    namedIds(): Set<string> {
      return new Set(namedIds);
    },
  };
}
