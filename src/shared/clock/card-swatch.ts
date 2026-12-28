/**
 * Unified flush-left colour swatch geometry for event cards (#176).
 *
 * The swatch runs flush against a card's top, bottom and leading edges (6u wide, matching the
 * card's left corner radius), followed by a 6u gap to left-aligned text and 6u trailing padding
 * (18u total horizontal overhead, saving 6u over the prior inset 8u+4u layout).
 *
 * Kept in `src/shared/clock/` so card width budgets and text placement are tested in node.
 */
import type { Rect } from './rect-edge';

/** Flush-left swatch width and gap to the title, in viewBox units. */
export const SWATCH_WIDTH = 6;
export const SWATCH_GAP = 6;

/**
 * Additional horizontal width reserved for the flush-left swatch beyond the two `padding.x`
 * insets (`2 × 6 = 12u`) that `fitLabelToWidth` already charges.
 *
 * Total horizontal overhead is `SWATCH_WIDTH (6) + SWATCH_GAP (6) + right padding (6) = 18u`, so
 * `SWATCH_RESERVE = 6` (`SWATCH_WIDTH + SWATCH_GAP - 6`) gives callers a `cardWidth - 18u` text
 * budget and a `textWidth + 18u` card width.
 */
export const SWATCH_RESERVE = 6;

export interface CardSwatchLayout {
  /** The flush-left patch, spanning the card's full height and touching top, bottom and left. */
  swatch: Rect;
  /** Leading x-coordinate for left-aligned text (`text-anchor="start"`). */
  textX: number;
}

/**
 * Place the flush-left swatch on a card's box and return the left-aligned text start x.
 *
 * Width and height clamp at zero (and swatch width at the card's width) so a degenerate card
 * never paints its swatch outside its own bounds.
 */
export function cardSwatchLayout({ x, y, width, height }: Rect): CardSwatchLayout {
  return {
    swatch: {
      x,
      y,
      width: Math.max(0, Math.min(SWATCH_WIDTH, width)),
      height: Math.max(0, height)
    },
    textX: x + SWATCH_WIDTH + SWATCH_GAP
  };
}
