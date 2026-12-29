/**
 * Greedy word-packing into a character or proportional width budget, shared by the surfaces that
 * lay out event text: titles curved along an arc, floating labels wrapped inside a card, and
 * agenda-panel cards/pills.
 *
 * Extracted from `fit-title.ts` when labels needed the same packing against a *width* budget
 * rather than an angular one. Curved arc titles keep integer character budgets (`charBudget`)
 * for arc-fanning slack; flat cards and labels pack directly against proportional width (#230),
 * accepting an optional browser `measureWidth` callback (e.g. cached `CanvasRenderingContext2D`)
 * with a calibrated 5-bucket proportional Node fallback so `src/shared/` stays DOM-free (ADR 0003).
 */
import { EMOJI_WIDTH_UNITS, type Glyph, emojiRunLength, sliceToWidth, toGlyphs, visualWidth } from './emoji';

/** Rough advance width per character, as a fraction of font size (curved arc budget & fallback). */
export const CHAR_WIDTH_RATIO = 0.6;

/**
 * Calibrated 5-bucket proportional advance widths (in em units) for the DOM-free Node fallback
 * (#230). Measured against Chromium `system-ui` (`Segoe UI` / `DejaVu Sans`) and padded slightly
 * so wide uppercase and emoji stress cases never clip while mixed-case English stops wrapping
 * prematurely. Tabular digits (`0`–`9`, including `1` at `0.539 em`) stay in `normal`.
 */
export const PROPORTIONAL_WIDTH_EM = {
  narrow: 0.33,
  normal: 0.52,
  uppercase: 0.68,
  wide: 0.9,
  emoji: 1.38
} as const;

const NARROW_CHARS = " iltrfjI:.,;!'|()[]";
const WIDE_CHARS = 'mwMW@%\u2026';

/** Tolerance for floating-point accumulation when comparing proportional widths. */
export const WIDTH_EPSILON = 1e-6;

/** Single-character ellipsis (U+2026), for budgets too tight to spend three chars on a marker. */
const ELLIPSIS_CHAR = '…';

/** Three-dot ellipsis — wider, but reads more clearly when there's room. */
const ELLIPSIS_ASCII = '...';

/** Optional width measurer in the caller's coordinate units at `fontSize` (and optional weight). */
export type TextWidthMeasurer = (text: string, fontSize: number, fontWeight?: number) => number;

export interface PackLinesOptions {
  /** Font size used to measure candidate lines in viewBox/pixel units (#230). */
  fontSize: number;
  /** Optional exact measurer (e.g. browser Canvas 2D); defaults to `proportionalTextWidth`. */
  measureWidth?: TextWidthMeasurer;
}

export interface FitTextResult {
  /** The lines to render, at most `maxLines` of them. */
  lines: string[];
  /** True when the text did not fit and was truncated. */
  didOverflow: boolean;
}

/**
 * Emoji that stay on one line together.
 *
 * A short run is a single visual token — "🧸 🪀 Free Play" should not put the ball on the line
 * below the bear. A longer run is just a strip of pictures, and unlike a word it has no syllable
 * to protect, so it may break anywhere.
 */
const MAX_UNBROKEN_EMOJI = 3;

function glyphEmWidth(glyph: Glyph): number {
  if (glyph.width === EMOJI_WIDTH_UNITS) return PROPORTIONAL_WIDTH_EM.emoji;
  const ch = glyph.text;
  if (ch.length === 1) {
    if (NARROW_CHARS.indexOf(ch) !== -1) return PROPORTIONAL_WIDTH_EM.narrow;
    if (WIDE_CHARS.indexOf(ch) !== -1) return PROPORTIONAL_WIDTH_EM.wide;
    if (ch >= 'A' && ch <= 'Z') return PROPORTIONAL_WIDTH_EM.uppercase;
  }
  return PROPORTIONAL_WIDTH_EM.normal;
}

/**
 * Estimate the rendered width of `text` at `fontSize` using the 5-bucket proportional glyph table.
 * Pure and side-effect-free so esbuild tree-shakes it cleanly out of `Code.gs`.
 */
export function proportionalTextWidth(
  text: string,
  fontSize: number,
  fontWeight?: number
): number {
  if (!Number.isFinite(fontSize) || fontSize <= 0 || text.length === 0) return 0;
  let ems = 0;
  for (const glyph of toGlyphs(text)) {
    ems += glyphEmWidth(glyph);
  }
  const weightScale = fontWeight !== undefined && fontWeight >= 600 ? 1.04 : 1;
  return ems * fontSize * weightScale;
}

/**
 * Whole characters that fit in `width` under the flat `CHAR_WIDTH_RATIO` heuristic. Floors to a
 * whole character so curved arc titles keep slack for radial glyph fanning.
 */
export function charBudget(width: number, fontSize: number): number {
  if (width <= 0 || fontSize <= 0) return 0;
  return Math.floor(width / (fontSize * CHAR_WIDTH_RATIO));
}

/**
 * Width `text` will occupy at `fontSize`, using `measureWidth` when supplied or the 5-bucket
 * proportional fallback otherwise (#230).
 */
export function textWidth(
  text: string,
  fontSize: number,
  measureWidth?: TextWidthMeasurer,
  fontWeight?: number
): number {
  if (!Number.isFinite(fontSize) || fontSize <= 0 || text.length === 0) return 0;
  if (measureWidth) {
    const measured = measureWidth(text, fontSize, fontWeight);
    if (Number.isFinite(measured) && measured > 0) return measured;
  }
  return proportionalTextWidth(text, fontSize, fontWeight);
}

/** Truncate to `budget`, appending an ellipsis. Returns `text` unchanged if it fits. */
function truncateWithEllipsis(text: string, budget: number): string {
  if (budget <= 0) return '';
  if (visualWidth(text) <= budget) return text;
  if (budget <= 3) {
    if (budget === 1) return ELLIPSIS_CHAR;
    return `${sliceToWidth(text, budget - 1)}${ELLIPSIS_CHAR}`;
  }
  return `${sliceToWidth(text, budget - ELLIPSIS_ASCII.length)}${ELLIPSIS_ASCII}`;
}

/**
 * Mark a final line as truncated. Unlike `truncateWithEllipsis`, this always emits a
 * marker even when `line` fits — the marker means "more content was cut", not "this
 * string was too long".
 */
function appendOverflowMarker(line: string, budget: number): string {
  if (budget <= 0) return '';
  if (budget === 1) return ELLIPSIS_CHAR;
  if (budget <= 3) {
    return `${sliceToWidth(line, budget - 1)}${ELLIPSIS_CHAR}`;
  }
  return `${sliceToWidth(line, budget - ELLIPSIS_ASCII.length)}${ELLIPSIS_ASCII}`;
}

/**
 * Greedily pull as many whole words as fit within `budget` onto one line.
 * Returns the line plus the index of the first word that didn't fit.
 */
function packLine(
  words: string[],
  startIndex: number,
  budget: number
): { line: string; nextIndex: number } {
  let line = '';
  let i = startIndex;
  while (i < words.length) {
    const word = words[i];
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (visualWidth(candidate) > budget) break;
    line = candidate;
    i += 1;
  }
  return { line, nextIndex: i };
}

/** Prefix of `text` (at whole-glyph / whole-emoji boundaries) that fits alongside `marker`. */
function slicePrefixForMarker(
  text: string,
  maxWidth: number,
  marker: string,
  measure: (s: string) => number
): string {
  let prefix = '';
  for (const glyph of toGlyphs(text)) {
    const next = prefix + glyph.text;
    if (measure(next + marker) > maxWidth + WIDTH_EPSILON) break;
    prefix = next;
  }
  return prefix;
}

function formatWithMarkerToWidth(
  text: string,
  maxWidth: number,
  measure: (s: string) => number
): string {
  const asciiWidth = measure(ELLIPSIS_ASCII);
  const charWidth = measure(ELLIPSIS_CHAR);
  if (maxWidth + WIDTH_EPSILON < Math.min(asciiWidth, charWidth)) return '';

  if (asciiWidth <= maxWidth + WIDTH_EPSILON) {
    const prefix = slicePrefixForMarker(text, maxWidth, ELLIPSIS_ASCII, measure).trimEnd();
    if (prefix.length > 0 || asciiWidth <= charWidth + WIDTH_EPSILON) {
      return `${prefix}${ELLIPSIS_ASCII}`;
    }
  }

  if (charWidth <= maxWidth + WIDTH_EPSILON) {
    const prefix = slicePrefixForMarker(text, maxWidth, ELLIPSIS_CHAR, measure).trimEnd();
    return `${prefix}${ELLIPSIS_CHAR}`;
  }

  return '';
}

function truncateToWidth(
  text: string,
  maxWidth: number,
  measure: (s: string) => number
): string {
  if (!(maxWidth > 0)) return '';
  if (measure(text) <= maxWidth + WIDTH_EPSILON) return text;
  return formatWithMarkerToWidth(text, maxWidth, measure);
}

function appendOverflowMarkerToWidth(
  line: string,
  maxWidth: number,
  measure: (s: string) => number
): string {
  if (!(maxWidth > 0)) return '';
  if (measure(`${line}${ELLIPSIS_ASCII}`) <= maxWidth + WIDTH_EPSILON) {
    return `${line}${ELLIPSIS_ASCII}`;
  }
  return formatWithMarkerToWidth(line, maxWidth, measure);
}

function packLineToWidth(
  words: string[],
  startIndex: number,
  maxWidth: number,
  measure: (s: string) => number
): { line: string; nextIndex: number } {
  let line = '';
  let i = startIndex;
  while (i < words.length) {
    const word = words[i];
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (measure(candidate) > maxWidth + WIDTH_EPSILON) break;
    line = candidate;
    i += 1;
  }
  return { line, nextIndex: i };
}

/** Collapse runs of whitespace so width/character measurements mean something. */
export function normaliseText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Glue a short neighbouring run of all-emoji words into one unbreakable token.
 *
 * A run of `MAX_UNBROKEN_EMOJI` or fewer becomes a single token. A longer run is left as separate
 * words, so the packer may break it wherever the line runs out — it is a strip of pictures with no
 * syllable to protect.
 *
 * Chunking a long run into fixed groups of three instead, as this first did, is not the same thing
 * and packs worse: it left "🧸 🪀 ⚽ 🎲 🚀 Free Play" as ["🧸 🪀 ⚽", "🎲 🚀 Free…"], overflowing
 * with five of line one's fourteen units unused, where free breaking fits it in two.
 *
 * The boundary to the text that follows is deliberately left alone: after an emoji is an ordinary
 * place to wrap, so a title too tight for "🍽️ Lunch" on one line may still put the glyph above
 * the word rather than overflowing.
 */
function mergeEmojiRuns(words: string[]): string[] {
  const merged: string[] = [];
  let index = 0;

  while (index < words.length) {
    if (emojiRunLength(words[index]) === 0) {
      merged.push(words[index]);
      index += 1;
      continue;
    }

    // Measure the whole run in emoji, not in words: one word may already hold several.
    let end = index;
    let emoji = 0;
    while (end < words.length) {
      const run = emojiRunLength(words[end]);
      if (run === 0) break;
      emoji += run;
      end += 1;
    }

    if (emoji <= MAX_UNBROKEN_EMOJI) {
      merged.push(words.slice(index, end).join(' '));
    } else {
      for (let i = index; i < end; i += 1) merged.push(words[i]);
    }
    index = end;
  }

  return merged;
}

/**
 * Pack `normalised` into at most `maxLines` lines.
 *
 * - Without `options`: `budget` is a count of character/visual-width units (used by curved arc
 *   budgets via `charBudget`).
 * - With `options` (`{ fontSize, measureWidth? }`): `budget` is a viewBox/pixel width limit and
 *   every candidate is measured via `textWidth(s, options.fontSize, options.measureWidth)` (#230).
 *
 * Does NOT split mid-word except as a last resort: a single word longer than the budget is
 * ellipsized rather than hyphenated, because a broken word reads as a different word.
 */
export function packLines(
  normalised: string,
  budget: number,
  maxLines: number,
  options?: PackLinesOptions
): FitTextResult {
  if (normalised.length === 0) return { lines: [], didOverflow: false };
  if (budget <= 0 || maxLines <= 0) return { lines: [], didOverflow: true };

  if (options !== undefined) {
    if (!Number.isFinite(options.fontSize) || options.fontSize <= 0) {
      return { lines: [], didOverflow: true };
    }
    const measure = (s: string) => textWidth(s, options.fontSize, options.measureWidth);
    if (measure(normalised) <= budget + WIDTH_EPSILON) {
      return { lines: [normalised], didOverflow: false };
    }

    const words = mergeEmojiRuns(normalised.split(' '));
    if (words.length === 1 || maxLines === 1) {
      return { lines: [truncateToWidth(normalised, budget, measure)], didOverflow: true };
    }

    const lines: string[] = [];
    let index = 0;
    while (lines.length < maxLines && index < words.length) {
      const { line, nextIndex } = packLineToWidth(words, index, budget, measure);
      if (line.length === 0) {
        lines.push(truncateToWidth(words[index], budget, measure));
        return { lines, didOverflow: true };
      }
      lines.push(line);
      index = nextIndex;
    }

    if (index >= words.length) return { lines, didOverflow: false };

    lines[lines.length - 1] = appendOverflowMarkerToWidth(
      lines[lines.length - 1],
      budget,
      measure
    );
    return { lines, didOverflow: true };
  }

  if (visualWidth(normalised) <= budget) return { lines: [normalised], didOverflow: false };

  const words = mergeEmojiRuns(normalised.split(' '));

  // With one line there is no wrapping to do, so fill it to the character rather than stopping
  // at the last whole word — the extra few glyphs are worth more than the clean break.
  if (words.length === 1 || maxLines === 1) {
    return { lines: [truncateWithEllipsis(normalised, budget)], didOverflow: true };
  }

  const lines: string[] = [];
  let index = 0;

  while (lines.length < maxLines && index < words.length) {
    const { line, nextIndex } = packLine(words, index, budget);
    if (line.length === 0) {
      // The next word alone exceeds the budget, so no further packing can ever succeed. Spend
      // this line on as much of that word as fits rather than dropping it silently.
      lines.push(truncateWithEllipsis(words[index], budget));
      return { lines, didOverflow: true };
    }
    lines.push(line);
    index = nextIndex;
  }

  if (index >= words.length) return { lines, didOverflow: false };

  // Words remain past the last line. Always mark it, even when its packed words happen to fit
  // exactly, so the cut is visible.
  lines[lines.length - 1] = appendOverflowMarker(lines[lines.length - 1], budget);
  return { lines, didOverflow: true };
}
