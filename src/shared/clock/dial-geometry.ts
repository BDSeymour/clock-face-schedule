/**
 * The dial's three pure viewBox-unit constants (#193).
 *
 * They live in `src/shared/clock/` rather than `src/client/render/analog-clock.ts` so node-side
 * layout modules and tests can reference the dial's band geometry directly instead of restating
 * `(600 / 2 − 8) × 0.26 = 75.92`, while `src/shared/` stays free of DOM types (ADR 0003).
 *
 * Keep every export here a bare numeric literal: `src/server/map-event.ts` imports the
 * `shared/clock` barrel, and bare literals tree-shake cleanly out of `build/Code.gs` whereas
 * module-scope function calls (like `roundCoord(...)`) do not.
 */

/**
 * The dial's viewBox extent. Exported because the host converts its pixel measurements into
 * viewBox units to compute `labelMargin` (#30 item 1), and a second copy of 600 is how the two
 * would drift.
 */
export const DIAL_VIEWBOX_SIZE = 600;

/**
 * Clearance between the outermost arc and the nominal SVG edge.
 *
 * Together with `DIAL_VIEWBOX_SIZE` and `ARC_BAND_RATIO`, this determines the lone-arc band height
 * that sets `PANEL_CARD_FONT_SIZE` (#174) and the outer clearance added to `labelAllowance`.
 */
export const EDGE_MARGIN = 8;

/**
 * The radial budget, as a fraction of the dial's radius. The face takes whatever is left.
 *
 * The band carries the thing this display exists to show — how much of the period is committed —
 * so it gets a much larger share than the ported design's 16%, which was tuned for a kitchen wall
 * read from a few feet. The face gives up some radius for it and its numerals shrink accordingly,
 * which is the right trade for a dial read across a classroom: the arcs are the content, the face
 * is the reference.
 */
export const ARC_BAND_RATIO = 0.26;
