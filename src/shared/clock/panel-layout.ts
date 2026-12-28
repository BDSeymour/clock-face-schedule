/**
 * The agenda panel's column and the cards in it (#39, ADR 0009).
 *
 * ADR 0009 allocates the board's spare width once: 180 units of panel on the right, the dial keeping
 * the board's height and centred in what remains. `label-margin.ts` has been subtracting that 180
 * from the labels' allowance since #148, so the column arrives into room already held for it and
 * nothing already drawn moves.
 *
 * Pure arithmetic over numbers the caller reads off the DOM — no host types, so `src/shared/`
 * compiles without the DOM lib (ADR 0003) and every figure here is checkable in node.
 */
import { SWATCH_RESERVE } from './card-swatch';
import { combineTitleWithEmoji, parseEventTitle, roundCoord } from './clock-utils';
import { formatEventDuration } from './duration';
import { visualWidth } from './emoji';
import {
  type CardLine,
  type CardTextRun,
  cardHeightForLineSizes,
  durationFontSize
} from './fit-label';
import { PANEL_RESERVE_UNITS } from './label-margin';
import { CHAR_WIDTH_RATIO, charBudget, normaliseText, packLines, textWidth } from './pack-lines';
import {
  SUPERSCRIPT_SCALE,
  type TimeFormat,
  type TimeSegment,
  formatClockTimeRangeSegments,
  timeSegmentsVisualWidth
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

export type PanelMode = 'wide' | 'narrow';

export interface PanelModeConfig {
  readonly mode: PanelMode;
  readonly widthUnits: number;
  readonly sharedTrailingLine: boolean;
}

/**
 * Card body size: **the size a lone arc's title renders at** — `roundCoord(75.92 × 0.28)`, where
 * 75.92 is `(600 / 2 − EDGE_MARGIN) × ARC_BAND_RATIO` (#174, ADR 0009's third amendment).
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
 * with `agenda-panel.test.ts` asserting it against the size `computeArcTitleLayout` returns for the
 * ring the dial actually draws. The guard is the test, not the expression.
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
 * the labels and the panel start trading width one-for-one, which is the trade the ADR says its 180
 * units must not make. Requiring it puts the threshold at `(600 + 180 + 150.8) / 600` = **1.5513**,
 * which 16:9 (1.911 of content) and 16:10 (1.703) both clear, and which keeps every board that shows
 * a panel on the saturated 13 characters a line.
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
 * Select the adaptive agenda panel mode for `board` (#174 × #169):
 *
 * - `"wide"` (`252u`, shared trailing line) when the board clears `PANEL_WIDE_WIDTH_UNITS` with
 *   at least `max(minMarginUnits, PANEL_WIDE_MIN_MARGIN_UNITS)` per side (`#board` aspect >= `1.9033`).
 * - `"narrow"` (`183u`, separate lines) when the board clears `PANEL_NARROW_WIDTH_UNITS` with at
 *   least `minMarginUnits` per side (`#board` aspect >= `1.5563` at `LABEL_MARGIN_KNEE_UNITS`).
 * - `null` (hidden) otherwise.
 */
export function choosePanelMode(
  board: PanelBoard,
  size: number,
  minMarginUnits = 0
): PanelModeConfig | null {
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
      widthUnits: PANEL_WIDE_WIDTH_UNITS,
      sharedTrailingLine: true
    };
  }
  if (panelFitsBoard(board, size, PANEL_NARROW_WIDTH_UNITS, minMarginUnits)) {
    return {
      mode: 'narrow',
      widthUnits: PANEL_NARROW_WIDTH_UNITS,
      sharedTrailingLine: false
    };
  }
  return null;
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

/** An event resolved to the text and colour a card draws, before it is wrapped or placed. */
export interface AgendaEntry {
  id: string;
  /** The title as it renders — the event's own emoji inline, matching how it was authored (#23). */
  title: string;
  color: string;
  /**
   * Unconditional formatted clock time range segments (#169), derived via
   * `formatClockTimeRangeSegments(start, end, timeFormat)`.
   */
  timeSegments: TimeSegment[];
  /**
   * Formatted event duration (e.g. `"45 min"`, `"1 hr 30"`), or `undefined` when durations are off
   * (`showDurations = false`) or the event is shorter than one minute.
   */
  duration?: string;
}

const SUPERSCRIPT_GLYPHS: Record<string, string> = {
  A: '\u1D2C',
  P: '\u1D3E'
};

function timeSegmentsPlainText(segments: readonly TimeSegment[]): string {
  let out = '';
  for (const segment of segments) {
    if (segment.superscript) {
      for (let i = 0; i < segment.text.length; i += 1) {
        const ch = segment.text.charAt(i);
        out += SUPERSCRIPT_GLYPHS[ch] ?? ch;
      }
    } else {
      out += segment.text;
    }
  }
  return out;
}

/**
 * The events the panel lists: **still running or still to come**, earliest first.
 *
 * Deliberately not scoped to the calendar day. "Whole day" versus "a scrolling window" is #41's two
 * display modes, and day-scoping would empty the panel near midnight — and in demo mode, where the
 * fixture is anchored to the rolling window rather than to a day. "What is running and what is next"
 * is the reading that is honest under both, and it is the placeholder #41 replaces.
 *
 * All-day events are dropped, as they are from the dial.
 *
 * Ties break on id so the order is total: two events starting in the same minute must not swap
 * places between renders on a wall left up for weeks.
 *
 * Every card carries `timeSegments` unconditionally (#169); `showDurations` controls only whether
 * `duration` is populated (#178).
 */
export function agendaEntries(
  events: ClockEventInput[],
  now: Date,
  showDurations = true,
  timeFormat: TimeFormat = '12h'
): AgendaEntry[] {
  const nowMs = now.getTime();

  return events
    .filter((event) => !event.isAllDay && new Date(event.endDate).getTime() > nowMs)
    .sort((a, b) => {
      const byStart = new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      return byStart !== 0 ? byStart : a.id.localeCompare(b.id);
    })
    .map((event) => {
      const parsed = parseEventTitle(event.title, event.fallbackColor);
      const start = new Date(event.startDate);
      const end = new Date(event.endDate);
      const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);

      return {
        id: event.id,
        title: combineTitleWithEmoji(parsed.cleanTitle, parsed.eventEmoji),
        color: parsed.color,
        timeSegments: formatClockTimeRangeSegments(start, end, timeFormat),
        // Empty under a minute, which would otherwise emit a zero-width line. Absent for the whole
        // panel when durations are off (#178), leaving the unconditional time range untouched (#169).
        duration: showDurations ? formatEventDuration(minutes) || undefined : undefined
      };
    });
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
  return segments.map((segment) =>
    segment.superscript
      ? {
          text: segment.text,
          fontSize: supSize,
          fontWeight: 600,
          superscript: true
        }
      : { text: segment.text }
  );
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
  }
): AgendaCardPlan {
  const width = options.width ?? PANEL_WIDTH_UNITS;
  const fontSize = options.fontSize ?? PANEL_CARD_FONT_SIZE;
  const gap = options.gap ?? PANEL_CARD_GAP;
  const maxTitleLines = options.maxTitleLines ?? PANEL_CARD_MAX_TITLE_LINES;
  const padding = options.padding ?? PANEL_CARD_PADDING;
  const stroke = Math.max(0, options.strokeWidth ?? PANEL_CARD_STROKE);
  const sharedTrailingLine = options.sharedTrailingLine ?? width >= PANEL_WIDE_WIDTH_UNITS;

  const cards: AgendaCard[] = [];
  const inset = stroke / 2;
  const cardWidth = Math.max(0, width - stroke);
  const textAreaWidth = Math.max(0, cardWidth - SWATCH_RESERVE - padding.x * 2);
  const titleBudget = charBudget(textAreaWidth, fontSize);
  const durFontSize = durationFontSize(fontSize);
  const durBudget = charBudget(textAreaWidth, durFontSize);
  let y = inset;

  for (const entry of entries) {
    const titleFit = packLines(normaliseText(entry.title), titleBudget, maxTitleLines);
    const lines: string[] = [...titleFit.lines];
    const styledLines: CardLine[] = titleFit.lines.map((line) => ({
      runs: [{ text: line }],
      fontSize
    }));

    const hasTime = entry.timeSegments.length > 0;
    const timeWidth = hasTime
      ? timeSegmentsVisualWidth(entry.timeSegments) * fontSize * CHAR_WIDTH_RATIO
      : 0;
    const timeFits = hasTime && timeWidth <= textAreaWidth;
    const dur = entry.duration && entry.duration.length > 0 ? entry.duration : undefined;
    const durFitsAlone = dur !== undefined && visualWidth(dur) <= durBudget;

    if (timeFits) {
      const timeRuns = timeRunsForSegments(entry.timeSegments, fontSize);
      const timePlain = timeSegmentsPlainText(entry.timeSegments);

      if (sharedTrailingLine && dur !== undefined) {
        const inlineDuration = ` ${dur}`;
        const sharedWidth = timeWidth + textWidth(inlineDuration, durFontSize);
        if (sharedWidth <= textAreaWidth) {
          lines.push(`${timePlain}${inlineDuration}`);
          styledLines.push({
            runs: [...timeRuns, { text: inlineDuration, fontSize: durFontSize }],
            fontSize
          });
        } else {
          // Never drop the time range or overrun the card: fall back to a separate duration line.
          lines.push(timePlain);
          styledLines.push({ runs: timeRuns, fontSize });
          if (durFitsAlone) {
            lines.push(dur);
            styledLines.push({ runs: [{ text: dur }], fontSize: durFontSize });
          }
        }
      } else {
        lines.push(timePlain);
        styledLines.push({ runs: timeRuns, fontSize });
        if (durFitsAlone && dur !== undefined) {
          lines.push(dur);
          styledLines.push({ runs: [{ text: dur }], fontSize: durFontSize });
        }
      }
    } else if (durFitsAlone && dur !== undefined) {
      lines.push(dur);
      styledLines.push({ runs: [{ text: dur }], fontSize: durFontSize });
    }

    const height = cardHeightForLineSizes(
      styledLines.map((line) => line.fontSize),
      fontSize,
      padding.y
    );

    if (y + height + inset > options.height) break;

    cards.push({
      ...entry,
      lines,
      styledLines,
      x: inset,
      y,
      width: cardWidth,
      height,
      didOverflow: titleFit.didOverflow
    });
    y += height + gap;
  }

  return { cards, dropped: entries.length - cards.length };
}
