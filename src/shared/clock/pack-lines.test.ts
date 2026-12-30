import { describe, expect, it } from 'vitest';
import {
  CHAR_WIDTH_RATIO,
  PROPORTIONAL_WIDTH_EM,
  charBudget,
  normaliseText,
  packLines,
  proportionalTextWidth,
  textWidth
} from './pack-lines';

describe('charBudget', () => {
  it.each([
    ['floors to a whole character', 100, 10, 16],
    ['zero width fits nothing', 0, 10, 0],
    ['negative width fits nothing', -50, 10, 0],
    ['zero font size fits nothing', 100, 0, 0]
  ])('%s', (_label, width, fontSize, expected) => {
    expect(charBudget(width, fontSize)).toBe(expected);
  });

  it('inverts flat CHAR_WIDTH_RATIO sizing', () => {
    expect(charBudget(8 * 12 * CHAR_WIDTH_RATIO, 12)).toBe(8);
  });
});

describe('proportionalTextWidth and width-mode packLines (#230)', () => {
  it('orders the 5 glyph buckets narrow < normal < uppercase < wide < emoji and keeps digit 1 tabular', () => {
    expect(PROPORTIONAL_WIDTH_EM.narrow).toBeLessThan(PROPORTIONAL_WIDTH_EM.normal);
    expect(PROPORTIONAL_WIDTH_EM.normal).toBeLessThan(PROPORTIONAL_WIDTH_EM.uppercase);
    expect(PROPORTIONAL_WIDTH_EM.uppercase).toBeLessThan(PROPORTIONAL_WIDTH_EM.wide);
    expect(PROPORTIONAL_WIDTH_EM.wide).toBeLessThan(PROPORTIONAL_WIDTH_EM.emoji);

    expect(proportionalTextWidth('i', 100)).toBeCloseTo(33, 6);
    expect(proportionalTextWidth('1', 100)).toBeCloseTo(proportionalTextWidth('0', 100), 6);
    expect(proportionalTextWidth('A', 100)).toBeCloseTo(68, 6);
    expect(proportionalTextWidth('W', 100)).toBeCloseTo(90, 6);
    expect(proportionalTextWidth('🎂', 100)).toBeCloseTo(138, 6);
    expect(proportionalTextWidth('A', 100, 600)).toBeGreaterThan(proportionalTextWidth('A', 100));
  });

  it('keeps mixed-case titles on one line in wide cards while wrapping wide uppercase strings', () => {
    const wideTextArea = 232.3;
    const fontSize = 21.2576;

    expect(packLines('Tidy Up and Line Up', wideTextArea, 2, { fontSize })).toEqual({
      lines: ['Tidy Up and Line Up'],
      didOverflow: false
    });
    expect(packLines('🎂 Reading and Snacks', wideTextArea, 2, { fontSize })).toEqual({
      lines: ['🎂 Reading and Snacks'],
      didOverflow: false
    });

    const wideCaps = packLines('WWWWWW MMMMMM', wideTextArea, 2, { fontSize });
    expect(wideCaps).toEqual({
      lines: ['WWWWWW', 'MMMMMM'],
      didOverflow: false
    });
  });

  it('honours an injected custom measureWidth callback', () => {
    const wideMeasurer = (s: string, fs: number) => s.length * fs * 1.0;
    const narrowMeasurer = (s: string, fs: number) => s.length * fs * 0.25;

    expect(textWidth('Lunch', 20, wideMeasurer)).toBe(100);
    expect(packLines('Tidy Up and Line Up', 120, 2, { fontSize: 20, measureWidth: wideMeasurer }).didOverflow).toBe(true);
    expect(packLines('Tidy Up and Line Up', 120, 2, { fontSize: 20, measureWidth: narrowMeasurer })).toEqual({
      lines: ['Tidy Up and Line Up'],
      didOverflow: false
    });
  });

  it('never splits composite emoji during proportional truncation and degrades to single-char ellipsis on tight widths', () => {
    const teacher = '\u{1F469}\u200D\u{1F3EB}';
    for (let width = 40; width <= 160; width += 5) {
      const line = packLines(`Trip ${teacher} Today`, width, 1, { fontSize: 20 }).lines[0] ?? '';
      const hasWhole = line.indexOf(teacher) !== -1;
      expect(hasWhole || (line.indexOf('\u{1F469}') === -1 && line.indexOf('\u{1F3EB}') === -1)).toBe(true);
      expect(textWidth(line, 20)).toBeLessThanOrEqual(width + 1e-6);
    }

    // Ultra-tight width where "..." (0.99em) does not fit, "…" (0.90em) does.
    expect(packLines('Conference', 18.5, 1, { fontSize: 20 })).toEqual({
      lines: ['…'],
      didOverflow: true
    });
    expect(packLines('Conference', 10, 1, { fontSize: 20 })).toEqual({
      lines: [''],
      didOverflow: true
    });
  });

  it('falls back to proportionalTextWidth on non-finite/non-positive custom measureWidth and guards Infinity fontSize', () => {
    const nanMeasurer = () => Number.NaN;
    const negMeasurer = () => -5;
    expect(textWidth('Lunch', 20, nanMeasurer)).toBeCloseTo(proportionalTextWidth('Lunch', 20), 6);
    expect(textWidth('Lunch', 20, negMeasurer)).toBeCloseTo(proportionalTextWidth('Lunch', 20), 6);
    expect(proportionalTextWidth('Lunch', Number.POSITIVE_INFINITY)).toBe(0);
    expect(packLines('Lunch', 100, 1, { fontSize: Number.POSITIVE_INFINITY })).toEqual({
      lines: [],
      didOverflow: true
    });
  });
});

describe('normaliseText', () => {
  it('collapses whitespace so character counts mean something', () => {
    expect(normaliseText('  Parent   Teacher \n Conference ')).toBe('Parent Teacher Conference');
  });
});

/**
 * The 1- and 2-line paths are covered through `fitTitleToArc`; these cover the generalisation to
 * arbitrary line counts, which floating labels needed.
 */
describe('packLines beyond two lines', () => {
  const WORDS = 'alpha beta gamma delta epsilon';

  it('fills as many lines as the text needs and no more', () => {
    expect(packLines(WORDS, 11, 5)).toEqual({
      lines: ['alpha beta', 'gamma delta', 'epsilon'],
      didOverflow: false
    });
  });

  it.each([
    [1, ['alpha beta ...']],
    [2, ['alpha beta', 'gamma delta...']],
    [3, ['alpha beta', 'gamma delta', 'epsilon']]
  ])('caps at %i lines', (maxLines, expected) => {
    expect(packLines(WORDS, 14, maxLines).lines).toEqual(expected);
  });

  it('spends a line on a word longer than the whole budget rather than dropping it', () => {
    // "Conference" cannot be packed at all, so line two is it, ellipsized.
    const result = packLines('Parent Conference Planning', 8, 3);

    expect(result.lines).toEqual(['Parent', 'Confe...']);
    expect(result.didOverflow).toBe(true);
  });

  it('reports no overflow when the last line lands exactly on the budget', () => {
    expect(packLines('abcd efgh', 4, 2)).toEqual({
      lines: ['abcd', 'efgh'],
      didOverflow: false
    });
  });

  it.each([
    ['no lines at all', 0],
    ['a negative cap', -1]
  ])('treats %s as overflow rather than looping', (_label, maxLines) => {
    expect(packLines(WORDS, 10, maxLines)).toEqual({ lines: [], didOverflow: true });
  });
});

/**
 * #23 put the event emoji inline with the title, which makes emoji ordinary content in the packer
 * rather than a separately-drawn glyph. Two rules follow: an emoji costs two width units, and a
 * short run of them is one visual token.
 */
describe('packLines with emoji in the text', () => {
  const BEAR = '\u{1F9F8}';
  const BALL = '\u{1FA80}';
  const BALLOON = '\u{1F388}';
  const CAKE = '\u{1F382}';
  const PLATE = '\u{1F37D}\uFE0F';

  it('charges an emoji two units of the budget, not one', () => {
    // "🍽️ Lunch" is 8 units wide. A 7-unit budget cannot hold it; an 8-unit one can. Counted by
    // raw `.length` the plate reads as 3 UTF-16 units and both budgets would be misjudged.
    expect(packLines(`${PLATE} Lunch`, 8, 1).didOverflow).toBe(false);
    expect(packLines(`${PLATE} Lunch`, 7, 1).didOverflow).toBe(true);
  });

  it('breaks between an emoji and the word after it when one line will not hold both', () => {
    // The narrow case: after an emoji is a natural break, so the glyph takes the first line and
    // the word the second, rather than the title overflowing.
    expect(packLines(`${PLATE} Lunch`, 5, 2)).toEqual({
      lines: [PLATE, 'Lunch'],
      didOverflow: false
    });
  });

  it('keeps a short run of emoji together rather than splitting it across lines', () => {
    expect(packLines(`${BEAR} ${BALL} Free Play`, 9, 2)).toEqual({
      lines: [`${BEAR} ${BALL}`, 'Free Play'],
      didOverflow: false
    });
  });

  it('holds three emoji on one line, the most a run keeps together', () => {
    // Regression: the merge counted its own joining space as text, which capped every run at two
    // and put the third emoji on a line of its own.
    expect(packLines(`${BEAR} ${BALL} ${BALLOON} Party`, 9, 2).lines).toEqual([
      `${BEAR} ${BALL} ${BALLOON}`,
      'Party'
    ]);
  });

  it('lets a run longer than three break wherever the line runs out', () => {
    // Not chunked into fixed groups of three: the run becomes ordinary words, so the packer fills
    // each line. Chunking left five of line one's units unused and overflowed instead.
    const ROCKET = '\u{1F680}';
    const result = packLines(`${BEAR} ${BALL} ${BALLOON} ${CAKE} ${ROCKET} Free Play`, 12, 2);

    // The break falls after the fourth emoji — where the line ran out, not on a group boundary.
    expect(result).toEqual({
      lines: [`${BEAR} ${BALL} ${BALLOON} ${CAKE}`, `${ROCKET} Free Play`],
      didOverflow: false
    });
  });

  it('never cuts through an emoji when it ellipsizes', () => {
    // The whole string measures 12, so budget 11 forces a cut *inside* the emoji run: "Lunch " (6)
    // plus the marker (3) leaves 2 units, enough for the plate but not the bear. A budget that
    // stops before the run reaches the line — as an earlier version of this test used — cannot tell
    // a correct slicer from a naive one, because both emit "Lunch...".
    const result = packLines(`Lunch ${PLATE}${BEAR}${BALL}`, 11, 1);

    expect(result.didOverflow).toBe(true);
    expect(result.lines[0]).toBe(`Lunch ${PLATE}...`);
    // No lone surrogate or orphaned selector left behind by the cut.
    expect(result.lines[0].indexOf(BEAR[0])).toBe(-1);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(result.lines[0])).toBe(false);
  });

  it.each([
    ['a flag into a bare letter', '\u{1F1EC}\u{1F1E7}', ['\u{1F1EC}', '\u{1F1E7}']],
    ['a profession into the wrong person', '\u{1F469}‍\u{1F3EB}', ['\u{1F469}', '\u{1F3EB}']],
    ['a skin tone off its hand', '\u{1F44D}\u{1F3FD}', ['\u{1F44D}', '\u{1F3FD}']],
    [
      'a subdivision flag into a plain black one',
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
      ['\u{1F3F4}', '\u{E0067}']
    ]
  ])('does not break %s', (_label, composite, parts) => {
    // The sweep must start where the composite actually reaches the line. "Trip " costs 5 and the
    // marker 3, so below 9 the cut never touches it and the assertion is vacuous — which is how an
    // earlier version of this test passed while the property was false for every composite.
    let reached = 0;

    for (let budget = 9; budget <= 16; budget += 1) {
      const line = packLines(`Trip ${composite} Today`, budget, 1).lines[0] ?? '';
      const whole = line.indexOf(composite) !== -1;
      if (whole) reached += 1;

      for (const part of parts) {
        expect(whole || line.indexOf(part) === -1).toBe(true);
      }
    }

    // Guards the guard: if the sweep never admits the composite, the loop above proves nothing.
    expect(reached).toBeGreaterThan(0);
  });
});

describe('CJK width estimation, wrapping, punctuation, and accented capitals (#281)', () => {
  it('orders proportional buckets narrow < normal < uppercase < wide < cjk < emoji', () => {
    expect(PROPORTIONAL_WIDTH_EM.wide).toBeLessThan(PROPORTIONAL_WIDTH_EM.cjk);
    expect(PROPORTIONAL_WIDTH_EM.cjk).toBe(1.0);
    expect(PROPORTIONAL_WIDTH_EM.cjk).toBeLessThan(PROPORTIONAL_WIDTH_EM.emoji);

    expect(proportionalTextWidth('语文阅读与写作', 100)).toBeCloseTo(700, 6);
    expect(proportionalTextWidth('（》，。）', 100)).toBeCloseTo(500, 6);
    expect(proportionalTextWidth('Ａ１', 100)).toBeCloseTo(200, 6);
  });

  it('routes Spanish accented capitals to uppercase width without misclassifying CJK', () => {
    for (const ch of ['Á', 'É', 'Í', 'Ó', 'Ú', 'Ü', 'Ñ', 'Ế']) {
      expect(proportionalTextWidth(ch, 100)).toBeCloseTo(PROPORTIONAL_WIDTH_EM.uppercase * 100, 6);
    }
    expect(proportionalTextWidth('语文', 100)).toBeCloseTo(200, 6);
    expect(proportionalTextWidth('ÁÉÍÓÚÜÑ', 20)).toBeCloseTo(7 * 0.68 * 20, 6);
  });

  it('wraps unspaced Mandarin titles cleanly to two lines without spurious ASCII spaces', () => {
    // Width mode: 4 CJK glyphs fit per line (4 × 20 = 80u).
    expect(packLines('语文阅读与写作', 80, 2, { fontSize: 20 })).toEqual({
      lines: ['语文阅读', '与写作'],
      didOverflow: false
    });

    // Overflow past line 2 emits ellipsis.
    const overflow = packLines('语文阅读与写作课外活动', 80, 2, { fontSize: 20 });
    expect(overflow.didOverflow).toBe(true);
    expect(overflow.lines).toHaveLength(2);
    expect(overflow.lines[0]).toBe('语文阅读');
    expect(overflow.lines[1].endsWith('...')).toBe(true);

    // Char mode (curved arcs): budget 7 holds 4 CJK glyphs (4 × 5/3 = 6.6667 <= 7).
    expect(packLines('语文阅读与写作', 7, 2)).toEqual({
      lines: ['语文阅读', '与写作'],
      didOverflow: false
    });
  });

  it('avoids orphan opening punctuation at line end and closing punctuation at line start', () => {
    // Line 1 budget 100u = 5 CJK glyphs; 《 glues to 红 so line 1 stops at 语文阅读 rather than 语文阅读《.
    const opening = packLines('语文阅读《红楼梦》', 100, 2, { fontSize: 20 });
    expect(opening.lines[0]).toBe('语文阅读');
    expect(opening.lines[1]).toBe('《红楼梦》');
    expect(opening.didOverflow).toBe(false);

    // Closing comma clings to preceding ideograph rather than leading line 2.
    const closing = packLines('语文阅读，写作练习', 80, 3, { fontSize: 20 });
    expect(closing.lines[0]).toBe('语文阅');
    expect(closing.lines[1].startsWith('，')).toBe(false);
    expect(closing.lines[1]).toBe('读，写作');
    expect(closing.lines[2]).toBe('练习');

    // Smart quotes and corner brackets obey the same rules: `：` clings to `文`, `“` glues to `阅`.
    const quotes = packLines('语文：“阅读”', 60, 3, { fontSize: 20 });
    expect(quotes.lines[0]).not.toMatch(/“$/);
    expect(quotes.lines[1]).not.toMatch(/^[：”]/);
  });

  it('breaks at CJK/Latin transitions while keeping Latin words intact', () => {
    // 语文 (40u), ABCD (54.4u), 阅读 (40u) -> breaks cleanly at both CJK/Latin transitions.
    expect(packLines('语文ABCD阅读', 60, 3, { fontSize: 20 })).toEqual({
      lines: ['语文', 'ABCD', '阅读'],
      didOverflow: false
    });
    expect(packLines('语文ab阅读', 65, 2, { fontSize: 20 })).toEqual({
      lines: ['语文ab', '阅读'],
      didOverflow: false
    });

    // Pure Latin single word still refuses to split.
    expect(packLines('supercalifragilistic', 80, 2, { fontSize: 20 })).toEqual({
      lines: ['superc...'],
      didOverflow: true
    });
  });

  it('handles mixed Emoji + Mandarin titles with MAX_UNBROKEN_EMOJI preserved', () => {
    const BEAR = '\u{1F9F8}';
    const BALL = '\u{1FA80}';
    const BALLOON = '\u{1F388}';
    const CAKE = '\u{1F382}';
    const PLATE = '\u{1F37D}\uFE0F';

    expect(packLines(`${PLATE} 语文阅读与写作`, 100, 2, { fontSize: 20 })).toEqual({
      lines: [`${PLATE} 语文阅`, '读与写作'],
      didOverflow: false
    });

    // Unspaced run of 2 emoji stays glued before Mandarin; run of 4 breaks freely.
    expect(packLines(`${BEAR}${BALL}语文`, 60, 2, { fontSize: 20 })).toEqual({
      lines: [`${BEAR}${BALL}`, '语文'],
      didOverflow: false
    });
    expect(packLines(`${BEAR}${BALL}${BALLOON}${CAKE}语文`, 90, 2, { fontSize: 20 })).toEqual({
      lines: [`${BEAR}${BALL}${BALLOON}`, `${CAKE}语文`],
      didOverflow: false
    });
  });
});
