/**
 * The agenda panel's column and the cards in it (#39, #174 × #169, ADR 0009).
 *
 * ADR 0009 allocates the board's spare width once: an adaptive 183u (16:10 narrow) or 252u (16:9
 * wide) panel on the right, the dial keeping the board's height and centred in what remains.
 * `label-margin.ts` subtracts the active column width from the labels' allowance so floating
 * labels never intrude into the column.
 *
 * Pure arithmetic over numbers the caller reads off the DOM — no host types, so `src/shared/`
 * compiles without the DOM lib (ADR 0003) and every figure here is checkable in node.
 */
import {
  eventProgress,
  findConcurrentGroups,
  findCurrentEventGap,
  formatRemainingDuration
} from './agenda-playhead';
import type { ResolvedAgendaSide } from './agenda-side';
import {
  ALL_DAY_FONT_SIZE,
  ALL_DAY_PILL_GAP,
  ALL_DAY_PILL_HEIGHT,
  ALL_DAY_PILL_PADDING,
  ALL_DAY_PILL_STROKE,
  type AllDayBandPlan,
  type AllDayEntry,
  type AllDayOverflowBadge,
  type AllDayPill,
  planAllDayBand
} from './all-day';
import { SWATCH_RESERVE } from './card-swatch';
import { combineTitleWithEmoji, getDayStart, parseEventTitle, roundCoord } from './clock-utils';
import { formatEventDuration } from './duration';
import {
  type CardLine,
  type CardTextRun,
  cardHeightForLineSizes,
  durationFontSize
} from './fit-label';
import { PANEL_RESERVE_UNITS } from './label-margin';
import {
  type TextWidthMeasurer,
  WIDTH_EPSILON,
  normaliseText,
  packLines,
  textWidth
} from './pack-lines';
import type { DisplayLocale } from './locale';
import {
  SUPERSCRIPT_SCALE,
  type TimeFormat,
  type TimeSegment,
  formatClockTimeRangeSegments,
  segmentsToPlainText
} from './time-format';
import type { ClockEventInput } from './types';

/** Narrow-mode panel width (16:10-class boards): clears `11:30ᴬ–12:15ᴾ` while keeping `?locus=clear` healthy. */
export const PANEL_NARROW_WIDTH_UNITS = PANEL_RESERVE_UNITS;

/** Wide-mode panel width (16:9-class boards): holds a shared `times + duration` trailing line and 6 tall cards. */
export const PANEL_WIDE_WIDTH_UNITS = 252;

/**
 * Default panel width, in the dial's units — equal to narrow mode and `PANEL_RESERVE_UNITS`.
 */
export const PANEL_WIDTH_UNITS = PANEL_NARROW_WIDTH_UNITS;

/**
 * Minimum per-side label margin (in viewBox units) required beside the wide `252u` column before
 * admitting wide mode (#174 × #169).
 *
 * At `145u` per side, `panelFitsBoard(board, 600, 252, 145)` requires `#board` aspect ratio
 * `(600 + 252 + 290) / 600 = 1.9033`. That admits 16:9 boards (rendered `#board` aspect `2.1136`
 * with `#bar` -> `208.1u` margin / `9–10 ch/ln` at 3:00; `1.9107` without `#bar`) while keeping
 * 16:10 boards strictly in narrow `183u` mode (rendered `#board` aspect `1.8834` with `#bar` ->
 * `139.0u < 145u`, preserving `173.5u` margin / `5–6 ch/ln` at 3:00; `1.7026` without `#bar`).
 */
export const PANEL_WIDE_MIN_MARGIN_UNITS = 145;

export type PanelMode = 'wide' | 'narrow' | 'bottom';

/** Canonical viewBox height (in dial units) for the Option N2 bottom horizontal strip (#171). */
export const PANEL_BOTTOM_HEIGHT_UNITS = 124;

/** Default fallback viewBox width (in dial units) when the strip has no measured CSS box yet. */
export const PANEL_BOTTOM_DEFAULT_WIDTH_UNITS = 840;

/** Width (in viewBox units) of the compact all-day prefix slot on the left of the bottom strip. */
export const PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS = 152;

/** Canonical column width (in viewBox units) for each adaptive panel mode. */
export const PANEL_MODE_WIDTH: Record<PanelMode, number> = {
  wide: PANEL_WIDE_WIDTH_UNITS,
  narrow: PANEL_NARROW_WIDTH_UNITS,
  bottom: PANEL_BOTTOM_DEFAULT_WIDTH_UNITS
};

export interface PanelModeConfig {
  readonly mode: PanelMode;
  readonly widthUnits: number;
}

/**
 * Card body size: **the size a lone arc's title renders at** —
 * `roundCoord(((DIAL_VIEWBOX_SIZE / 2 − EDGE_MARGIN) × ARC_BAND_RATIO) × TITLE_FONT_SIZE_RATIO)`
 * using the shared constants in `./dial-geometry` and `./arc-title-layout` (#174, #193, ADR 0009's
 * third amendment).
 *
 * ADR 0009 specified 26, and the panel that shipped at it was the *second-loudest text on the
 * display* — above every arc title and above the floating-label cards it shares its styling with,
 * which inverts the relationship between a surface and the surface it exists to serve. The owner's
 * constraint is a `never`: the panel's type may not exceed the type on a non-stacked arc.
 *
 * **21.2576 and not the 21.26 every document here writes.** The ADR amendment, `arc-title-layout.ts`'s
 * own comment and #174's tables all use the two-decimal shorthand, but `roundCoord` keeps four, so
 * 21.26 sits 0.0024 units *above* the arc title — the one relationship this change exists to invert.
 *
 * **A literal rather than the expression, and that is not laziness.** Writing it as
 * `roundCoord(bandHeight * TITLE_FONT_SIZE_RATIO)` is unshakeable by esbuild, so it drags
 * `TITLE_FONT_SIZE_RATIO` — a pure dial-geometry ratio — plus `roundCoord` into the **server** bundle
 * through `map-event.ts`'s import of the barrel, growing `Code.gs` by 322 bytes of geometry the
 * server has no business carrying (ADR 0003). `index.ts` records the same trap from a regex that
 * would not tree-shake. So this takes the shape `PANEL_CARD_STROKE` below already uses: a literal,
 * guarded by `panel-layout.test.ts` (against `computeArcTitleLayout` over `./dial-geometry`) and
 * `scripts/server-bundle.test.mjs` (against `Code.gs` leaks). The guard is the test, not the
 * expression.
 *
 * What it costs, and it is the only entry that is a cost: reading distance goes from 6.77 m to
 * **5.53 m** by the distance/150 convention. #70's argument for the panel survives it — a three-deep
 * cluster's titles are 6.24 units, about 1.1 m, so the panel is still by a wide margin the most
 * readable statement of an event's name anywhere on the display. What it buys, at the shipped
 * 180-unit column: **13 characters a line before #160's swatch and 12 after it** (from 10 and 9),
 * **six three-line cards** (from five) and eight two-line ones (from seven), and it takes
 * `HH:MM–HH:MM` from unaffordable to affordable — which is #169's choice to make, not this
 * constant's.
 *
 * Per `CLAUDE.md` the arithmetic above is not evidence that it reads from the back of a room, which is
 * why the type lever was rendered and looked at before it landed rather than adopted from the table.
 */
export const PANEL_CARD_FONT_SIZE = 21.2576;

/** Floor scale when shrinking an overflowing agenda card time line (e.g. narrow `zhHans` cross-noon, #282). */
export const MIN_TIME_LINE_SCALE = 0.85;

/**
 * Gap between cards — the largest whole number that keeps the tall-card count, floored.
 *
 * The column's usable height is `600 − PANEL_CARD_STROKE` rather than 600, because half a border
 * falls outside each card and the outermost `<svg>` clips it. At 21.2576 a three-line card is 95.2819
 * units, so six of them leave `598.2994 − 571.6915 = 26.61` for five gaps: **5.3216 is the ceiling
 * and 5 is the value**. Six would hold only five cards.
 *
 * **5 survived #174's type lever by luck rather than design** — at 26 it was the maximum that kept
 * *five* cards, where the ceiling was 5.48. The count moved and the gap did not, so
 * `panel-layout.test.ts` asserts both counts directly rather than against a computed ceiling.
 */
export const PANEL_CARD_GAP = 5;

/**
 * Lines a card's title may wrap to, before its trailing line.
 *
 * Two, so the tall card is three lines — and at 21.2576 units in a column of 598.2994 usable that
 * gives one card more in each column than ADR 0009 costed at 26 (#174):
 *
 * | | units |
 * | --- | --- |
 * | `labelCardHeight(3, 21.2576, 3)` | 95.2819 |
 * | six of them, five 5-unit gaps | 571.6915 + 25 = **596.69**, inside the 598.2994 |
 * | seven | 667.0 + 30 = 697.0 — does not fit |
 * | `labelCardHeight(2, 21.2576, 3)` | 65.5213 |
 * | eight of them, seven gaps | 524.17 + 35 = 559.17 |
 * | nine | 589.69 + 40 = 629.69 — does not fit |
 *
 * > "The panel holds five cards at 26 units over three lines, seven at two lines." — ADR 0009,
 * > whose third amendment takes the body to the arc-title size and the counts to **six and eight**.
 */
export const PANEL_CARD_MAX_TITLE_LINES = 2;

/**
 * Card inset, matching the shared card's `RECT_PADDING_X` / `RECT_PADDING_Y` (#38).
 *
 * Declared here rather than imported because those live in `src/client/`, which `src/shared/` may
 * not reach. `agenda-panel.test.ts` asserts the two pairs are equal, so the duplication is checked
 * rather than trusted.
 */
export const PANEL_CARD_PADDING = { x: 6, y: 3 };

/**
 * Card border weight at the panel's body size — `cardStrokeWidth(PANEL_CARD_FONT_SIZE)` (#38).
 *
 * Restated here for the same reason as the padding, and checked the same way: a border is centred on
 * the rect's edge, so half of it falls outside the card and the column has to leave room for it.
 *
 * Moves with the body size, so #174's type lever took it from 2.08 to 1.7006 — which is why the
 * usable column grew slightly (`600 − stroke`) at the same time the cards got shorter.
 */
export const PANEL_CARD_STROKE = 1.7006;

/** A box in whatever unit the caller measured it in — CSS pixels, at the call sites here. */
export interface PanelBoard {
  width: number;
  height: number;
}

/**
 * Whether the board can carry the panel **without the dial paying for it and without the labels
 * paying either**.
 *
 * The first is ADR 0009's one absolute. The dial is bound by the board's height on any board wide
 * enough that the remainder after the panel is still at least as wide as it is tall, so the board
 * must be `(size + panelUnits) / size` times its own height — **1.3** at ADR 0009's numbers.
 *
 * **1.3 is not enough, and rendering is what said so — twice.** The first attempt required the room
 * beside the dial to cover `--label-frame` (51.29 units), which fixed a 1330×1000 board where
 * `⚫ Assembly` crossed into the column by 5.9 px. That figure was still wrong, because **the frame
 * is the *vertical* allowance and the panel is on the horizontal axis**: on the 1-hour dial a card
 * reaches **138.7 units** past the viewBox, and at 16:10 — one of ADR 0009's two target boards —
 * `?scale=1h&now=07:17&freeze=1` put a card **30.7 px** inside the column against 120.8 units of
 * room.
 *
 * So the condition is stated in the currency that actually bounds a card: **the margin the labels
 * are granted.** `analog-clock.ts` sets `labelAllowance = grantedMargin + EDGE_MARGIN`, so a card's
 * permitted reach past the viewBox *is* that margin — and once the host grants the room that truly
 * exists beside the dial (`measureLabelMargin` measures the row, not the viewport, while the panel
 * is up), a card cannot reach the column at all. That is structural rather than a number to keep
 * true.
 *
 * `minMarginUnits` is then not about collisions but about **cost**: below ADR 0009's 75.4-unit knee
 * the labels and the panel start trading width one-for-one, which is the trade the ADR says the
 * column must not make. At narrow `183u` that puts the threshold at `(600 + 183 + 150.8) / 600` =
 * **1.5563**, which 16:9 (`2.1136` with bar / `1.9107` without) and 16:10 (`1.8834` / `1.7026`)
 * both clear.
 *
 * Measure this on the **container** the dial and panel share, never on the dial's own box. The
 * container's size does not depend on whether the panel is in it; the dial's does, so testing the
 * dial would flap — hiding the panel widens the dial, which re-satisfies the test, which shows the
 * panel, which narrows the dial.
 *
 * `false` on a board with no layout (a jsdom spec, a page before paint), so the absent case is the
 * one an unmeasurable page falls into rather than a panel sized from a zero.
 */
export function panelFitsBoard(
  board: PanelBoard,
  size: number,
  panelUnits: number = PANEL_WIDTH_UNITS,
  minMarginUnits = 0
): boolean {
  if (!(board.width > 0) || !(board.height > 0) || !(size > 0)) return false;

  const needed = size + panelUnits + 2 * Math.max(0, minMarginUnits);
  return board.width >= (board.height * needed) / size;
}

/**
 * Select the adaptive agenda panel mode for `board` (#174 × #169, #171):
 *
 * - `"wide"` (`252u`, shared trailing line) when the board clears `PANEL_WIDE_WIDTH_UNITS` with
 *   at least `max(minMarginUnits, PANEL_WIDE_MIN_MARGIN_UNITS)` per side (`#board` aspect >= `1.9033`).
 * - `"narrow"` (`183u`, separate lines) when the board clears `PANEL_NARROW_WIDTH_UNITS` with at
 *   least `minMarginUnits` per side (`#board` aspect >= `1.5563` at `LABEL_MARGIN_KNEE_UNITS`).
 * - `"bottom"` (Option N2 horizontal strip below the dial, `0u` side reserve) whenever `board`
 *   has positive dimensions (`width > 0 && height > 0`) and side-by-side does not fit.
 * - `null` only when `board` has non-positive dimensions (e.g. unmeasurable jsdom) or `size <= 0`.
 */
export function choosePanelMode(
  board: PanelBoard,
  size: number,
  minMarginUnits = 0
): PanelModeConfig | null {
  if (!(board.width > 0) || !(board.height > 0) || !(size > 0)) return null;

  if (
    panelFitsBoard(
      board,
      size,
      PANEL_WIDE_WIDTH_UNITS,
      Math.max(minMarginUnits, PANEL_WIDE_MIN_MARGIN_UNITS)
    )
  ) {
    return {
      mode: 'wide',
      widthUnits: PANEL_WIDE_WIDTH_UNITS
    };
  }
  if (panelFitsBoard(board, size, PANEL_NARROW_WIDTH_UNITS, minMarginUnits)) {
    return {
      mode: 'narrow',
      widthUnits: PANEL_NARROW_WIDTH_UNITS
    };
  }
  return {
    mode: 'bottom',
    widthUnits: 0
  };
}

/**
 * Whether the column may be drawn at all, before `panelFitsBoard` is asked whether it fits (#185).
 *
 * `?panel=0` is preview tooling rather than a setting: ADR 0009's narrow-display fallback (#39 item
 * 4) is still undesigned, #178's duration wording was chosen *because* it survives a panel-less
 * board, and #179 names a panel-off render as its only outstanding one — and none of that could be
 * looked at, because every board anyone can point a browser at draws a column. `CLAUDE.md`'s rule is
 * that no legibility claim is credible until it is rendered, and this board was exempt by accident.
 *
 * Layered like `?durations=`, most specific first: the templated attribute (what `doGet` saw in the
 * URL), then the page's own query string. On the deployed app `window.location` is the sandbox
 * iframe's rather than the teacher's, so the attribute has to win; on `build/preview.html`, which has
 * no server, the attribute strips to `""` and the query string is the whole of it. An empty or
 * unrecognised layer is *skipped* rather than answered for, which is `resolvePreferences`' own rule —
 * and here the stripped attribute is the common case rather than an edge one.
 *
 * **`1` is not a force-on, and the asymmetry is the point.** It means "draw it where the board can
 * carry it", which is the default — the measurement still runs. Forcing a column onto a board
 * `panelFitsBoard` rejects would take height from the dial (ADR 0009's one absolute) or push the
 * labels below the 75.4-unit knee where the panel and the labels trade width one-for-one, which is
 * the trade the ADR says its 180 units must not make. So this can only take a surface away, never add
 * one the board cannot afford: every picture it produces is one some real board actually draws. A
 * too-narrow board is reached by narrowing the window, which needs no parameter.
 *
 * **No preference, and no notice on screen.** Not a teacher-facing toggle — that is #178's territory
 * — so nothing is stored and there is no control. And unlike `?now=` and `?demo=1` it announces
 * nothing, for a reason that is arithmetic rather than taste: a notice is a grid row and costs the
 * dial a row of height (#115), and the panel-off board's measurements are the whole of what this
 * exists to produce. There is also nothing to announce. A panel-less board is what #171 measures a
 * board doing on its own as it approaches square, with no notice then either, and the dial drawn here
 * is truthful — the clock is the clock and the events are whatever the page was already showing.
 */
export function panelAllowed(layers: readonly (string | null | undefined)[]): boolean {
  for (const value of layers) {
    if (value === "0") return false;
    if (value === "1") return true;
  }
  return true;
}

export const AGENDA_MODES = ['scrolling', 'day'] as const;

export type AgendaMode = (typeof AGENDA_MODES)[number];

/** Synthetic card id for the calm `"Now · Free"` gap card (#40). */
export const EVENT_GAP_CARD_ID = '__event-gap__';

/**
 * Height (in viewBox units) of the bottom right-anchored progress bar on active and gap cards (#40).
 * Literal matching `PROGRESS_BAR_HEIGHT` in `event-card.ts` (ADR 0003); parity-tested in
 * `agenda-panel.test.ts`.
 */
export const PANEL_PROGRESS_BAR_HEIGHT = 5;

/**
 * Horizontal gutter (in viewBox units) reserved on the clock-facing edge of concurrent cards
 * (`size >= 2`) for the G1 concurrency spine (#40).
 */
export const PANEL_SPINE_GUTTER = 8;

/** An event resolved to the text and colour a card draws, before it is wrapped or placed. */
export interface AgendaEntry {
  id: string;
  /** The title as it renders — the event's own emoji inline, matching how it was authored (#23). */
  title: string;
  color: string;
  /**
   * Formatted clock time range segments (#169), derived via
   * `formatClockTimeRangeSegments(start, end, timeFormat)`. Empty on a timed entry only when the
   * viewer turned digital times off (`showDigitalTimes = false`, #241) — the card layout already
   * treats an empty list as "no time line", as it does for the all-day-free gap card.
   */
  timeSegments: TimeSegment[];
  /**
   * Formatted event duration (e.g. `"45 min"`, `"1 hr 30"`), or `formatRemainingDuration`
   * (e.g. `"10m left"`) when active, or `undefined` when durations are off (`showDurations = false`)
   * or an inactive event is shorter than one minute.
   */
  duration?: string;
  /** Optional smaller-font subtitle line (used by `"Now · Free"` gap cards at `durationFontSize`). */
  subtitle?: string;
  /** Epoch milliseconds of event start (or current time for a gap card). */
  startMs: number;
  /** Epoch milliseconds of event end (or next timed event start for a gap card). */
  endMs: number;
  /** True iff `startMs <= nowMs < endMs` for a timed event. */
  isActive: boolean;
  /** True iff `endMs <= nowMs` for a timed event (visible in `"day"` mode). */
  isElapsed: boolean;
  /** Remaining fraction in `[0, 1]` for active timed cards and `"Now · Free"` gap cards (#40). */
  progressRemaining?: number;
  /** True for the synthetic `"Now · Free"` event-gap card (#40). */
  isGap?: boolean;
}

/**
 * The events the panel lists:
 * - `"scrolling"` (default): **still running or still to come** (`endMs > nowMs`), earliest first.
 * - `"day"`: all timed events overlapping the local calendar day `[dayStart, nextMidnight)`,
 *   including earlier elapsed events (marked `isElapsed = true`).
 *
 * Active events replace total duration with remaining time (`"10m left"`, `"<1m left"`) when
 * `showDurations` is `true`, and carry `progressRemaining` for the `5u` white bottom bar (#40).
 *
 * `showDigitalTimes = false` (#241) empties `timeSegments` and nothing else: the duration, the
 * remaining-time text and the progress bar are separate teaching aids and stay under their own
 * switches, so a card can be title-only, durations-only, times-only or both.
 *
 * All-day events are dropped, as they are from the dial.
 *
 * Ties break on id so the order is total: two events starting in the same minute must not swap
 * places between renders on a wall left up for weeks.
 */
export function agendaEntries(
  events: ClockEventInput[],
  now: Date,
  showDurations = true,
  timeFormat: TimeFormat = '12h',
  mode: AgendaMode = 'scrolling',
  showDigitalTimes = true,
  locale: DisplayLocale = 'en'
): AgendaEntry[] {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return [];

  const dayStart = getDayStart(now);
  const dayStartMs = dayStart.getTime();
  const dayEndMs = new Date(
    dayStart.getFullYear(),
    dayStart.getMonth(),
    dayStart.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime();

  const resolved = events
    .map((event) => {
      if (event.isAllDay) return null;
      const start = new Date(event.startDate);
      const end = new Date(event.endDate);
      const startMs = start.getTime();
      const endMs = end.getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
      if (mode === 'day') {
        if (!(startMs < dayEndMs && endMs > dayStartMs)) return null;
      } else if (!(endMs > nowMs)) {
        return null;
      }
      return { event, start, end, startMs, endMs };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      const byStart = a.startMs - b.startMs;
      return byStart !== 0 ? byStart : a.event.id.localeCompare(b.event.id);
    });

  return resolved.map(({ event, start, end, startMs, endMs }) => {
    const parsed = parseEventTitle(event.title, event.fallbackColor);
    const minutes = Math.round((endMs - startMs) / 60_000);
    const progress = eventProgress(startMs, endMs, nowMs);
    const isActive = progress.isActive;
    const isElapsed = endMs <= nowMs;

    const duration = !showDurations
      ? undefined
      : isActive
        ? formatRemainingDuration(progress.remainingMs, locale) || undefined
        : formatEventDuration(minutes, locale) || undefined;

    return {
      id: event.id,
      title: combineTitleWithEmoji(parsed.cleanTitle, parsed.eventEmoji),
      color: parsed.color,
      timeSegments: showDigitalTimes
        ? formatClockTimeRangeSegments(start, end, timeFormat, locale)
        : [],
      duration,
      startMs,
      endMs,
      isActive,
      isElapsed,
      ...(isActive ? { progressRemaining: progress.remainingFraction } : {})
    };
  });
}

/**
 * Build the calm neutral `"Now · Free"` gap card entry when `findCurrentEventGap(events, now)`
 * detects free time before the next upcoming timed event (#40).
 */
export function eventGapEntry(
  events: ClockEventInput[],
  now: Date,
  locale: DisplayLocale = 'en'
): AgendaEntry | null {
  const gap = findCurrentEventGap(events, now, locale);
  if (!gap) return null;

  return {
    id: EVENT_GAP_CARD_ID,
    title: gap.title,
    subtitle: gap.subtitle,
    color: '#6b7280',
    timeSegments: [],
    startMs: now.getTime(),
    endMs: gap.nextStart.getTime(),
    isActive: false,
    isElapsed: false,
    progressRemaining: gap.remainingFraction,
    isGap: true
  };
}

/** An entry wrapped and placed in the column. */
export interface AgendaCard extends AgendaEntry {
  /** Plain-text representation of each rendered line (title lines, then time/duration lines). */
  lines: string[];
  /** Styled lines carrying per-line font size and superscript/inline-duration runs (#169, #144). */
  styledLines: CardLine[];
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * The title did not fit its two lines and is ellipsized.
   *
   * Carried for the caller's benefit, not the renderer's: the panel draws no overflow affordance, on
   * the grounds that the ellipsis is already the affordance and a second mark costs a character.
   */
  didOverflow: boolean;
}

export interface AgendaCardPlan {
  cards: AgendaCard[];
  /**
   * Entries that did not fit the column.
   *
   * Nothing consumes it yet — an overflow affordance is #41's, since what "the rest" means depends
   * on which display mode is running. Returned rather than discarded so a mode does not have to
   * re-derive it.
   */
  dropped: number;
}

function timeRunsForSegments(segments: readonly TimeSegment[], fontSize: number): CardTextRun[] {
  const supSize = roundCoord(fontSize * SUPERSCRIPT_SCALE);
  return segments.map((segment) => {
    if (segment.superscript) {
      return {
        text: segment.text,
        fontSize: supSize,
        fontWeight: segment.fontWeight ?? 600,
        superscript: true
      };
    }
    if (segment.scale !== undefined) {
      return {
        text: segment.text,
        fontSize: roundCoord(fontSize * segment.scale),
        ...(segment.fontWeight !== undefined ? { fontWeight: segment.fontWeight } : {})
      };
    }
    return segment.fontWeight !== undefined
      ? { text: segment.text, fontWeight: segment.fontWeight }
      : { text: segment.text };
  });
}

function measureTimeSegmentsWidth(
  segments: readonly TimeSegment[],
  fontSize: number,
  measureWidth?: TextWidthMeasurer
): number {
  const supSize = roundCoord(fontSize * SUPERSCRIPT_SCALE);
  let total = 0;
  for (const segment of segments) {
    if (segment.superscript) {
      total += textWidth(segment.text, supSize, measureWidth, segment.fontWeight ?? 600);
    } else if (segment.scale !== undefined) {
      const scaledSize = roundCoord(fontSize * segment.scale);
      total += textWidth(segment.text, scaledSize, measureWidth, segment.fontWeight);
    } else {
      total += textWidth(segment.text, fontSize, measureWidth, segment.fontWeight);
    }
  }
  return total;
}

function layoutEntryLines(
  entry: AgendaEntry,
  cardWidth: number,
  fontSize: number,
  durFontSize: number,
  maxTitleLines: number,
  padding: { x: number; y: number },
  sharedTrailingLine: boolean,
  measureWidth?: TextWidthMeasurer
): {
  lines: string[];
  styledLines: CardLine[];
  height: number;
  didOverflow: boolean;
} {
  const textAreaWidth = Math.max(0, cardWidth - SWATCH_RESERVE - padding.x * 2);

  const titleFit = packLines(normaliseText(entry.title), textAreaWidth, maxTitleLines, {
    fontSize,
    measureWidth
  });
  const lines: string[] = [...titleFit.lines];
  const styledLines: CardLine[] = titleFit.lines.map((line) => ({
    runs: [{ text: line }],
    fontSize
  }));

  const hasTime = entry.timeSegments.length > 0;
  let timeFontSize = fontSize;
  let timeWidth = hasTime
    ? measureTimeSegmentsWidth(entry.timeSegments, fontSize, measureWidth)
    : 0;
  let timeFits = hasTime && timeWidth <= textAreaWidth + WIDTH_EPSILON;

  // Bounded auto-scale for overflowing time lines (Option E, #282): keeps authentic `上午`/`下午`
  // at `0.65×` on narrow `183u` cross-noon cards without widening the column or abbreviating markers.
  if (hasTime && !timeFits && timeWidth > 0 && textAreaWidth > 0) {
    const minTimeFontSize = roundCoord(fontSize * MIN_TIME_LINE_SCALE);
    let candidateSize = Math.floor(fontSize * (textAreaWidth / timeWidth) * 10_000) / 10_000;
    if (candidateSize >= minTimeFontSize - 1e-4) {
      let candidateWidth = measureTimeSegmentsWidth(entry.timeSegments, candidateSize, measureWidth);
      if (candidateWidth > textAreaWidth + WIDTH_EPSILON && candidateWidth > 0) {
        candidateSize = Math.floor(candidateSize * (textAreaWidth / candidateWidth) * 10_000) / 10_000;
        candidateWidth = measureTimeSegmentsWidth(entry.timeSegments, candidateSize, measureWidth);
      }
      if (
        candidateSize >= minTimeFontSize - 1e-4 &&
        candidateWidth <= textAreaWidth + WIDTH_EPSILON
      ) {
        timeFontSize = candidateSize;
        timeWidth = candidateWidth;
        timeFits = true;
      }
    }
  }

  const dur = entry.duration && entry.duration.length > 0 ? entry.duration : undefined;
  const durFitsAlone =
    dur !== undefined && textWidth(dur, durFontSize, measureWidth) <= textAreaWidth + WIDTH_EPSILON;
  const inlineDuration = sharedTrailingLine && dur !== undefined ? ` ${dur}` : undefined;
  const sharedFits =
    timeFits &&
    timeFontSize === fontSize &&
    inlineDuration !== undefined &&
    timeWidth + textWidth(inlineDuration, durFontSize, measureWidth) <= textAreaWidth + WIDTH_EPSILON;

  if (sharedFits && inlineDuration !== undefined) {
    lines.push(`${segmentsToPlainText(entry.timeSegments)}${inlineDuration}`);
    styledLines.push({
      runs: [
        ...timeRunsForSegments(entry.timeSegments, fontSize),
        { text: inlineDuration, fontSize: durFontSize }
      ],
      fontSize
    });
  } else {
    if (timeFits) {
      lines.push(segmentsToPlainText(entry.timeSegments));
      styledLines.push({
        runs: timeRunsForSegments(entry.timeSegments, timeFontSize),
        fontSize: timeFontSize
      });
    }
    if (dur !== undefined && durFitsAlone) {
      lines.push(dur);
      styledLines.push({ runs: [{ text: dur }], fontSize: durFontSize });
    }
  }

  if (entry.subtitle && entry.subtitle.length > 0) {
    const subFit = packLines(normaliseText(entry.subtitle), textAreaWidth, 2, {
      fontSize: durFontSize,
      measureWidth
    });
    for (const subLine of subFit.lines) {
      lines.push(subLine);
      styledLines.push({ runs: [{ text: subLine }], fontSize: durFontSize });
    }
  }

  const progressExtra =
    entry.progressRemaining !== undefined && Number.isFinite(entry.progressRemaining)
      ? PANEL_PROGRESS_BAR_HEIGHT
      : 0;
  const height =
    cardHeightForLineSizes(
      styledLines.map((line) => line.fontSize),
      fontSize,
      padding.y
    ) + progressExtra;

  return {
    lines,
    styledLines,
    height,
    didOverflow: titleFit.didOverflow
  };
}

/**
 * Lay entries down the column, top first, while they fit.
 *
 * A card spans the panel's full width so the character budget is the one ADR 0009 costed — the
 * column sits inside `#display`'s frame, so there is no page edge for it to crowd. Height is the
 * card's own, summing each line's font-sized slot height (#144).
 *
 * Stops at the first card that does not fit rather than skipping it for a shorter one behind. The
 * column is in time order and a panel that showed 14:00 above 15:30 above 14:30 would be worse than
 * one that stops.
 */
export function planAgendaCards(
  entries: AgendaEntry[],
  options: {
    width?: number;
    height: number;
    fontSize?: number;
    gap?: number;
    maxTitleLines?: number;
    padding?: { x: number; y: number };
    strokeWidth?: number;
    /**
     * When `true` (wide `252u` mode), place `timeSegments` and `duration` on a single shared
     * trailing line whenever they fit the width budget. When `false` (narrow `183u` mode), place
     * `duration` on a separate smaller-font line below `timeSegments`. Defaults to
     * `width >= PANEL_WIDE_WIDTH_UNITS`.
     */
    sharedTrailingLine?: boolean;
    /** Side of the dial the agenda column sits on (`"right"` insets left; `"left"` keeps `x = inset`). */
    agendaSide?: ResolvedAgendaSide;
    /** Gutter reserved on the clock-facing edge of concurrent cards (`size >= 2`). Defaults to `8u`. */
    spineGutter?: number;
    /** Optional exact text measurer (#230); defaults to `proportionalTextWidth`. */
    measureWidth?: TextWidthMeasurer;
  }
): AgendaCardPlan {
  const width = options.width ?? PANEL_WIDTH_UNITS;
  const fontSize = options.fontSize ?? PANEL_CARD_FONT_SIZE;
  const gap = options.gap ?? PANEL_CARD_GAP;
  const maxTitleLines = options.maxTitleLines ?? PANEL_CARD_MAX_TITLE_LINES;
  const padding = options.padding ?? PANEL_CARD_PADDING;
  const stroke = Math.max(0, options.strokeWidth ?? PANEL_CARD_STROKE);
  const sharedTrailingLine = options.sharedTrailingLine ?? width >= PANEL_WIDE_WIDTH_UNITS;
  const agendaSide = options.agendaSide ?? 'right';
  const spineGutter = Math.max(0, options.spineGutter ?? PANEL_SPINE_GUTTER);
  const measureWidth = options.measureWidth;

  const inset = stroke / 2;
  const fullCardWidth = Math.max(0, width - stroke);
  if (fullCardWidth <= 0) return { cards: [], dropped: entries.length };

  const durFontSize = durationFontSize(fontSize);

  const layoutPass = (concurrentEntryIndices: ReadonlySet<number>) => {
    const cards: AgendaCard[] = [];
    const entryIndices: number[] = [];
    let y = inset;

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const hasGutter = !entry.isGap && spineGutter > 0 && concurrentEntryIndices.has(i);
      const cardWidth = Math.max(0, fullCardWidth - (hasGutter ? spineGutter : 0));
      const cardX = hasGutter && agendaSide === 'right' ? roundCoord(inset + spineGutter) : inset;

      const { lines, styledLines, height, didOverflow } = layoutEntryLines(
        entry,
        cardWidth,
        fontSize,
        durFontSize,
        maxTitleLines,
        padding,
        sharedTrailingLine,
        measureWidth
      );

      if (y + height + inset > options.height) break;

      cards.push({
        ...entry,
        lines,
        styledLines,
        x: cardX,
        y,
        width: roundCoord(cardWidth),
        height,
        didOverflow
      });
      entryIndices.push(i);
      y += height + gap;
    }

    return { cards, entryIndices };
  };

  let concurrentIndices = new Set<number>();
  let pass = layoutPass(concurrentIndices);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const timedVisible: { entryIndex: number; startMs: number; endMs: number }[] = [];
    for (let k = 0; k < pass.cards.length; k += 1) {
      const card = pass.cards[k];
      if (!card.isGap) {
        timedVisible.push({
          entryIndex: pass.entryIndices[k],
          startMs: card.startMs,
          endMs: card.endMs
        });
      }
    }

    const groups = findConcurrentGroups(timedVisible);
    let added = false;
    for (const group of groups) {
      for (let g = group.startIndex; g <= group.endIndex; g += 1) {
        const entryIndex = timedVisible[g].entryIndex;
        if (!concurrentIndices.has(entryIndex)) {
          concurrentIndices.add(entryIndex);
          added = true;
        }
      }
    }

    if (!added) break;
    pass = layoutPass(concurrentIndices);
  }

  return { cards: pass.cards, dropped: entries.length - pass.cards.length };
}

/**
 * Lay out today's all-day events as a compact left-side prefix block inside the Option N2 bottom
 * horizontal strip (#171), stacking up to 2 rows cleanly within `height` without colliding with
 * timed cards.
 */
export function planBottomAllDayBand(
  entries: readonly AllDayEntry[],
  options: {
    width?: number;
    height?: number;
    fontSize?: number;
    strokeWidth?: number;
    pillHeight?: number;
    gap?: number;
    padding?: { x: number; y: number };
    measureWidth?: TextWidthMeasurer;
  } = {}
): AllDayBandPlan {
  if (entries.length === 0) {
    return { pills: [], overflowCount: 0, overflowBadge: null, bandHeight: 0 };
  }

  const width = options.width ?? PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS;
  const height = options.height ?? PANEL_BOTTOM_HEIGHT_UNITS;
  const fontSize = options.fontSize ?? ALL_DAY_FONT_SIZE;
  const stroke = Math.max(0, options.strokeWidth ?? ALL_DAY_PILL_STROKE);
  const pillHeight = options.pillHeight ?? ALL_DAY_PILL_HEIGHT;
  const gap = options.gap ?? ALL_DAY_PILL_GAP;
  const padding = options.padding ?? ALL_DAY_PILL_PADDING;
  const measureWidth = options.measureWidth;

  const usableWidth = Math.max(0, width - stroke);
  const usableHeight = Math.max(0, height - stroke);
  if (usableWidth <= 0 || usableHeight < pillHeight) {
    return { pills: [], overflowCount: entries.length, overflowBadge: null, bandHeight: 0 };
  }

  const inset = stroke / 2;
  const canStackTwo = pillHeight * 2 + gap <= usableHeight;

  if (entries.length === 1 || !canStackTwo) {
    const first = planAllDayBand([entries[0]], {
      width,
      fontSize,
      strokeWidth: stroke,
      pillHeight,
      gap,
      padding,
      measureWidth
    });
    const offsetY = roundCoord((usableHeight - pillHeight) / 2);
    const pills = first.pills.map((pill) => ({ ...pill, y: roundCoord(pill.y + offsetY) }));
    return {
      pills,
      overflowCount: Math.max(0, entries.length - pills.length),
      overflowBadge: null,
      bandHeight: roundCoord(pillHeight + stroke)
    };
  }

  const totalBlockHeight = pillHeight * 2 + gap;
  const startY = roundCoord(inset + (usableHeight - totalBlockHeight) / 2);

  if (entries.length === 2) {
    const first = planAllDayBand([entries[0]], {
      width,
      fontSize,
      strokeWidth: stroke,
      pillHeight,
      gap,
      padding,
      measureWidth
    });
    const second = planAllDayBand([entries[1]], {
      width,
      fontSize,
      strokeWidth: stroke,
      pillHeight,
      gap,
      padding,
      measureWidth
    });
    const pills: AllDayPill[] = [
      ...first.pills.map((pill) => ({ ...pill, y: startY })),
      ...second.pills.map((pill) => ({ ...pill, y: roundCoord(startY + pillHeight + gap) }))
    ];
    return {
      pills,
      overflowCount: 0,
      overflowBadge: null,
      bandHeight: roundCoord(totalBlockHeight + stroke)
    };
  }

  const first = planAllDayBand([entries[0]], {
    width,
    fontSize,
    strokeWidth: stroke,
    pillHeight,
    gap,
    padding,
    measureWidth
  });
  const overflowCount = entries.length - 1;
  const badgeText = `+${overflowCount} more`;
  const badgeWidth = Math.min(
    usableWidth,
    textWidth(badgeText, fontSize, measureWidth) + padding.x * 2
  );
  const overflowBadge: AllDayOverflowBadge = {
    text: badgeText,
    x: roundCoord(inset),
    y: roundCoord(startY + pillHeight + gap),
    width: roundCoord(badgeWidth),
    height: roundCoord(pillHeight)
  };
  return {
    pills: first.pills.map((pill) => ({ ...pill, y: startY })),
    overflowCount,
    overflowBadge,
    bandHeight: roundCoord(totalBlockHeight + stroke)
  };
}

/**
 * Lay agenda entries horizontally along the Option N2 bottom strip (#171).
 *
 * Cards are ordered by nearest end time left-to-right (`a.endMs - b.endMs`, tie-breaking by
 * `startMs` then `id`), with any `"Now · Free"` gap card pinned first on the left.
 */
export function planBottomStripCards(
  entries: AgendaEntry[],
  options: {
    width: number;
    height?: number;
    fontSize?: number;
    gap?: number;
    maxTitleLines?: number;
    padding?: { x: number; y: number };
    strokeWidth?: number;
    startX?: number;
    measureWidth?: TextWidthMeasurer;
  }
): AgendaCardPlan {
  if (entries.length === 0) return { cards: [], dropped: 0 };

  const height = options.height ?? PANEL_BOTTOM_HEIGHT_UNITS;
  const fontSize = options.fontSize ?? PANEL_CARD_FONT_SIZE;
  const gap = options.gap ?? PANEL_CARD_GAP;
  const maxTitleLines = options.maxTitleLines ?? PANEL_CARD_MAX_TITLE_LINES;
  const padding = options.padding ?? PANEL_CARD_PADDING;
  const stroke = Math.max(0, options.strokeWidth ?? PANEL_CARD_STROKE);
  const measureWidth = options.measureWidth;

  const inset = stroke / 2;
  const startX = Math.max(inset, options.startX ?? inset);
  const rightLimit = options.width - inset;
  const availableWidth = rightLimit - startX;
  const usableHeight = Math.max(0, height - stroke);
  if (availableWidth <= 0 || usableHeight <= 0) {
    return { cards: [], dropped: entries.length };
  }

  const minCardWidth = Math.max(0, PANEL_NARROW_WIDTH_UNITS - stroke);
  const maxCardWidth = Math.max(minCardWidth, PANEL_WIDE_WIDTH_UNITS - stroke);
  if (minCardWidth <= 0) return { cards: [], dropped: entries.length };

  const unboundedWidth = options.width === Number.POSITIVE_INFINITY;
  const maxSlots = unboundedWidth
    ? entries.length
    : Math.floor((availableWidth + gap) / (minCardWidth + gap));
  if (maxSlots <= 0) return { cards: [], dropped: entries.length };

  // Floor at 4 decimals so summing slot widths + gaps never overflows `rightLimit` by rounding.
  const rawCardWidth = unboundedWidth
    ? maxCardWidth
    : Math.min(maxCardWidth, (availableWidth - gap * (maxSlots - 1)) / maxSlots);
  const cardWidth = Math.floor(rawCardWidth * 10_000) / 10_000;
  const durFontSize = durationFontSize(fontSize);

  // Order nearest-end-time left-to-right; future RTL script locales should mirror this strip right-to-left.
  const ordered = [...entries].sort((a, b) => {
    if (Boolean(a.isGap) !== Boolean(b.isGap)) return a.isGap ? -1 : 1;
    const byEnd = a.endMs - b.endMs;
    if (byEnd !== 0) return byEnd;
    const byStart = a.startMs - b.startMs;
    if (byStart !== 0) return byStart;
    return a.id.localeCompare(b.id);
  });

  const cards: AgendaCard[] = [];
  const rowHeight = roundCoord(usableHeight);
  const rowY = roundCoord(inset);

  for (let i = 0; i < ordered.length && cards.length < maxSlots; i += 1) {
    const entry = ordered[i];
    const cardX = roundCoord(startX + cards.length * (cardWidth + gap));
    if (cardX + cardWidth > rightLimit + 1e-6) break;

    const { lines, styledLines, height: naturalHeight, didOverflow } = layoutEntryLines(
      entry,
      cardWidth,
      fontSize,
      durFontSize,
      maxTitleLines,
      padding,
      true,
      measureWidth
    );
    if (naturalHeight > usableHeight + 1e-6) continue;

    cards.push({
      ...entry,
      lines,
      styledLines,
      x: cardX,
      y: rowY,
      width: cardWidth,
      height: rowHeight,
      didOverflow
    });
  }

  return { cards, dropped: entries.length - cards.length };
}
