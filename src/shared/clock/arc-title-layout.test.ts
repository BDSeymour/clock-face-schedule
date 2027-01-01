import { describe, expect, it } from 'vitest';
import {
  ARC_DURATION_INLINE_SEPARATOR,
  INK_HEIGHT_RATIO,
  TITLE_EDGE_CLEARANCE,
  TITLE_FONT_SIZE_RATIO,
  TITLE_LINE_OFFSET_RATIO,
  TITLE_RADIUS_RATIO,
  TWO_LINE_MIN_SPAN_DEGREES,
  arcDurationFontSize,
  computeArcTitleLayout,
  fitDurationLine,
  fitInlineDuration,
  stackedDurationOffsets
} from './arc-title-layout';
import { arcCharBudget } from './fit-title';

const baseInput = {
  title: 'Family Game Night',
  innerRadius: 244,
  outerRadius: 292
};

describe('computeArcTitleLayout', () => {
  it.each([
    [TWO_LINE_MIN_SPAN_DEGREES - 1, 1],
    [TWO_LINE_MIN_SPAN_DEGREES, 2],
    [TWO_LINE_MIN_SPAN_DEGREES + 15, 2]
  ])('allows %i° a maximum of %i line(s)', (arcSpan, expected) => {
    expect(computeArcTitleLayout({ ...baseInput, arcSpan }).maxLines).toBe(expected);
  });

  describe('titleRadius', () => {
    it('sits TITLE_RADIUS_RATIO across the arc band from the inner radius', () => {
      const arcHeight = baseInput.outerRadius - baseInput.innerRadius;
      expect(computeArcTitleLayout({ ...baseInput, arcSpan: 60 }).titleRadius).toBe(
        baseInput.innerRadius + arcHeight * TITLE_RADIUS_RATIO
      );
    });

    it('scales linearly with the arc band thickness', () => {
      const thin = computeArcTitleLayout({
        title: 'x',
        innerRadius: 200,
        outerRadius: 220,
        arcSpan: 60
      });
      const thick = computeArcTitleLayout({
        title: 'x',
        innerRadius: 200,
        outerRadius: 280,
        arcSpan: 60
      });
      expect(thin.titleRadius).toBe(200 + 20 * TITLE_RADIUS_RATIO);
      expect(thick.titleRadius).toBe(200 + 80 * TITLE_RADIUS_RATIO);
    });
  });

  describe('titleFontSize', () => {
    it('scales with arc height by TITLE_FONT_SIZE_RATIO', () => {
      const arcHeight = baseInput.outerRadius - baseInput.innerRadius;
      const { titleFontSize } = computeArcTitleLayout({ ...baseInput, arcSpan: 60 });
      expect(titleFontSize).toBeCloseTo(arcHeight * TITLE_FONT_SIZE_RATIO, 4);
    });

    it('keeps scaling on a very thick arc rather than hitting a ceiling', () => {
      // There used to be a cap of 18 here. It meant widening the band — the entire response to
      // "it cannot be read from there" — bought a thicker arc carrying the same small text.
      const result = computeArcTitleLayout({
        title: 'x',
        innerRadius: 100,
        outerRadius: 600,
        arcSpan: 60
      });

      expect(result.titleFontSize).toBeCloseTo(500 * TITLE_FONT_SIZE_RATIO, 4);
    });
  });

  describe('didOverflow', () => {
    it('is false for a title that fits the arc budget', () => {
      const result = computeArcTitleLayout({
        title: 'Lunch',
        innerRadius: 244,
        outerRadius: 292,
        arcSpan: 60
      });
      expect(result.fit.didOverflow).toBe(false);
    });

    it('is true for a title that exceeds even the two-line budget', () => {
      const result = computeArcTitleLayout({
        title: 'the quick brown fox jumps over the lazy dog',
        innerRadius: 244,
        outerRadius: 292,
        arcSpan: 30
      });
      expect(result.fit.didOverflow).toBe(true);
    });

    it('is true for a narrow arc where the title cannot fit its single line', () => {
      const result = computeArcTitleLayout({
        title: 'Team Standup',
        innerRadius: 244,
        outerRadius: 292,
        arcSpan: 15
      });
      expect(result.maxLines).toBe(1);
      expect(result.fit.didOverflow).toBe(true);
    });
  });

  /**
   * The clearance nothing used to check (#67). An elapsed arc's outline is sized from the whole
   * band, deliberately (#26), while the text is sized from this arc's own ring — two quantities that
   * move independently, compared against each other nowhere. Uncapped and measured to real ink, a
   * two-line stack at today's 0.07 outline clears the stroke by 0.68 units three deep and −1.32
   * four deep on a 600-unit dial — so the only thing standing between the text and the stroke is
   * the cap below. (The figures this used to quote — 1.93 and 0.55, and 0.03 and −1.35 under #27's
   * retired 0.12 halo — were the em box at the 0.55 line offset that preceded #89 and #90.)
   *
   * These cases assert the property rather than the numbers: whatever the caller strokes on the
   * ring's edges, both lines stay `TITLE_EDGE_CLEARANCE` clear of it.
   */
  describe('clearing what is stroked on the ring edges', () => {
    /** One ring of a `depth`-deep cluster on a dial of `size`, as `analog-clock.ts` derives it. */
    function ring(size: number, depth: number) {
      const outerRadius = size / 2 - 8;
      const band = outerRadius * 0.26;
      const gap = depth > 1 ? Math.max(2, band * 0.06) : 0;
      const thickness = (band - (depth - 1) * gap) / depth;

      return {
        innerRadius: outerRadius - thickness,
        outerRadius,
        // The elapsed outline: `ELAPSED_BORDER_RATIO` of the band, capped by the ring, floored at 1.
        edgeStrokeWidth: Math.max(1, Math.min(band * 0.07, thickness * 0.4))
      };
    }

    /**
     * A title that really wraps onto two lines on this ring, and really fits — two words that each
     * fit a line alone and cannot share one.
     *
     * Derived rather than written out because the budget moves with the ring: a fixed string is a
     * two-line case on a thin ring and a truncated one-line case on a thick one, and a truncated
     * title is a configuration the dial never draws on the arc (it routes to a floating label).
     */
    function wrappingTitle(shape: ReturnType<typeof ring>, arcSpan: number): string {
      const probe = computeArcTitleLayout({ ...shape, title: 'x', arcSpan });
      const budget = arcCharBudget(arcSpan, probe.titleRadius, probe.titleFontSize);
      const word = 'a'.repeat(Math.max(1, Math.floor(budget / 2) + 1));

      return `${word} ${word}`;
    }

    /** How far the outward and inward lines fall short of the stroke's near edge. */
    function clearances(shape: ReturnType<typeof ring>, title: string, arcSpan: number) {
      const { titleRadius, titleFontSize, lineOffset, fit } = computeArcTitleLayout({
        ...shape,
        title,
        arcSpan
      });
      // Keyed on the lines drawn, which is what the cap is keyed on too, and measured to real ink
      // rather than the em box (#90). Modelling `titleFontSize / 2` here is the same wrong assumption
      // the cap itself carried, which is why the binding cases below passed at 0.41 to 0.87 units of
      // a promised 1.00.
      const reach =
        (fit.lines.length >= 2 ? lineOffset : 0) + (titleFontSize * INK_HEIGHT_RATIO) / 2;
      const strokeReach = shape.edgeStrokeWidth / 2;

      return {
        outward: shape.outerRadius - strokeReach - (titleRadius + reach),
        inward: titleRadius - reach - (shape.innerRadius + strokeReach),
        titleFontSize,
        fit
      };
    }

    const depths = [1, 2, 3, 4];
    const sizes = [300, 600, 900];
    const cases = sizes.flatMap((size) => depths.map((depth): [number, number] => [size, depth]));

    it.each(cases)('at size %i, %i deep, a two-line title clears both edges', (size, depth) => {
      const shape = ring(size, depth);
      const { outward, inward, fit } = clearances(shape, wrappingTitle(shape, 60), 60);

      // The premise: two lines that fit, not a truncated one-liner.
      expect(fit.lines).toHaveLength(2);
      expect(fit.didOverflow).toBe(false);

      expect(outward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
      expect(inward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
    });

    it.each(cases)('at size %i, %i deep, a one-line title clears both edges', (size, depth) => {
      const { outward, inward, fit } = clearances(ring(size, depth), 'Lunch', 60);

      expect(fit.lines).toHaveLength(1);
      expect(outward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
      expect(inward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
    });

    it('holds for a stroke wider than the renderer would draw today', () => {
      // The stroke is the caller's to choose and has been half again this wide inside this repo's own
      // history (#26's halo, 0.12 of the band), so the guarantee has to survive a change to it rather
      // than depend on one. 9.11 units on a 22.27 ring is past what `ELAPSED_STROKE_MAX_RATIO` would
      // permit, which makes it a fat-stroke case rather than a replay of that halo.
      const shape = ring(600, 3);
      const fat = { ...shape, edgeStrokeWidth: shape.outerRadius * 0.26 * 0.12 };

      expect(clearances(fat, wrappingTitle(fat, 60), 60).outward).toBeGreaterThanOrEqual(
        TITLE_EDGE_CLEARANCE
      );
    });

    it('holds for a single line on an arc too narrow for two', () => {
      const shape = { ...ring(600, 4), edgeStrokeWidth: 12 };
      const { outward, inward } = clearances(shape, 'Study', TWO_LINE_MIN_SPAN_DEGREES - 1);

      expect(outward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
      expect(inward).toBeGreaterThanOrEqual(TITLE_EDGE_CLEARANCE);
    });

    // Three deep at 600 used to be in this list and is now in the binding list below: measured
    // against ink the stroke does *not* leave room there. The em box read that ring as 0.31 units
    // clear of the floor while its ink was 0.32 over the line. The boundary between "the ring ratio
    // wins" and "the stroke wins" is the thing #90 moved, so both sides of it are pinned, not one.
    it.each([[1], [2]])(
      'leaves a two-line font at the ring ratio where the stroke leaves room (%i deep)',
      (depth) => {
        const shape = ring(600, depth);
        const arcHeight = shape.outerRadius - shape.innerRadius;

        expect(clearances(shape, wrappingTitle(shape, 60), 60).titleFontSize).toBeCloseTo(
          arcHeight * TITLE_FONT_SIZE_RATIO,
          2
        );
      }
    );

    it('takes a two-line font no lower than the stroke demands', () => {
      // Four deep at size 600 is the case that binds: 4.12 units of usable half-height against a
      // stack whose ink wants 5.45. Yielding more than that would cost legibility for nothing.
      const shape = ring(600, 4);
      const arcHeight = shape.outerRadius - shape.innerRadius;
      const usableHalf = arcHeight / 2 - (shape.edgeStrokeWidth / 2 + TITLE_EDGE_CLEARANCE);
      const { titleFontSize } = clearances(shape, wrappingTitle(shape, 60), 60);

      expect(titleFontSize).toBeLessThan(arcHeight * TITLE_FONT_SIZE_RATIO);
      expect(titleFontSize).toBeCloseTo(
        usableHalf / (TITLE_LINE_OFFSET_RATIO + INK_HEIGHT_RATIO / 2),
        1
      );
    });

    /**
     * The shortfall #90 corrects, at the size and depth where it was worst. The em-box cap left the
     * outermost line's ink 0.41 units from the elapsed outline on a 900-unit dial four deep — 41% of
     * the `TITLE_EDGE_CLEARANCE` the cap exists to deliver, and the constant #35 fixed as the
     * smallest separation that still reads as two marks. Asserted as the cap *landing on* the floor
     * rather than merely clearing it, since anything looser is satisfied by the number that was wrong.
     */
    it.each([
      [900, 4],
      [600, 4],
      [600, 3],
      [300, 4],
      [300, 3]
    ])('spends the whole clearance and no more at size %i, %i deep', (size, depth) => {
      const shape = ring(size, depth);
      const { outward, titleFontSize } = clearances(shape, wrappingTitle(shape, 60), 60);
      const arcHeight = shape.outerRadius - shape.innerRadius;

      // The premise: this is a depth where the cap binds, not one where the ring ratio wins.
      expect(titleFontSize).toBeLessThan(arcHeight * TITLE_FONT_SIZE_RATIO);
      expect(outward).toBeCloseTo(TITLE_EDGE_CLEARANCE, 3);

      // What the em-box reach would have left in the same place, for the same drawn font.
      const emBoxFont = Math.min(
        arcHeight * TITLE_FONT_SIZE_RATIO,
        (arcHeight / 2 - (shape.edgeStrokeWidth / 2 + TITLE_EDGE_CLEARANCE)) /
          (TITLE_LINE_OFFSET_RATIO + 0.5)
      );
      const emBoxClearance =
        arcHeight / 2 -
        shape.edgeStrokeWidth / 2 -
        emBoxFont * (TITLE_LINE_OFFSET_RATIO + INK_HEIGHT_RATIO / 2);

      expect(emBoxClearance).toBeLessThan(TITLE_EDGE_CLEARANCE);
    });

    /**
     * The room a line that is not drawn does not get to take. Charging the two-line reach to every
     * arc wider than `TWO_LINE_MIN_SPAN_DEGREES` costs a one-line title 24% of its size four deep at
     * size 600 and 44% at size 300, on the rings that can least afford it (#70). (10% and 33% when
     * #67 chose the rule; the gap widened as #89 and #90 corrected the reach.)
     */
    it.each([
      [600, 4],
      [300, 3],
      [300, 4]
    ])('does not shrink a one-line title at size %i, %i deep', (size, depth) => {
      const shape = ring(size, depth);
      const arcHeight = shape.outerRadius - shape.innerRadius;
      const single = computeArcTitleLayout({ ...shape, title: 'Lunch', arcSpan: 60 });
      const stacked = computeArcTitleLayout({
        ...shape,
        title: wrappingTitle(shape, 60),
        arcSpan: 60
      });

      expect(single.fit.lines).toHaveLength(1);
      expect(single.titleFontSize).toBeCloseTo(arcHeight * TITLE_FONT_SIZE_RATIO, 2);
      // …and the two-line case on the same ring is the one that yields.
      expect(stacked.titleFontSize).toBeLessThan(single.titleFontSize);
    });

    /**
     * Overflow routing is the dial's decision about whether a title goes on the band at 3.30 units or
     * onto a floating card at 17.52, and the cap must not move it: a smaller font is a *larger*
     * character budget, so packing against the capped size would quietly keep borderline titles on
     * the band. Whether cluster titles belong there at all is #70's question, not this one's.
     */
    it('packs against the ring font, so the cap cannot change what overflows', () => {
      const shape = ring(600, 4);
      const title = wrappingTitle(shape, 60);
      const withStroke = computeArcTitleLayout({ ...shape, title, arcSpan: 60 });
      const withNone = computeArcTitleLayout({ ...shape, edgeStrokeWidth: 0, title, arcSpan: 60 });

      // Same lines, same didOverflow — the stroke moves how large the text is drawn, never what fits.
      expect(withStroke.fit).toEqual(withNone.fit);
      expect(withStroke.titleFontSize).toBeLessThan(withNone.titleFontSize);
    });

    it('keeps lineOffset at TITLE_LINE_OFFSET_RATIO of whatever font it resolved', () => {
      const shape = ring(600, 4);
      const layout = computeArcTitleLayout({
        ...shape,
        title: wrappingTitle(shape, 60),
        arcSpan: 60
      });

      expect(layout.lineOffset).toBeCloseTo(layout.titleFontSize * TITLE_LINE_OFFSET_RATIO, 6);
    });

    it('is a no-op when nothing is stroked on the edges', () => {
      const shape = ring(600, 4);
      const arcHeight = shape.outerRadius - shape.innerRadius;
      const bare = { ...shape, edgeStrokeWidth: 0 };
      const layout = computeArcTitleLayout({
        ...bare,
        title: wrappingTitle(bare, 60),
        arcSpan: 60
      });

      expect(layout.titleFontSize).toBeCloseTo(arcHeight * TITLE_FONT_SIZE_RATIO, 2);
    });
  });

  // The dial computes this once and shares it with both the arc and the floating
  // label. Were the two to compute independently and disagree, an event would render
  // its title twice or not at all — so determinism is the contract, not an incidental.
  it('is deterministic for identical inputs', () => {
    const a = computeArcTitleLayout({ ...baseInput, arcSpan: 45 });
    const b = computeArcTitleLayout({ ...baseInput, arcSpan: 45 });
    expect(a).toEqual(b);
  });
});

/**
 * #78. Every radial clearance on the band used to be measured to the em box — `±fontSize / 2`,
 * which is what `dominant-baseline: central` centres, and not what the text covers. Ink measured in
 * the preview's Chromium reaches 0.596 em either side of the anchor, so a stack whose baselines sat
 * 1.10 em apart overlapped itself by 0.09 em: 1.96 units on the fixture's lone arcs, on every
 * two-line title the dial has ever drawn. A full green suite never saw it, because nothing asserted
 * the separation the comment claimed.
 */
describe('stacked line separation', () => {
  it('leaves the two lines of a stack clear of each other at real ink heights', () => {
    const baselineGap = 2 * TITLE_LINE_OFFSET_RATIO;

    expect(baselineGap).toBeGreaterThan(INK_HEIGHT_RATIO);
  });

  it('is derived from ink rather than from the em box', () => {
    // 0.55 is what the em box gives: half of 1 em, plus half the same 0.1 em of intended slack.
    // Naming it here means a drift back to that value fails, which asserting `2 × 0.55 < 1.2`
    // would not — that compares two literals and holds whatever the ratio is.
    const emBoxDerived = (1 + 0.1) / 2;

    expect(TITLE_LINE_OFFSET_RATIO).toBeGreaterThan(emBoxDerived);
  });
});

describe('fitDurationLine', () => {
  const OUTER = 292;
  const BAND = OUTER * 0.26;
  const RING_GAP = Math.max(2, BAND * 0.06);
  /** The elapsed outline, the widest stroke the renderer draws on an arc's own outline. */
  const OUTLINE = BAND * 0.07;

  /** One ring of a `depth`-deep cluster on the 600-unit dial, outermost first. */
  function ring(depth: number) {
    const gap = depth > 1 ? RING_GAP : 0;
    const thickness = (BAND - (depth - 1) * gap) / depth;
    const innerRadius = OUTER - thickness;

    return {
      innerRadius,
      outerRadius: OUTER,
      bandThickness: BAND,
      titleRadius: innerRadius + thickness * TITLE_RADIUS_RATIO,
      fontSize: thickness * TITLE_FONT_SIZE_RATIO,
      edgeStrokeWidth: OUTLINE,
      titleLine: 'Lunch'
    };
  }

  /** The same ring, with the band pretended down to it, so only the radial gate is in play. */
  function ringAlone(depth: number) {
    const shape = ring(depth);
    return { ...shape, bandThickness: shape.outerRadius - shape.innerRadius };
  }

  const loneArc = ring(1);

  it('returns the formatted duration when the arc can carry it', () => {
    expect(fitDurationLine({ ...loneArc, durationMinutes: 120, arcSpan: 60 })).toBe('2 hr');
    expect(fitDurationLine({ ...loneArc, durationMinutes: 145, arcSpan: 60 })).toBe('2 hr 25');
  });

  it('returns nothing when the string exceeds the 0.7x budget at its own radius', () => {
    const durFontSize = arcDurationFontSize(loneArc.fontSize);
    const { durationOffset } = stackedDurationOffsets(loneArc.fontSize, durFontSize);
    const lineRadius = loneArc.titleRadius - durationOffset;
    // 7 units of "2 hr 25" against a 10° arc, whose 0.7x budget at the duration radius is 4.
    expect(arcCharBudget(10, lineRadius, durFontSize)).toBeLessThan(7);
    expect(fitDurationLine({ ...loneArc, durationMinutes: 145, arcSpan: 10 })).toBeUndefined();
  });

  // The two lines straddle the band's centre, so the *same* string on the same arc can fit the
  // centre radius and not the tighter displaced radius. Budgeting at titleRadius would overrun.
  it("budgets against the displaced inner radius, not the title's own", () => {
    const durFontSize = arcDurationFontSize(loneArc.fontSize);
    const { durationOffset } = stackedDurationOffsets(loneArc.fontSize, durFontSize);
    // 7 chars at 14.8803u needs 14.10° at titleRadius (254.04u) and 14.91° at durationInner (240.22u).
    const wide = { ...loneArc, durationMinutes: 145, arcSpan: 14.5 };

    expect(arcCharBudget(14.5, wide.titleRadius, durFontSize)).toBeGreaterThanOrEqual(7);
    expect(arcCharBudget(14.5, wide.titleRadius - durationOffset, durFontSize)).toBeLessThan(7);
    expect(fitDurationLine(wide)).toBeUndefined();
  });

  // Adding this line displaces the title onto the opposite radius, and which one that is flips with
  // the half of the dial — so on the lower half a title fitted at the centre is moved *inward* onto
  // a tighter budget. Measuring only the duration would let the title overrun its displaced arc.
  it('refuses when the title itself would not fit the radius it is displaced onto', () => {
    const arcSpan = 33;
    const durFontSize = arcDurationFontSize(loneArc.fontSize);
    const { titleOffset } = stackedDurationOffsets(loneArc.fontSize, durFontSize);
    const innerBudget = arcCharBudget(arcSpan, loneArc.titleRadius - titleOffset, loneArc.fontSize);
    const titleLine = 'x'.repeat(innerBudget + 1);

    expect(fitDurationLine({ ...loneArc, titleLine, durationMinutes: 120, arcSpan })).toBeUndefined();
    expect(
      fitDurationLine({ ...loneArc, titleLine: titleLine.slice(1), durationMinutes: 120, arcSpan })
    ).toBe('2 hr');
  });

  it.each([[0], [0.2], [-30]])('returns nothing for a %s-minute event', (durationMinutes) => {
    expect(fitDurationLine({ ...loneArc, durationMinutes, arcSpan: 60 })).toBeUndefined();
  });

  // No compact fallback by design: one format across the whole dial, or nothing on this arc.
  it('never abbreviates to fit', () => {
    expect(fitDurationLine({ ...loneArc, durationMinutes: 145, arcSpan: 12 })).toBeUndefined();
  });

  /**
   * The legibility gate. Title text is `TITLE_FONT_SIZE_RATIO` of the *ring*, so dividing the band
   * by overlap depth takes it below the size the dial deliberately chooses for text a room has to
   * read (a floating label's 17.52 units): 21.26 on a lone arc, 9.99 two deep, 6.24 three deep. The
   * title is drawn small anyway because a name is worth having; a redundant channel is not, and
   * rendering the fixture's three-deep cluster showed 6.24-unit text to be a smear rather than words.
   */
  describe('needing the band to itself', () => {
    it.each([
      [1, '2 hr'],
      [2, undefined],
      [3, undefined],
      [4, undefined]
    ])('at %i deep → %s', (depth, expected) => {
      expect(fitDurationLine({ ...ring(depth), durationMinutes: 120, arcSpan: 60 })).toBe(expected);
    });

    it.each([[2], [3]])('at %i deep the title itself is still well under the label font', (depth) => {
      // The measurement the gate rests on, pinned so a change to either ratio has to face it.
      expect(ring(depth).fontSize).toBeLessThan(292 * 0.06);
      expect(ring(1).fontSize).toBeGreaterThan(292 * 0.06);
    });
  });

  /**
   * The radial gate, which is about not drawing text on a stroke and moves independently of the
   * legibility one. An elapsed arc's outline is sized from the whole *band* so its weight does not
   * thin with overlap depth (#26); the text is sized from this arc's own *ring*. Pushing a one-line
   * title onto the two-line radii closes the gap between them — measured against real ink rather
   * than the em box (#78), to 0.68 units three deep and −0.32 four deep at today's 0.07 outline.
   * Rendering the fixture at 04:15 with the neutral halo #27 later retired is what found it:
   * "🎮 Game Time / 1 hr 30" sat on the elapsed outline of its own arc.
   */
  describe('clearing what is stroked on the ring edges', () => {
    // At 0.7x tight-centred stacking (#269), radial stack half-height shrinks from 1.25x to 1.07x
    // titleFontSize: depths 1–3 clear today's 0.07 outline when band-aside, while depth 4 (-0.54u)
    // still fails. Real dials still gate depths >= 2 via the lone-arc bandThickness check above.
    it.each([
      [1, '2 hr'],
      [2, '2 hr'],
      [3, '2 hr'],
      [4, undefined]
    ])('at %i deep, band aside → %s', (depth, expected) => {
      expect(fitDurationLine({ ...ringAlone(depth), durationMinutes: 120, arcSpan: 60 })).toBe(
        expected
      );
    });

    it('refuses a four-deep ring whose real ink overruns the outline while em-box would pass', () => {
      const shape = { ...ringAlone(4), durationMinutes: 120, arcSpan: 60 };
      const reach = shape.edgeStrokeWidth / 2 + TITLE_EDGE_CLEARANCE;
      const room = (shape.outerRadius - shape.innerRadius) / 2 - reach;
      const durFontSize = arcDurationFontSize(shape.fontSize);
      const { stackHalfHeight } = stackedDurationOffsets(shape.fontSize, durFontSize);
      const emHalfHeight = ((shape.fontSize + durFontSize) * 1.0 + shape.fontSize * 0.1) / 2;

      expect(emHalfHeight).toBeLessThan(room);
      expect(stackHalfHeight).toBeGreaterThan(room);
      expect(fitDurationLine(shape)).toBeUndefined();
    });

    it('answers to the stroke the caller passes, not to a fixed one', () => {
      expect(fitDurationLine({ ...ringAlone(2), durationMinutes: 120, arcSpan: 60 })).toBe('2 hr');
      expect(
        fitDurationLine({
          ...ringAlone(2),
          edgeStrokeWidth: BAND * 0.18,
          durationMinutes: 120,
          arcSpan: 60
        })
      ).toBeUndefined();
    });

    it('is about the stroke, not about the ring being thin', () => {
      expect(fitDurationLine({ ...ringAlone(4), durationMinutes: 120, arcSpan: 60 })).toBeUndefined();
      expect(
        fitDurationLine({ ...ringAlone(4), edgeStrokeWidth: 0, durationMinutes: 120, arcSpan: 60 })
      ).toBe('2 hr');
    });

    it('checks both edges, not just the outward one', () => {
      const centred = ring(1);
      const shiftedIn = { ...centred, titleRadius: centred.innerRadius + centred.fontSize * 0.4 };
      const shiftedOut = { ...centred, titleRadius: centred.outerRadius - centred.fontSize * 0.4 };

      expect(fitDurationLine({ ...shiftedIn, durationMinutes: 120, arcSpan: 60 })).toBeUndefined();
      expect(fitDurationLine({ ...shiftedOut, durationMinutes: 120, arcSpan: 60 })).toBeUndefined();
    });
  });

  describe('stackedDurationOffsets & fitInlineDuration (#269)', () => {
    it('sizes duration at 0.7x and centres the asymmetric stack with balanced +11.56u clearance', () => {
      const durFs = arcDurationFontSize(loneArc.fontSize);
      expect(durFs).toBe(14.8803);

      const { titleOffset, durationOffset, stackHalfHeight } = stackedDurationOffsets(
        loneArc.fontSize,
        durFs
      );
      const inkGap =
        titleOffset + durationOffset - ((loneArc.fontSize + durFs) * INK_HEIGHT_RATIO) / 2;
      const reach = loneArc.edgeStrokeWidth / 2 + TITLE_EDGE_CLEARANCE;
      const clearance = (loneArc.outerRadius - loneArc.innerRadius) / 2 - reach - stackHalfHeight;

      expect(inkGap).toBeCloseTo(loneArc.fontSize * 0.1, 4);
      expect(clearance).toBeCloseTo(11.5572, 2);
      expect(titleOffset).toBeLessThan(durationOffset);
    });

    it('fits inline duration on wrapped 2-line lone arcs with room and rejects crowded or overlapping ones', () => {
      expect(ARC_DURATION_INLINE_SEPARATOR).toBe(' · ');

      // Flagship #269 case: Burning Bright / Lesson (60°, 10 min)
      expect(
        fitInlineDuration({ ...loneArc, lineText: 'Lesson', durationMinutes: 10, arcSpan: 60 })
      ).toBe('10 min');

      // Fixture stress case: 🍽️ Lunch & / Recess (37.5°, 75 min) — clears with Option W2 proportional ×1.05
      expect(
        fitInlineDuration({ ...loneArc, lineText: 'Recess', durationMinutes: 75, arcSpan: 37.5 })
      ).toBe('1 hr 15');

      // Crowded 2-line case: Reading / Workshop Group (45°, 90 min) — suppressed cleanly
      expect(
        fitInlineDuration({
          ...loneArc,
          lineText: 'Workshop Group',
          durationMinutes: 90,
          arcSpan: 45
        })
      ).toBeUndefined();

      // Overlap ring (2-deep) — lone-arc legibility floor suppresses it
      expect(
        fitInlineDuration({ ...ring(2), lineText: 'Lesson', durationMinutes: 10, arcSpan: 60 })
      ).toBeUndefined();

      // Zero/negative duration -> undefined
      expect(
        fitInlineDuration({ ...loneArc, lineText: 'Lesson', durationMinutes: 0, arcSpan: 60 })
      ).toBeUndefined();
    });

    it('budgets CJK titles at fullwidth ems in fitDurationLine and fitInlineDuration (#281)', () => {
      // 7 CJK glyphs at 21.2576u need 148.8u (11.67 budget units); 30° inner radius = ~125.9u
      // (9.87 budget units) — must suppress duration rather than overrunning as 7 ASCII units would.
      expect(
        fitDurationLine({
          ...loneArc,
          titleLine: '语文阅读与写作',
          durationMinutes: 60,
          arcSpan: 30
        })
      ).toBeUndefined();

      expect(
        fitDurationLine({
          ...loneArc,
          titleLine: '语文阅读',
          durationMinutes: 60,
          arcSpan: 30
        })
      ).toBe('1 hr');

      // fitInlineDuration uses proportionalTextWidth: 4 CJK glyphs + " · 1 hr" overflows 30°
      // inner circumference (~126u) even though 4 ASCII chars would fit.
      expect(
        fitInlineDuration({
          ...loneArc,
          lineText: '阅读写作',
          durationMinutes: 60,
          arcSpan: 30
        })
      ).toBeUndefined();
      expect(
        fitInlineDuration({
          ...loneArc,
          lineText: 'aaaa',
          durationMinutes: 60,
          arcSpan: 30
        })
      ).toBe('1 hr');
    });

    it('re-packs wrapped 2-line titles at the tighter inner displaced radius to prevent overrun (#281)', () => {
      // Fixture arc `g` (37.5° lone ring): centre radius 254.04u yields budget 13 (fitting
      // "🎂 音乐美术《春" at 13.0 units), but line 1 renders at 240.22u (arcLen 157.23u, budget 12),
      // where actual SVG text length was 162.61u (+5.38u overrun). Packing at inner radius fixes both.
      const layout = computeArcTitleLayout({
        title: '🎂 音乐美术《春天》',
        arcSpan: 37.5,
        innerRadius: loneArc.innerRadius,
        outerRadius: loneArc.outerRadius,
        edgeStrokeWidth: loneArc.edgeStrokeWidth
      });

      expect(layout.fit.didOverflow).toBe(false);
      expect(layout.fit.lines).toEqual(['🎂 音乐美术', '《春天》']);
    });

    it('formats localized durations in fitDurationLine and fitInlineDuration (#282 L5-A)', () => {
      expect(
        fitDurationLine({ ...loneArc, durationMinutes: 90, arcSpan: 60, locale: 'es' })
      ).toBe('1 h 30');
      expect(
        fitDurationLine({ ...loneArc, durationMinutes: 45, arcSpan: 60, locale: 'zhHans' })
      ).toBe('45分钟');
      expect(
        fitInlineDuration({
          ...loneArc,
          lineText: 'Lesson',
          durationMinutes: 60,
          arcSpan: 60,
          locale: 'es'
        })
      ).toBe('1 h');
      expect(
        fitInlineDuration({
          ...loneArc,
          lineText: '阅读',
          durationMinutes: 45,
          arcSpan: 60,
          locale: 'zhHans'
        })
      ).toBe('45分钟');
    });
  });
});
