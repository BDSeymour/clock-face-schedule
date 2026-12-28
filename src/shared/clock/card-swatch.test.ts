import { describe, expect, it } from 'vitest';
import { SWATCH_GAP, SWATCH_RESERVE, SWATCH_WIDTH, cardSwatchLayout } from './card-swatch';
import { CHAR_WIDTH_RATIO, charBudget } from './pack-lines';

const PADDING = { x: 6, y: 3 };

describe('cardSwatchLayout', () => {
  const card = { x: 100, y: 200, width: 150, height: 60 };

  it('uses 6u flush swatch + 6u gap + 6u right padding = 18u total horizontal overhead', () => {
    expect(SWATCH_WIDTH).toBe(6);
    expect(SWATCH_GAP).toBe(6);
    // `fitLabelToWidth` already charges `2 × PADDING.x = 12u`; adding `SWATCH_RESERVE = 6u`
    // gives total horizontal overhead of 18u (6u swatch + 6u gap + 6u trailing right padding).
    expect(SWATCH_RESERVE).toBe(SWATCH_WIDTH + SWATCH_GAP - PADDING.x);
    expect(PADDING.x * 2 + SWATCH_RESERVE).toBe(18);
  });

  it('sits flush against the top, bottom and leading edges of the card', () => {
    const { swatch } = cardSwatchLayout(card);

    expect(swatch.x).toBe(card.x);
    expect(swatch.y).toBe(card.y);
    expect(swatch.width).toBe(SWATCH_WIDTH);
    expect(swatch.height).toBe(card.height);
  });

  it('places left-aligned text exactly SWATCH_GAP after the swatch', () => {
    const { swatch, textX } = cardSwatchLayout(card);

    expect(textX).toBe(card.x + SWATCH_WIDTH + SWATCH_GAP);
    expect(textX - (swatch.x + swatch.width)).toBe(SWATCH_GAP);
  });

  it('clamps degenerate card dimensions at zero rather than painting outside the card', () => {
    expect(cardSwatchLayout({ x: 0, y: 0, width: 24, height: 0 }).swatch.height).toBe(0);
    expect(cardSwatchLayout({ x: 0, y: 0, width: 24, height: -5 }).swatch.height).toBe(0);
  });

  it.each([
    ['narrower than the swatch', 4, 4],
    ['zero width', 0, 0],
    ['negative width', -3, 0]
  ])('keeps the swatch inside a card %s', (_label, width, expected) => {
    const { swatch } = cardSwatchLayout({ x: 0, y: 0, width, height: 30 });

    expect(swatch.width).toBe(expected);
    expect(swatch.x + swatch.width).toBeLessThanOrEqual(Math.max(0, width));
  });

  it.each([
    ['16:9', 151.3, 13, 12],
    ['16:10', 98.0, 8, 7]
  ])('costs one character a line on %s while saving 6u over the old 24u inset layout', (_board, cardWidth, bare, withSwatch) => {
    const fontSize = 17.52;
    const budget = (reserve: number) => charBudget(cardWidth - PADDING.x * 2 - reserve, fontSize);

    expect(budget(0)).toBe(bare);
    expect(budget(SWATCH_RESERVE)).toBe(withSwatch);
    expect(fontSize * CHAR_WIDTH_RATIO).toBeCloseTo(10.512, 6);
  });
});
