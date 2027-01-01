import { describe, expect, it } from 'vitest';
import { computeArcTitleLayout } from './arc-title-layout';
import { ARC_BAND_RATIO, DIAL_VIEWBOX_SIZE, EDGE_MARGIN } from './dial-geometry';
import { DURATION_MIN_FONT_SIZE, LINE_HEIGHT_RATIO, labelCardHeight } from './fit-label';
import {
  AGENDA_MODES,
  EVENT_GAP_CARD_ID,
  PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS,
  PANEL_BOTTOM_DEFAULT_WIDTH_UNITS,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_CARD_FONT_SIZE,
  PANEL_CARD_GAP,
  PANEL_CARD_MAX_TITLE_LINES,
  PANEL_CARD_PADDING,
  PANEL_CARD_STROKE,
  PANEL_MODE_WIDTH,
  PANEL_NARROW_WIDTH_UNITS,
  PANEL_PROGRESS_BAR_HEIGHT,
  PANEL_SPINE_GUTTER,
  PANEL_WIDE_MIN_MARGIN_UNITS,
  PANEL_WIDE_WIDTH_UNITS,
  PANEL_WIDTH_UNITS,
  type AgendaEntry,
  agendaEntries,
  choosePanelMode,
  eventGapEntry,
  panelAllowed,
  panelFitsBoard,
  planAgendaCards,
  planBottomAllDayBand,
  planBottomStripCards
} from './panel-layout';
import {
  ALL_DAY_PILL_GAP,
  ALL_DAY_PILL_HEIGHT,
  ALL_DAY_PILL_STROKE,
  type AllDayEntry
} from './all-day';
import { SWATCH_RESERVE } from './card-swatch';
import { LABEL_MARGIN_KNEE_UNITS, PANEL_RESERVE_UNITS, noticeFreeDialBox } from './label-margin';
import { visualWidth } from './emoji';
import { CHAR_WIDTH_RATIO, charBudget } from './pack-lines';
import {
  SUPERSCRIPT_SCALE,
  formatClockTimeRangeSegments,
  timeSegmentsVisualWidth
} from './time-format';
import type { ClockEventInput } from './types';

const DIAL_SIZE = DIAL_VIEWBOX_SIZE;
const PANEL_HEIGHT = DIAL_VIEWBOX_SIZE;

function event(
  id: string,
  title: string,
  startMinutes: number,
  endMinutes: number,
  isAllDay = false
): ClockEventInput {
  const at = (minutes: number) => new Date(2026, 7, 22, 9, 0, 0).getTime() + minutes * 60_000;
  return {
    id,
    title,
    startDate: new Date(at(startMinutes)).toISOString(),
    endDate: new Date(at(endMinutes)).toISOString(),
    isAllDay,
    fallbackColor: '#3b82f6'
  };
}

const NOW = new Date(2026, 7, 22, 9, 0, 0);

/**
 * Cards of `lines` lines that fit down the column at `gap` between them.
 *
 * Half a border falls outside the card at each end of the column, so the usable height is
 * `600 − stroke` rather than 600. Getting that wrong is what would silently drop the count.
 */
function cardCount(lines: number, gap: number = PANEL_CARD_GAP): number {
  const height = labelCardHeight(lines, PANEL_CARD_FONT_SIZE, PANEL_CARD_PADDING.y);
  const inset = PANEL_CARD_STROKE / 2;

  let count = 0;
  let y = inset;
  while (y + height + inset <= PANEL_HEIGHT) {
    y += height + gap;
    count += 1;
  }

  return count;
}

describe('PANEL_CARD_FONT_SIZE', () => {
  it('matches the title font size of a lone arc built from shared dial geometry (#174, #193)', () => {
    const outerRadius = DIAL_VIEWBOX_SIZE / 2 - EDGE_MARGIN;
    const bandHeight = outerRadius * ARC_BAND_RATIO;
    const layout = computeArcTitleLayout({
      title: 'Yoga',
      arcSpan: 90,
      innerRadius: outerRadius - bandHeight,
      outerRadius
    });

    expect(layout.fit.lines).toHaveLength(1);
    expect(PANEL_CARD_FONT_SIZE).toBe(layout.titleFontSize);
  });
});

describe('PANEL_WIDTH_UNITS', () => {
  /**
   * The narrow column drawn and the default width held out of the labels' margin are one number
   * (`183u`), and wide mode is locked at `252u` (#174 × #169).
   */
  it('matches PANEL_NARROW_WIDTH_UNITS (183u) and PANEL_RESERVE_UNITS, with wide mode at 252u', () => {
    expect(PANEL_NARROW_WIDTH_UNITS).toBe(183);
    expect(PANEL_WIDE_WIDTH_UNITS).toBe(252);
    expect(PANEL_WIDTH_UNITS).toBe(PANEL_NARROW_WIDTH_UNITS);
    expect(PANEL_WIDTH_UNITS).toBe(PANEL_RESERVE_UNITS);
  });
});

describe('panelFitsBoard', () => {
  /**
   * ADR 0009's one absolute: "The dial never pays." The threshold at narrow `183u` is
   * `(600 + 183) / 600 = 1.305` (`1305 × 1000`).
   */
  it.each([
    ['16:9', 1920, 1080, true],
    ['16:10', 1920, 1200, true],
    ['16:9 portrait', 1080, 1920, false],
    ['square', 1000, 1000, false],
    ['exactly at the 1.305 threshold', 1305, 1000, true],
    ['a hair under it', 1304.9, 1000, false]
  ])('%s → %s', (_name, width, height, expected) => {
    expect(panelFitsBoard({ width, height }, DIAL_SIZE)).toBe(expected);
  });

  it('is false on a board with no layout, so an unmeasurable page shows no panel', () => {
    expect(panelFitsBoard({ width: 0, height: 0 }, DIAL_SIZE)).toBe(false);
    expect(panelFitsBoard({ width: 1920, height: 1080 }, 0)).toBe(false);
  });

  /**
   * The threshold is `(size + panel) / size`, so it has to move when the panel does. A hard-coded
   * 1.3 would keep a wider panel on a board that can no longer afford it — which is the dial paying.
   */
  it('moves with the panel width rather than pinning 1.3', () => {
    expect(panelFitsBoard({ width: 1300, height: 1000 }, DIAL_SIZE, 360)).toBe(false);
    expect(panelFitsBoard({ width: 1600, height: 1000 }, DIAL_SIZE, 360)).toBe(true);
  });

  /**
   * **The case rendering caught and 1,608 tests did not**, in its corrected form.
   *
   * The dial keeping its height is not enough. At 1330×1000 the board clears the 1.3 threshold — the
   * dial is still full height — and `⚫ Assembly`'s card crossed into the column by 5.9 px. The first
   * fix required the room beside the dial to cover `--label-frame`, which was still the wrong
   * currency: the frame is the *vertical* allowance, and on the 1-hour dial a card reaches 138.7
   * units, so at 16:10 a card went 30.7 px into the column against 120.8 units of room.
   *
   * A card can no longer reach the column at all — the host grants the labels the room that exists
   * rather than the viewport's share of it — so what this gates is *cost*: below ADR 0009's 75.4-unit
   * knee the panel and the labels trade width one-for-one. 16:10 is the ADR's binding aspect and must
   * keep its panel, which is the row that makes this more than "reject narrow boards".
   *
   * The figures below are the rendered content boxes, so they are the numbers the client measures.
   */
  it.each([
    ['16:9', 1762.3, 922.3, true],
    ['16:10 — ADR 0009’s binding aspect, which must keep its panel', 1744.8, 1024.8, true],
    ['the 1330×1000 board a card intruded on', 1184, 854, false],
    ['4:3, the same shape', 912, 656, false],
    ['1400×1000, above the dial-size threshold but below the knee', 1254, 854, false]
  ])('shows the panel only where the labels stay saturated: %s', (_name, width, height, expected) => {
    expect(
      panelFitsBoard({ width, height }, DIAL_SIZE, PANEL_RESERVE_UNITS, LABEL_MARGIN_KNEE_UNITS)
    ).toBe(expected);
  });

  /** Zero is the dial-size condition alone — the default, and what an unmeasurable page gives. */
  it('falls back to the dial-size condition with no minimum margin', () => {
    expect(panelFitsBoard({ width: 1305, height: 1000 }, DIAL_SIZE, PANEL_RESERVE_UNITS, 0)).toBe(true);
  });

  it('treats a negative minimum as none rather than as credit', () => {
    expect(panelFitsBoard({ width: 1305, height: 1000 }, DIAL_SIZE, PANEL_RESERVE_UNITS, -500)).toBe(true);
  });
});

describe('choosePanelMode (#174 × #169, #171)', () => {
  /**
   * Exact `#board` aspect thresholds:
   * - Wide (`252u`, shared trailing line): `(600 + 252 + 2 × 145) / 600 = 1.9033...`
   * - Narrow (`183u`, separate lines): `(600 + 183 + 2 × 75.4) / 600 = 1.5563...`
   * - Below `1.5563` with positive dimensions: `'bottom'` (`0u` side reserve, Option N2 strip)
   * - Non-positive dimensions (`width <= 0` or `height <= 0`): `null`
   */
  it.each([
    ['16:9 rendered #board with #bar (aspect 2.1136)', 1762.32, 833.76, 'wide', 252],
    ['16:9 1366×768 with #bar (aspect 2.1148)', 1253.9, 592.9, 'wide', 252],
    ['16:9 no-bar #board (aspect ~1.911)', 1762.3, 922.3, 'wide', 252],
    ['16:10 rendered #board with #bar (aspect 1.8834)', 1744.8, 926.4, 'narrow', 183],
    ['16:10 1440×900 with #bar (aspect 1.8834)', 1308.6, 694.8, 'narrow', 183],
    ['16:10 no-bar #board (aspect ~1.703)', 1744.8, 1024.8, 'narrow', 183],
    ['3:2 with #bar (aspect 1.7539)', 1949.76, 1111.68, 'narrow', 183]
  ] as const)(
    '%s → %s (%iu)',
    (_label, width, height, mode, widthUnits) => {
      expect(choosePanelMode({ width, height }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)).toEqual({
        mode,
        widthUnits
      });
    }
  );

  it.each([
    ['4:3 rendered #board with #bar (aspect 1.5380)', 911.9, 592.9],
    ['4:3 no-bar #board (aspect 1.390)', 912, 656],
    ['1330×1000 no-bar #board', 1184, 854],
    ['square board', 1000, 1000],
    ['portrait board', 1080, 1920]
  ])('selects Option N2 bottom strip on %s', (_label, width, height) => {
    expect(choosePanelMode({ width, height }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)).toEqual({
      mode: 'bottom',
      widthUnits: 0
    });
  });

  it.each([
    ['unlaid-out zero board', 0, 0],
    ['zero width board', 0, 768],
    ['negative height board', 1024, -10]
  ])('returns null on non-positive dimensions (%s)', (_label, width, height) => {
    expect(choosePanelMode({ width, height }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)).toBeNull();
  });

  it('switches cleanly at the exact mathematical wide, narrow, and bottom boundaries', () => {
    const wideNeeded = DIAL_SIZE + PANEL_WIDE_WIDTH_UNITS + 2 * PANEL_WIDE_MIN_MARGIN_UNITS;
    const narrowNeeded = DIAL_SIZE + PANEL_NARROW_WIDTH_UNITS + 2 * LABEL_MARGIN_KNEE_UNITS;

    expect(
      choosePanelMode({ width: wideNeeded, height: DIAL_SIZE }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode
    ).toBe('wide');
    expect(
      choosePanelMode({ width: wideNeeded - 0.1, height: DIAL_SIZE }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode
    ).toBe('narrow');
    expect(
      choosePanelMode({ width: narrowNeeded, height: DIAL_SIZE }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode
    ).toBe('narrow');
    expect(
      choosePanelMode({ width: narrowNeeded - 0.1, height: DIAL_SIZE }, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)
    ).toEqual({
      mode: 'bottom',
      widthUnits: 0
    });
    expect(PANEL_MODE_WIDTH.bottom).toBe(PANEL_BOTTOM_DEFAULT_WIDTH_UNITS);
  });

  it('remains notice-invariant on 4:3 (1024x768) and 1410x1000 when #status toggles', () => {
    // 1024x768 (#board without notice = 911.872 x 592.896, aspect 1.538 -> bottom).
    // Even if a visible #status row shrinks #board height by 82px (911.872 x 510.896 -> 1.785),
    // noticeFreeDialBox restores the notice-free height so mode stays 'bottom'.
    const board43Hidden = { width: 911.872, height: 592.896 };
    const board43Visible = noticeFreeDialBox({ width: 911.872, height: 510.896 }, 629.96, 711.96);
    expect(choosePanelMode(board43Hidden, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe('bottom');
    expect(choosePanelMode(board43Visible, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe('bottom');

    // 1410x1000 (#board without notice = 1264 x 772, aspect 1.637 -> narrow).
    // A visible #status row shrinks #board height (e.g. 1264 x 660 -> aspect 1.915, past wide!).
    // noticeFreeDialBox restores 772px so mode stays 'narrow'.
    const board1410Hidden = { width: 1264, height: 772 };
    const board1410Visible = noticeFreeDialBox({ width: 1264, height: 660 }, 815, 927);
    expect(choosePanelMode(board1410Hidden, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe('narrow');
    expect(choosePanelMode(board1410Visible, DIAL_SIZE, LABEL_MARGIN_KNEE_UNITS)?.mode).toBe('narrow');
  });
});

describe('panelAllowed', () => {
  /**
   * The layers as `main.ts` hands them over: the templated attribute first, the page's own query
   * string second. `undefined` is an absent attribute (a jsdom mount, a page with no `data-panel`),
   * `''` is a **stripped** one — which is what `build/preview.html` and every real load with no
   * `?panel=` actually carry, so it is the common case rather than an edge one.
   */
  it.each([
    ['both layers silent', [undefined, null], true],
    ['a stripped attribute and no parameter — the preview, and every ordinary load', ['', null], true],
    ['?panel=0 in the query string', ['', '0'], false],
    ['?panel=1 in the query string', ['', '1'], true],
    ['the templated attribute, which doGet saw', ['0', null], false],
    ['the attribute winning over a contrary query string', ['0', '1'], false],
    ['the attribute winning the other way, so neither direction is special', ['1', '0'], true],
    ['an unrecognised attribute falling through to the parameter', ['yes', '0'], false],
    ['an unrecognised value in both layers', ['off', 'false'], true],
    ['no layers at all', [], true]
  ])('%s', (_name, layers, expected) => {
    expect(panelAllowed(layers as (string | null | undefined)[])).toBe(expected);
  });

  /**
   * **`1` means "draw it where the board can carry it", not "draw it regardless"** — the one decision
   * in #185, and what this asserts is the half that lives in this function: that no value of the
   * parameter ever answers `true` for a *reason of its own*. `panelAllowed`'s docstring carries why.
   *
   * The other half — that `showPanel` puts this ahead of `panelFitsBoard` rather than instead of it —
   * is not assertable here and is not asserted here. **An earlier version tried, and the attempt was
   * worse than the omission**: it re-typed `showPanel`'s conjunction as
   * `expect(panelAllowed([…]) && fits).toBe(false)` on a board where the line above had already
   * established `fits === false`, so the expectation could not fail for any implementation of
   * `panelAllowed` at all — four assertions carrying no information, under a title claiming the
   * guarantee. `main-load-order.test.ts` binds the conjunction to the source instead, which is the
   * only place that relationship exists.
   */
  it.each([['0', false], ['1', true], ['', true], ['anything', true]])(
    'answers %s for ?panel=%s with no view of the board',
    (value, expected) => {
      expect(panelAllowed(['', value])).toBe(expected);
    }
  );

  /**
   * The fit test's own answer on a board that fails it, so the two halves of `showPanel`'s expression
   * are each pinned somewhere.
   *
   * **These are `#board`'s dimensions, not a viewport's** — the row the dial and the column share,
   * after ADR 0008's bar and `--label-frame` have taken theirs. An actual 1184×854 *window* draws a
   * panel quite happily (the row is 1059 × 659 by then, which passes), so reproducing this by resizing
   * a browser to 1184×854 and finding a column is the expected result rather than a contradiction.
   */
  it('rejects a board too narrow to carry a column without the labels paying', () => {
    expect(
      panelFitsBoard({ width: 1184, height: 854 }, DIAL_SIZE, PANEL_RESERVE_UNITS, LABEL_MARGIN_KNEE_UNITS)
    ).toBe(false);
  });
});

describe('the card geometry against ADR 0009', () => {
  /**
   * ADR 0009 wrote this as *"five cards at 26 units over three lines, seven at two lines"*, and its
   * third amendment moves the body to the arc-title size (#174), which buys **one more card in each
   * column**: six and eight.
   *
   * This is the arithmetic the 180-unit allocation was chosen on, so the constants have to keep
   * reproducing it. A change to the font size, the gap or the title line cap that quietly holds one
   * fewer has given up part of the panel's own justification (#70) without saying so — which is why
   * these are numbers rather than a `>= 5`.
   */
  it.each([
    [3, 6],
    [2, 8]
  ])('holds %i-line cards, %i of them', (lines, expected) => {
    expect(cardCount(lines)).toBe(expected);
  });

  /**
   * The gap is the largest whole number that keeps the tall-card count, and being *at* that maximum is
   * the property — not the value 5 being right. One more unit costs a card.
   *
   * **Stated as the two counts rather than against a computed ceiling**, because the ceiling form had a
   * dead half. `cardCount(3, g) === n` is algebraically the same inequality as `g <= ceiling(n)`, so
   * once the count was derived from the gap, asserting `gap <= ceiling` could not fail for any gap at
   * all — the work was being done entirely by the `gap + 1` bound beside it. The pair below says the
   * same thing with nothing vacuous in it, and it does not need the ceiling arithmetic to be right.
   *
   * That 5 survived #174's type lever is luck, not design: at 26 it was the maximum that kept *five*
   * cards, and at 21.2576 it is the maximum that keeps *six* (the ceiling being 5.3216).
   */
  it('sets the gap at the maximum that still keeps six tall cards', () => {
    expect(cardCount(3, PANEL_CARD_GAP)).toBe(6);
    expect(cardCount(3, PANEL_CARD_GAP + 1)).toBeLessThan(6);
  });

  /** The tall card is the title's line cap plus the one trailing line. */
  it('makes the tall card three lines', () => {
    expect(PANEL_CARD_MAX_TITLE_LINES + 1).toBe(3);
  });

  /**
   * ADR 0009: *"It holds 10 characters a line at 26 units."* That figure is what justifies 180 rather
   * than something smaller, so nothing may quietly eat into it — and #160's swatch openly does, by
   * the one character its own costing prices it at.
   *
   * The third amendment's type lever (#174) moves both: **13 before the swatch and 12 after it** at
   * 21.2576. Both are asserted, as before, so the *reason* the shipped figure is the lower of the two
   * stays visible rather than 13 drifting to 12 unremarked. The swatch still costs exactly one
   * character, which is worth knowing did not change with the body size.
   */
  it('holds 12 ch/ln in narrow 183u mode and 18 ch/ln in wide 252u mode after the flush swatch', () => {
    const narrowCardWidth = PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE;
    const wideCardWidth = PANEL_WIDE_WIDTH_UNITS - PANEL_CARD_STROKE;

    expect(
      charBudget(narrowCardWidth - SWATCH_RESERVE - PANEL_CARD_PADDING.x * 2, PANEL_CARD_FONT_SIZE)
    ).toBe(12);
    expect(
      charBudget(wideCardWidth - SWATCH_RESERVE - PANEL_CARD_PADDING.x * 2, PANEL_CARD_FONT_SIZE)
    ).toBe(18);
  });

  it('clears worst-case crossing-noon 11:30ᴬ–12:15ᴾ in narrow 183u mode under CHAR_WIDTH_RATIO = 0.6', () => {
    const textAreaWidth =
      PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE - SWATCH_RESERVE - PANEL_CARD_PADDING.x * 2;
    const crossingNoon = formatClockTimeRangeSegments(
      new Date(2026, 7, 22, 11, 30, 0),
      new Date(2026, 7, 22, 12, 15, 0),
      '12h'
    );
    const widthUnits =
      timeSegmentsVisualWidth(crossingNoon, SUPERSCRIPT_SCALE) *
      PANEL_CARD_FONT_SIZE *
      CHAR_WIDTH_RATIO;

    expect(widthUnits).toBeLessThanOrEqual(textAreaWidth);
    expect(visualWidth('09:00–09:45')).toBe(11);

    // Even with the 8u G1 concurrency spine gutter, narrow 183u cards still keep 12 ch/ln and
    // clear worst-case crossing-noon 11:30ᴬ–12:15ᴾ.
    const concurrentTextAreaWidth = textAreaWidth - PANEL_SPINE_GUTTER;
    expect(charBudget(concurrentTextAreaWidth, PANEL_CARD_FONT_SIZE)).toBe(12);
    expect(widthUnits).toBeLessThanOrEqual(concurrentTextAreaWidth);
  });

  it('keeps cross-noon 12h time lines on narrow 183u concurrent cards for es and zhHans with Option E bounded auto-scale (#282)', () => {
    const start = new Date(2026, 7, 22, 11, 30, 0);
    const end = new Date(2026, 7, 22, 12, 15, 0);
    const makePair = (locale: 'en' | 'es' | 'zhHans') =>
      agendaEntries(
        [
          {
            id: 'a',
            title: 'Morning',
            startDate: start.toISOString(),
            endDate: end.toISOString(),
            isAllDay: false,
            fallbackColor: '#3b82f6'
          },
          {
            id: 'b',
            title: 'Overlap',
            startDate: new Date(2026, 7, 22, 11, 45, 0).toISOString(),
            endDate: new Date(2026, 7, 22, 12, 30, 0).toISOString(),
            isAllDay: false,
            fallbackColor: '#22c55e'
          }
        ],
        new Date(2026, 7, 22, 9, 0, 0),
        true,
        '12h',
        'scrolling',
        true,
        locale
      );

    for (const [locale, expectedPlain, expectScaled] of [
      ['en', '11:30ᴬ–12:15ᴾ', false],
      ['es', '11:30ᵃ–12:15ᵖ', false],
      ['zhHans', '上午11:30–下午12:15', true]
    ] as const) {
      const plan = planAgendaCards(makePair(locale), {
        width: PANEL_NARROW_WIDTH_UNITS,
        height: PANEL_HEIGHT,
        sharedTrailingLine: false
      });
      expect(plan.cards).toHaveLength(2);
      expect(plan.cards[0].width).toBeCloseTo(
        PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE - PANEL_SPINE_GUTTER,
        4
      );
      const timeIdx = plan.cards[0].lines.indexOf(expectedPlain);
      expect(timeIdx).toBeGreaterThanOrEqual(0);
      const timeLine = plan.cards[0].styledLines[timeIdx];
      if (expectScaled) {
        expect(timeLine.fontSize).toBeLessThan(PANEL_CARD_FONT_SIZE);
        expect(timeLine.fontSize).toBeGreaterThanOrEqual(PANEL_CARD_FONT_SIZE * 0.85 - 1e-3);
        const prefixRun = timeLine.runs.find((r) => r.text === '上午');
        expect(prefixRun?.fontSize).toBeCloseTo(timeLine.fontSize * 0.65, 3);
      } else {
        expect(timeLine.fontSize).toBe(PANEL_CARD_FONT_SIZE);
      }
    }

    // Wide 252u concurrent cards keep zhHans cross-noon at full 1.0x PANEL_CARD_FONT_SIZE.
    const widePlan = planAgendaCards(makePair('zhHans'), {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      sharedTrailingLine: true
    });
    const wideTimeLine = widePlan.cards[0].styledLines[1];
    expect(wideTimeLine.fontSize).toBe(PANEL_CARD_FONT_SIZE);
    expect(widePlan.cards[0].lines[1]).toContain('上午11:30–下午12:15');
  });
});

describe('agendaEntries', () => {
  it('lists what is running and what is next, earliest first', () => {
    const entries = agendaEntries(
      [
        event('c', 'Later', 120, 180),
        event('a', 'Running now', -30, 30),
        event('b', 'Next', 30, 90)
      ],
      NOW
    );

    expect(entries.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('drops an event that has already ended', () => {
    const entries = agendaEntries([event('done', 'Over', -120, -60), event('live', 'On', 0, 60)], NOW);
    expect(entries.map((entry) => entry.id)).toEqual(['live']);
  });

  /** Exclusive at `now`, matching `filterEventsForPeriod`'s treatment of a window edge. */
  it('drops an event ending exactly now', () => {
    expect(agendaEntries([event('edge', 'Ends now', -60, 0)], NOW)).toEqual([]);
  });

  it('drops all-day events, which have nowhere to go yet', () => {
    const entries = agendaEntries(
      [event('allday', 'Inset Day', 0, 24 * 60, true), event('timed', 'Assembly', 0, 45)],
      NOW
    );
    expect(entries.map((entry) => entry.id)).toEqual(['timed']);
  });

  /** A wall display left up for weeks must not swap two cards that start in the same minute. */
  it('breaks a tie on id so the order is total', () => {
    const forward = agendaEntries([event('b', 'B', 0, 60), event('a', 'A', 0, 60)], NOW);
    const backward = agendaEntries([event('a', 'A', 0, 60), event('b', 'B', 0, 60)], NOW);

    expect(forward.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(backward.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('resolves the colour emoji, inlines the event emoji, and formats 12h time segments + active remaining duration', () => {
    const [entry] = agendaEntries([event('a', '\u{1F7E1} \u{1F37D}️ Lunch', 0, 50)], NOW);

    expect(entry.title).toBe('\u{1F37D}️ Lunch');
    expect(entry.color).not.toBe('#3b82f6');
    expect(entry.timeSegments).toEqual([
      { text: '9:00–9:50' },
      { text: 'A', superscript: true }
    ]);
    expect(entry.isActive).toBe(true);
    expect(entry.isElapsed).toBe(false);
    expect(entry.progressRemaining).toBe(1);
    expect(entry.duration).toBe('50m left');
  });

  it('leaves duration off an upcoming event too short to state one, while active <1m shows <1m left', () => {
    const [upcoming] = agendaEntries([event('u', 'Bell', 10, 10.4)], NOW);
    expect(upcoming.duration).toBeUndefined();
    expect(upcoming.isActive).toBe(false);
    expect(upcoming.timeSegments).toEqual([
      { text: '9:10–9:10' },
      { text: 'A', superscript: true }
    ]);

    const [active] = agendaEntries([event('a', 'Bell', 0, 0.4)], NOW);
    expect(active.isActive).toBe(true);
    expect(active.duration).toBe('<1m left');
  });

  /**
   * #178 × #169: `showDurations=false` omits only the duration — formatted time ranges remain
   * unconditionally on every card (including active cards, which still carry `progressRemaining`).
   */
  it('omits only duration when durations are off, preserving unconditional timeSegments', () => {
    const events = [event('a', 'Yoga', 0, 50), event('b', 'Assembly', 150, 195)];

    const entries = agendaEntries(events, NOW, false, '12h');
    for (const entry of entries) {
      expect(entry.duration).toBeUndefined();
      expect(entry.timeSegments.length).toBeGreaterThan(0);
    }
    expect(entries[0].isActive).toBe(true);
    expect(entries[0].progressRemaining).toBe(1);
    expect(entries[1].timeSegments).toEqual([
      { text: '11:30' },
      { text: 'A', superscript: true },
      { text: '–12:15' },
      { text: 'P', superscript: true }
    ]);
  });

  /**
   * #241: showDigitalTimes = false empties the time range and nothing else. Durations and the
   * remaining-time wording are their own switch, and the playhead bar is not a switch at all.
   */
  it('empties only timeSegments when digital times are off, keeping duration and progress', () => {
    const events = [event('live', 'Yoga', -10, 40), event('next', 'Assembly', 150, 195)];

    const entries = agendaEntries(events, NOW, true, '12h', 'scrolling', false);

    expect(entries.map((entry) => entry.timeSegments)).toEqual([[], []]);
    expect(entries[0].duration).toBe('40m left');
    expect(entries[0].isActive).toBe(true);
    expect(entries[0].progressRemaining).toBeCloseTo(0.8, 6);
    expect(entries[1].duration).toBe('45 min');
  });

  it('leaves a title-only entry when both times and durations are off, still carrying progress', () => {
    const [live, next] = agendaEntries(
      [event('live', 'Yoga', -10, 40), event('next', 'Assembly', 150, 195)],
      NOW,
      false,
      '24h',
      'scrolling',
      false
    );

    expect(live.timeSegments).toEqual([]);
    expect(live.duration).toBeUndefined();
    expect(live.progressRemaining).toBeCloseTo(0.8, 6);
    expect(next.timeSegments).toEqual([]);
    expect(next.duration).toBeUndefined();
  });

  it('prints times by default, as before #241', () => {
    const [implicit] = agendaEntries([event('a', 'Lunch', 150, 195)], NOW);
    const [explicit] = agendaEntries([event('a', 'Lunch', 150, 195)], NOW, true, '12h', 'scrolling', true);

    expect(implicit.timeSegments.length).toBeGreaterThan(0);
    expect(explicit.timeSegments).toEqual(implicit.timeSegments);
  });

  it('formats 24h ranges with zero-padded HH:MM–HH:MM and no superscripts', () => {
    const [entry] = agendaEntries([event('a', 'Lunch', 150, 195)], NOW, true, '24h');
    expect(entry.timeSegments).toEqual([{ text: '11:30–12:15' }]);
    expect(entry.duration).toBe('45 min');
    expect(entry.isActive).toBe(false);
  });

  it('states the remaining duration for active events and total duration for upcoming events', () => {
    const [activeByDefault] = agendaEntries([event('a', 'Yoga', -10, 40)], NOW);
    const [upcomingExplicit] = agendaEntries([event('b', 'Yoga', 10, 60)], NOW, true);

    expect(activeByDefault.duration).toBe('40m left');
    expect(activeByDefault.progressRemaining).toBeCloseTo(0.8, 6);
    expect(upcomingExplicit.duration).toBe('50 min');
    expect(upcomingExplicit.progressRemaining).toBeUndefined();
  });

  it('supports day mode covering the full local calendar day including elapsed events', () => {
    expect(AGENDA_MODES).toEqual(['scrolling', 'day']);

    const entries = agendaEntries(
      [
        event('yesterday', 'Yesterday', -12 * 60, -10 * 60),
        event('early', 'Breakfast', -120, -60),
        event('active', 'Assembly', -15, 45),
        event('later', 'Aftercare', 120, 180),
        event('tomorrow', 'Tomorrow', 24 * 60, 25 * 60),
        event('allday', 'Spirit Day', 0, 24 * 60, true)
      ],
      NOW,
      true,
      '12h',
      'day'
    );

    expect(entries.map((e) => e.id)).toEqual(['early', 'active', 'later']);
    expect(entries[0]).toMatchObject({ isElapsed: true, isActive: false, duration: '1 hr' });
    expect(entries[1]).toMatchObject({ isElapsed: false, isActive: true, duration: '45m left' });
    expect(entries[1].progressRemaining).toBeCloseTo(0.75, 6);
    expect(entries[2]).toMatchObject({ isElapsed: false, isActive: false, duration: '1 hr' });
  });

  it('includes late-evening events across a local DST fall-back day in day mode', () => {
    const dstNow = new Date(2026, 10, 1, 9, 0, 0); // US DST fall-back Sunday (local calendar day)
    const lateEveningStart = new Date(2026, 10, 1, 23, 15, 0);
    const lateEveningEnd = new Date(2026, 10, 1, 23, 45, 0);
    const nextDayStart = new Date(2026, 10, 2, 0, 0, 0);
    const nextDayEnd = new Date(2026, 10, 2, 0, 30, 0);

    const entries = agendaEntries(
      [
        {
          id: 'late',
          title: 'Late Check',
          startDate: lateEveningStart.toISOString(),
          endDate: lateEveningEnd.toISOString(),
          isAllDay: false,
          fallbackColor: '#3b82f6'
        },
        {
          id: 'next-day',
          title: 'Midnight',
          startDate: nextDayStart.toISOString(),
          endDate: nextDayEnd.toISOString(),
          isAllDay: false,
          fallbackColor: '#3b82f6'
        }
      ],
      dstNow,
      true,
      '12h',
      'day'
    );

    expect(entries.map((e) => e.id)).toEqual(['late']);
  });
});

describe('eventGapEntry', () => {
  it('returns null when an active timed event exists or no future timed event exists', () => {
    expect(eventGapEntry([event('active', 'Yoga', -10, 20), event('next', 'Lunch', 30, 60)], NOW)).toBeNull();
    expect(eventGapEntry([event('done', 'Past', -60, -10)], NOW)).toBeNull();
  });

  it('builds a calm Now · Free gap card entry between ended and upcoming timed events', () => {
    const gap = eventGapEntry([event('prev', 'Morning', -60, -15), event('next', 'Lunch', 15, 60)], NOW);
    expect(gap).not.toBeNull();
    expect(gap).toMatchObject({
      id: EVENT_GAP_CARD_ID,
      title: 'Now \u00b7 Free',
      subtitle: '15 min until next',
      isGap: true,
      isActive: false,
      isElapsed: false
    });
    expect(gap?.progressRemaining).toBeCloseTo(0.5, 6);
  });
});

describe('planAgendaCards', () => {
  const sampleTime = formatClockTimeRangeSegments(
    new Date(2026, 7, 22, 9, 0, 0),
    new Date(2026, 7, 22, 9, 30, 0),
    '12h'
  );
  const crossingNoonTime = formatClockTimeRangeSegments(
    new Date(2026, 7, 22, 11, 30, 0),
    new Date(2026, 7, 22, 12, 15, 0),
    '12h'
  );

  function makeEntry(overrides: Partial<AgendaEntry> & Pick<AgendaEntry, 'id' | 'title'>): AgendaEntry {
    return {
      color: '#3b82f6',
      timeSegments: sampleTime,
      startMs: 0,
      endMs: 1,
      isActive: false,
      isElapsed: false,
      ...overrides
    };
  }

  const entries = (count: number): AgendaEntry[] =>
    Array.from({ length: count }, (_unused, index) =>
      makeEntry({
        id: `e${index}`,
        title: `Event number ${index} with a title long enough to wrap onto two lines`,
        duration: '30 min',
        startMs: index * 60_000,
        endMs: index * 60_000 + 30_000
      })
    );

  it('stacks cards down the column with the gap between them', () => {
    const { cards } = planAgendaCards(entries(3), {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: PANEL_HEIGHT
    });

    expect(cards).toHaveLength(3);
    for (let index = 1; index < cards.length; index += 1) {
      const previous = cards[index - 1];
      expect(cards[index].y).toBeCloseTo(previous.y + previous.height + PANEL_CARD_GAP, 6);
    }
    expect(cards[0].y).toBe(PANEL_CARD_STROKE / 2);
  });

  it('fits six tall 3-line cards in wide 252u mode with a shared times+duration line', () => {
    const plan = planAgendaCards(entries(8), {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      sharedTrailingLine: true
    });

    expect(plan.cards).toHaveLength(6);
    expect(plan.dropped).toBe(2);
    expect(plan.cards[0].lines).toHaveLength(3);
    expect(plan.cards[0].lines[2]).toBe('9:00–9:30ᴬ 30 min');
    expect(plan.cards[0].styledLines[2].runs).toEqual([
      { text: '9:00–9:30' },
      { text: 'A', fontSize: 11.6917, fontWeight: 600, superscript: true },
      { text: ' 30 min', fontSize: DURATION_MIN_FONT_SIZE }
    ]);
  });

  it('fits worst-case crossing-noon 11:30ᴬ–12:15ᴾ + duration on one shared line in wide 252u mode', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({
          id: 'noon',
          title: 'Lunch Break',
          timeSegments: crossingNoonTime,
          duration: '45 min'
        })
      ],
      { width: PANEL_WIDE_WIDTH_UNITS, height: PANEL_HEIGHT, sharedTrailingLine: true }
    );

    expect(cards[0].lines).toEqual(['Lunch Break', '11:30ᴬ–12:15ᴾ 45 min']);
    expect(cards[0].styledLines[1].runs).toHaveLength(5);
    expect(cards[0].styledLines[1].runs[4]).toEqual({
      text: ' 45 min',
      fontSize: DURATION_MIN_FONT_SIZE
    });
  });

  it('falls back to a separate duration line instead of dropping times when a rare long duration overflows the shared wide line', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({
          id: 'marathon',
          title: 'All Day Workshop',
          timeSegments: crossingNoonTime,
          duration: '12 hr 45'
        })
      ],
      { width: 195, height: PANEL_HEIGHT, sharedTrailingLine: true }
    );

    expect(cards[0].lines).toEqual(['All Day Workshop', '11:30ᴬ–12:15ᴾ', '12 hr 45']);
    expect(cards[0].styledLines[2].fontSize).toBe(DURATION_MIN_FONT_SIZE);
  });

  it('keeps Tidy Up and Line Up and Reading and Snacks on single title lines in wide 252u mode (#230)', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({ id: 'n', title: 'Tidy Up and Line Up', startMs: 0, endMs: 100 }),
        makeEntry({ id: 'g', title: '🎂 Reading and Snacks', startMs: 200, endMs: 300 })
      ],
      { width: PANEL_WIDE_WIDTH_UNITS, height: PANEL_HEIGHT, sharedTrailingLine: true }
    );

    expect(cards[0].lines[0]).toBe('Tidy Up and Line Up');
    expect(cards[0].lines).toHaveLength(2);
    expect(cards[1].lines[0]).toBe('🎂 Reading and Snacks');
    expect(cards[1].lines).toHaveLength(2);
  });

  it('wraps unspaced Mandarin titles across two lines on agenda cards without spurious spaces (#281)', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({ id: 'zh', title: '语文阅读与写作课外实践活动', startMs: 0, endMs: 100 }),
        makeEntry({ id: 'es', title: 'EDUCACIÓN FÍSICA ÁGORA', startMs: 200, endMs: 300 })
      ],
      { width: PANEL_NARROW_WIDTH_UNITS, height: PANEL_HEIGHT, sharedTrailingLine: false }
    );

    expect(cards[0].lines[0].length).toBeGreaterThan(0);
    expect(cards[0].lines[1].length).toBeGreaterThan(0);
    expect(cards[0].lines[0]).not.toContain(' ');
    expect(cards[0].didOverflow).toBe(false);
    expect(cards[1].lines.slice(0, 2).join(' ')).toContain('EDUCACIÓN');
  });

  it('uses separate lines in narrow 183u mode with 14.8803u duration height, and frees line 4 when durations are off', () => {
    const withDur = planAgendaCards(
      [
        makeEntry({
          id: 'noon',
          title: 'Parent Teacher Conference',
          timeSegments: crossingNoonTime,
          duration: '45 min'
        })
      ],
      { width: PANEL_NARROW_WIDTH_UNITS, height: PANEL_HEIGHT, sharedTrailingLine: false }
    );

    expect(withDur.cards[0].lines).toHaveLength(4);
    expect(withDur.cards[0].lines[2]).toBe('11:30ᴬ–12:15ᴾ');
    expect(withDur.cards[0].lines[3]).toBe('45 min');
    expect(withDur.cards[0].styledLines[3].fontSize).toBe(DURATION_MIN_FONT_SIZE);
    expect(withDur.cards[0].height).toBeCloseTo(
      (3 * PANEL_CARD_FONT_SIZE + DURATION_MIN_FONT_SIZE) * LINE_HEIGHT_RATIO +
        PANEL_CARD_PADDING.y * 2,
      6
    );

    const withoutDur = planAgendaCards(
      entries(8).map((entry) => ({ ...entry, duration: undefined })),
      { width: PANEL_NARROW_WIDTH_UNITS, height: PANEL_HEIGHT, sharedTrailingLine: false }
    );
    expect(withoutDur.cards).toHaveLength(6);
    expect(withoutDur.cards[0].lines).toHaveLength(3);
  });

  it('keeps every card’s whole border inside the column in both narrow and wide modes', () => {
    const half = PANEL_CARD_STROKE / 2;

    for (const width of [PANEL_NARROW_WIDTH_UNITS, PANEL_WIDE_WIDTH_UNITS]) {
      const { cards } = planAgendaCards(entries(8), { width, height: PANEL_HEIGHT });
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        expect(card.x - half).toBeGreaterThanOrEqual(0);
        expect(card.x + card.width + half).toBeLessThanOrEqual(width);
        expect(card.y - half).toBeGreaterThanOrEqual(0);
        expect(card.y + card.height + half).toBeLessThanOrEqual(PANEL_HEIGHT);
      }
    }
  });

  it('gives every card the column’s full width, not its own text width', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({ id: 'short', title: 'Yoga', color: '#fff', duration: '22 min', startMs: 0, endMs: 10 }),
        makeEntry({
          id: 'long',
          title: 'Swimming Group B Kit Check',
          color: '#fff',
          duration: '1 hr',
          startMs: 10,
          endMs: 20
        })
      ],
      { width: PANEL_NARROW_WIDTH_UNITS, height: PANEL_HEIGHT }
    );

    const cardWidth = PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE;
    expect(cards.map((card) => card.width)).toEqual([cardWidth, cardWidth]);
    expect(cards.map((card) => card.x)).toEqual([PANEL_CARD_STROKE / 2, PANEL_CARD_STROKE / 2]);
  });

  it('lets one-line titles pack tighter than the tall-card count', () => {
    const short = Array.from({ length: 9 }, (_unused, index) =>
      makeEntry({
        id: `s${index}`,
        title: 'Yoga',
        color: '#fff',
        startMs: index * 10,
        endMs: index * 10 + 5
      })
    );

    expect(
      planAgendaCards(short, { width: PANEL_WIDE_WIDTH_UNITS, height: PANEL_HEIGHT }).cards.length
    ).toBeGreaterThan(6);
  });

  it('stops at the first card that does not fit rather than reordering', () => {
    const tall = entries(cardCount(3));
    const plan = planAgendaCards(
      [...tall, makeEntry({ id: 'tiny', title: 'X', color: '#fff', startMs: 999_000, endMs: 1_000_000 })],
      { width: PANEL_WIDE_WIDTH_UNITS, height: PANEL_HEIGHT }
    );

    expect(plan.cards.map((card) => card.id)).toEqual(tall.map((entry) => entry.id));
    expect(plan.dropped).toBe(1);
  });

  it('ellipsizes a title too long for its two lines and says so', () => {
    const { cards } = planAgendaCards(
      [
        makeEntry({
          id: 'long',
          title: 'Parent Teacher Conference Planning Committee Notes and Actions and More',
          color: '#fff',
          duration: '1 hr'
        })
      ],
      { width: PANEL_WIDE_WIDTH_UNITS, height: PANEL_HEIGHT }
    );

    expect(cards[0].didOverflow).toBe(true);
    expect(cards[0].lines).toHaveLength(3);
    expect(cards[0].lines[1]).toMatch(/\.\.\.$/);
  });

  it('adds PANEL_PROGRESS_BAR_HEIGHT (5u) to cards with progressRemaining and formats gap subtitles', () => {
    const base = makeEntry({ id: 'base', title: 'Yoga', duration: '22 min' });
    const active = makeEntry({
      id: 'active',
      title: 'Yoga',
      duration: '10m left',
      isActive: true,
      progressRemaining: 0.45
    });
    const gap = makeEntry({
      id: EVENT_GAP_CARD_ID,
      title: 'Now \u00b7 Free',
      subtitle: '55 min until next',
      timeSegments: [],
      progressRemaining: 0.5,
      isGap: true
    });

    const { cards: wideCards } = planAgendaCards([base, active, gap], {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      sharedTrailingLine: true
    });

    expect(wideCards[1].height - wideCards[0].height).toBeCloseTo(PANEL_PROGRESS_BAR_HEIGHT, 4);
    expect(wideCards[2].lines).toEqual(['Now \u00b7 Free', '55 min until next']);
    expect(wideCards[2].styledLines[1].fontSize).toBe(DURATION_MIN_FONT_SIZE);
    expect(wideCards[2].height).toBeCloseTo(
      (PANEL_CARD_FONT_SIZE + DURATION_MIN_FONT_SIZE) * LINE_HEIGHT_RATIO +
        PANEL_CARD_PADDING.y * 2 +
        PANEL_PROGRESS_BAR_HEIGHT,
      4
    );

    const { cards: narrowCards } = planAgendaCards([gap], {
      width: PANEL_NARROW_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      sharedTrailingLine: false
    });
    expect(narrowCards[0].lines).toEqual(['Now \u00b7 Free', '55 min until next']);
  });

  it('reserves PANEL_SPINE_GUTTER on the clock-facing side of concurrent cards only', () => {
    const inputs = [
      makeEntry({ id: 'solo', title: 'Breakfast', startMs: 0, endMs: 100 }),
      makeEntry({ id: 'c1', title: 'Cluster A', startMs: 100, endMs: 300 }),
      makeEntry({ id: 'c2', title: 'Cluster B', startMs: 150, endMs: 250 })
    ];
    const fullWidth = PANEL_NARROW_WIDTH_UNITS - PANEL_CARD_STROKE;
    const inset = PANEL_CARD_STROKE / 2;

    const rightPlan = planAgendaCards(inputs, {
      width: PANEL_NARROW_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      agendaSide: 'right'
    });
    expect(rightPlan.cards[0].x).toBe(inset);
    expect(rightPlan.cards[0].width).toBeCloseTo(fullWidth, 4);
    expect(rightPlan.cards[1].x).toBeCloseTo(inset + PANEL_SPINE_GUTTER, 4);
    expect(rightPlan.cards[1].width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
    expect(rightPlan.cards[2].x).toBeCloseTo(inset + PANEL_SPINE_GUTTER, 4);
    expect(rightPlan.cards[2].width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);

    const leftPlan = planAgendaCards(inputs, {
      width: PANEL_NARROW_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      agendaSide: 'left'
    });
    expect(leftPlan.cards[0].x).toBe(inset);
    expect(leftPlan.cards[0].width).toBeCloseTo(fullWidth, 4);
    expect(leftPlan.cards[1].x).toBe(inset);
    expect(leftPlan.cards[1].width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
    expect(leftPlan.cards[2].x).toBe(inset);
    expect(leftPlan.cards[2].width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
  });

  it('keeps concurrent gutter monotonic without oscillating on wide-mode wrapping boundaries', () => {
    // Reproduces the LOGIC-1 2-cycle case: 6 one-line solo cards followed by an overlapping pair
    // whose two-word title sits right in the 224.3u..232.3u proportional gutter boundary and wraps
    // from 1 line to 2 lines once guttered.
    const inputs: AgendaEntry[] = [
      ...Array.from({ length: 6 }, (_unused, idx) =>
        makeEntry({
          id: `solo-${idx}`,
          title: `Solo ${idx}`,
          startMs: idx * 60_000,
          endMs: idx * 60_000 + 30_000
        })
      ),
      makeEntry({
        id: 'overlap-a',
        title: 'ABCDEFGHJKLNOi PQ',
        startMs: 400_000,
        endMs: 500_000
      }),
      makeEntry({
        id: 'overlap-b',
        title: 'ABCDEFGHJKLNOi PQ',
        startMs: 420_000,
        endMs: 520_000
      })
    ];

    const plan = planAgendaCards(inputs, {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: PANEL_HEIGHT,
      sharedTrailingLine: true,
      agendaSide: 'right'
    });

    const visibleTimed = plan.cards.filter((c) => !c.isGap);
    const fullWidth = PANEL_WIDE_WIDTH_UNITS - PANEL_CARD_STROKE;
    const inset = PANEL_CARD_STROKE / 2;
    const soloCards = visibleTimed.filter((c) => c.id.startsWith('solo-'));
    for (const card of soloCards) {
      expect(card.x).toBe(inset);
      expect(card.width).toBeCloseTo(fullWidth, 4);
    }
    // Monotonic convergence keeps overlap-a guttered rather than oscillating back to an
    // un-guttered concurrent pair where the spine would overlap card borders.
    const overlapA = visibleTimed.find((c) => c.id === 'overlap-a');
    expect(overlapA?.x).toBeCloseTo(inset + PANEL_SPINE_GUTTER, 4);
    expect(overlapA?.width).toBeCloseTo(fullWidth - PANEL_SPINE_GUTTER, 4);
  });

  it('is empty rather than negative on a column with no height or no usable width', () => {
    expect(planAgendaCards(entries(3), { height: 0 })).toEqual({ cards: [], dropped: 3 });
    expect(planAgendaCards(entries(3), { width: PANEL_CARD_STROKE, height: PANEL_HEIGHT })).toEqual({
      cards: [],
      dropped: 3
    });
    expect(planAgendaCards(entries(3), { width: 0, height: PANEL_HEIGHT })).toEqual({
      cards: [],
      dropped: 3
    });
  });

  it('lays out every entry with dropped=0 when height is POSITIVE_INFINITY (#268 E1)', () => {
    const many = entries(12);
    const plan = planAgendaCards(many, {
      width: PANEL_WIDE_WIDTH_UNITS,
      height: Number.POSITIVE_INFINITY
    });

    expect(plan.cards).toHaveLength(12);
    expect(plan.dropped).toBe(0);
    for (let i = 1; i < plan.cards.length; i += 1) {
      expect(plan.cards[i].y).toBeCloseTo(
        plan.cards[i - 1].y + plan.cards[i - 1].height + PANEL_CARD_GAP,
        6
      );
    }
  });
});

describe('planBottomAllDayBand (#171)', () => {
  const pill = (id: string, title: string): AllDayEntry => ({ id, title, color: '#a855f7' });

  it('returns an empty band when no all-day events are active', () => {
    expect(planBottomAllDayBand([])).toEqual({
      pills: [],
      overflowCount: 0,
      overflowBadge: null,
      bandHeight: 0
    });
  });

  it('vertically centers a single compact pill inside the 152x124 prefix slot', () => {
    const band = planBottomAllDayBand([pill('a1', '🏫 Spirit Day')]);
    expect(band.pills).toHaveLength(1);
    expect(band.overflowBadge).toBeNull();
    expect(band.overflowCount).toBe(0);
    expect(band.pills[0].text).toBe('🏫 Spirit Day');
    expect(band.pills[0].width).toBeCloseTo(PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS - ALL_DAY_PILL_STROKE, 4);
    expect(band.pills[0].height).toBe(ALL_DAY_PILL_HEIGHT);
    expect(band.pills[0].y).toBeCloseTo((PANEL_BOTTOM_HEIGHT_UNITS - ALL_DAY_PILL_HEIGHT) / 2, 2);
  });

  it('stacks two pills cleanly without overlapping', () => {
    const band = planBottomAllDayBand([pill('a1', '🏫 Spirit Day'), pill('a2', '📚 Book Fair')]);
    expect(band.pills).toHaveLength(2);
    expect(band.overflowBadge).toBeNull();
    expect(band.pills[1].y).toBeCloseTo(band.pills[0].y + ALL_DAY_PILL_HEIGHT + ALL_DAY_PILL_GAP, 4);
  });

  it('collapses 3+ all-day events into 1 pill + +N more overflow badge stacked cleanly', () => {
    const band = planBottomAllDayBand([
      pill('a1', '🏫 Spirit Day'),
      pill('a2', '📚 Book Fair'),
      pill('a3', '🧪 Science Fair')
    ]);
    expect(band.pills).toHaveLength(1);
    expect(band.overflowCount).toBe(2);
    expect(band.overflowBadge?.text).toBe('+2 more');
    expect(band.overflowBadge?.y).toBeCloseTo(band.pills[0].y + ALL_DAY_PILL_HEIGHT + ALL_DAY_PILL_GAP, 4);
  });
});

describe('planBottomStripCards (#171)', () => {
  const sampleTime = formatClockTimeRangeSegments(
    new Date(2026, 7, 22, 9, 0, 0),
    new Date(2026, 7, 22, 9, 30, 0),
    '12h'
  );

  function entry(overrides: Partial<AgendaEntry> & Pick<AgendaEntry, 'id' | 'title'>): AgendaEntry {
    return {
      color: '#3b82f6',
      timeSegments: sampleTime,
      startMs: 0,
      endMs: 100,
      isActive: false,
      isElapsed: false,
      ...overrides
    };
  }

  it('orders cards L->R by nearest end time, breaking ties by startMs then id, with Now · Free first', () => {
    const plan = planBottomStripCards(
      [
        entry({ id: 'late-end', title: 'Debrief', startMs: 100, endMs: 400 }),
        entry({ id: 'tie-b', title: 'Tie B', startMs: 150, endMs: 300 }),
        entry({ id: 'tie-a', title: 'Tie A', startMs: 150, endMs: 300 }),
        entry({ id: 'early-start-later-end', title: 'Earlier Start', startMs: 120, endMs: 300 }),
        entry({
          id: EVENT_GAP_CARD_ID,
          title: 'Now \u00b7 Free',
          subtitle: '15 min until next',
          timeSegments: [],
          startMs: 0,
          endMs: 100,
          progressRemaining: 0.5,
          isGap: true
        })
      ],
      { width: 1015, height: PANEL_BOTTOM_HEIGHT_UNITS }
    );

    expect(plan.cards.map((c) => c.id)).toEqual([
      EVENT_GAP_CARD_ID,
      'early-start-later-end',
      'tie-a',
      'tie-b',
      'late-end'
    ]);
    for (let i = 1; i < plan.cards.length; i += 1) {
      expect(plan.cards[i].x).toBeGreaterThan(plan.cards[i - 1].x + plan.cards[i - 1].width);
    }
  });

  it('keeps every card border inside [startX, width] × [0, height] and accommodates 4-line + progress cards', () => {
    const half = PANEL_CARD_STROKE / 2;
    const startX = PANEL_BOTTOM_ALL_DAY_WIDTH_UNITS + PANEL_CARD_GAP + half;
    const inputs = [
      entry({
        id: 'active',
        title: 'Parent Teacher Conference Planning Committee',
        duration: '14m left',
        isActive: true,
        progressRemaining: 0.35,
        startMs: 0,
        endMs: 60
      }),
      entry({ id: 'next', title: 'Assembly', duration: '45 min', startMs: 60, endMs: 120 }),
      entry({ id: 'third', title: 'Reading and Snacks', duration: '1 hr', startMs: 120, endMs: 180 }),
      entry({ id: 'fourth', title: 'Aftercare', duration: '1 hr', startMs: 180, endMs: 240 })
    ];

    const plan = planBottomStripCards(inputs, {
      width: 1015,
      height: PANEL_BOTTOM_HEIGHT_UNITS,
      startX
    });

    expect(plan.cards).toHaveLength(4);
    expect(plan.dropped).toBe(0);
    for (const card of plan.cards) {
      expect(card.x).toBeGreaterThanOrEqual(startX - 1e-6);
      expect(card.x + card.width + half).toBeLessThanOrEqual(1015 + 1e-6);
      expect(card.y - half).toBeGreaterThanOrEqual(0);
      expect(card.y + card.height + half).toBeLessThanOrEqual(PANEL_BOTTOM_HEIGHT_UNITS + 1e-6);
    }
    // Uniform row height aligns bottom progress bars across cards.
    expect(plan.cards[0].height).toBe(plan.cards[1].height);
    expect(plan.cards[0].lines.length).toBeGreaterThanOrEqual(3);
  });

  it('returns empty on empty entries or strips too narrow for one card', () => {
    expect(planBottomStripCards([], { width: 900 })).toEqual({ cards: [], dropped: 0 });
    expect(planBottomStripCards([entry({ id: 'a', title: 'Yoga' })], { width: 120 })).toEqual({
      cards: [],
      dropped: 1
    });
  });

  it('lays out every entry left-to-right at maxCardWidth when width is POSITIVE_INFINITY (#268 E1)', () => {
    const many = Array.from({ length: 8 }, (_unused, idx) =>
      entry({ id: `b${idx}`, title: `Block ${idx}`, startMs: idx * 60, endMs: idx * 60 + 45 })
    );
    const plan = planBottomStripCards(many, {
      width: Number.POSITIVE_INFINITY,
      height: PANEL_BOTTOM_HEIGHT_UNITS
    });

    expect(plan.cards).toHaveLength(8);
    expect(plan.dropped).toBe(0);
    for (let i = 0; i < plan.cards.length; i += 1) {
      expect(Number.isFinite(plan.cards[i].width)).toBe(true);
      expect(plan.cards[i].width).toBeCloseTo(PANEL_WIDE_WIDTH_UNITS - PANEL_CARD_STROKE, 4);
      if (i > 0) {
        expect(plan.cards[i].x).toBeGreaterThan(plan.cards[i - 1].x + plan.cards[i - 1].width);
      }
    }
  });
});
