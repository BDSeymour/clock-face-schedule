/**
 * Global 12-hour and 24-hour clock time formatting (#169, #282).
 *
 * Pure and emoji-free so the barrel can re-export it without pulling `emoji.ts`'s top-level regex
 * into `Code.gs` (ADR 0003). Structured segments let SVG renderers style superscript `A`/`P` (EN),
 * lowercase superscript `a`/`p` (ES) at `0.55×`, and baseline-aligned Mandarin prefixes
 * (`上午`/`下午`) at `0.65×` with Semi-Bold 600 weight while keeping plain-text and width-budget
 * calculations in lockstep.
 */
import { CJK_WIDTH_UNITS, isCjkOrFullwidth } from "./emoji";
import type { DisplayLocale } from "./locale";

export type TimeFormat = "12h" | "24h";

export const TIME_FORMATS: readonly TimeFormat[] = ["12h", "24h"];

/** Font-size scale for 12-hour superscript `A`/`P` (EN) and `a`/`p` (ES) indicators. */
export const SUPERSCRIPT_SCALE = 0.55;

/** Font-size scale for baseline-aligned 12-hour Mandarin period prefixes (`上午`/`下午`, #282 L3-A). */
export const PERIOD_PREFIX_SCALE = 0.65;

export interface TimeSegment {
  readonly text: string;
  readonly superscript?: boolean;
  /** Baseline-aligned font-size scale override (e.g. `0.65` for Mandarin `上午`/`下午`). */
  readonly scale?: number;
  /** Optional font weight override (e.g. `600` for period markers). */
  readonly fontWeight?: number;
}

const EN_DASH = "\u2013";

const SUPERSCRIPT_GLYPHS: Record<string, string> = {
  A: "\u1D2C",
  P: "\u1D3E",
  a: "\u1D43",
  p: "\u1D56"
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function format24h(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function format12hClock(
  date: Date,
  locale: DisplayLocale
): { clock: string; isPm: boolean; period: string } {
  const hours = date.getHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const isPm = hours >= 12;
  const period =
    locale === "zhHans"
      ? isPm
        ? "下午"
        : "上午"
      : locale === "es"
        ? isPm
          ? "p"
          : "a"
        : isPm
          ? "P"
          : "A";
  return {
    clock: `${hour12}:${pad2(date.getMinutes())}`,
    isPm,
    period
  };
}

function periodSegment(period: string, locale: DisplayLocale): TimeSegment {
  if (locale === "zhHans") {
    return { text: period, scale: PERIOD_PREFIX_SCALE, fontWeight: 600 };
  }
  return { text: period, superscript: true };
}

function isValidDate(date: Date): boolean {
  return !Number.isNaN(date.getTime());
}

/** Flatten styled time segments to plain text using `ᴬ`/`ᴾ`/`ᵃ`/`ᵖ` superscript glyphs. */
export function segmentsToPlainText(segments: readonly TimeSegment[]): string {
  let out = "";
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
 * Format a single clock time into styled segments.
 *
 * - `24h` (all locales): zero-padded `HH:MM` (e.g. `09:00`, `00:05`).
 * - `12h` `en`: unpadded `H:MM` followed by superscript `A`/`P`.
 * - `12h` `es`: unpadded `H:MM` followed by lowercase superscript `a`/`p`.
 * - `12h` `zhHans`: `0.65×` baseline-aligned `上午`/`下午` prefix before unpadded `H:MM`.
 */
export function formatClockTimeSegments(
  date: Date,
  format: TimeFormat,
  locale: DisplayLocale = "en"
): TimeSegment[] {
  if (!isValidDate(date)) return [];
  if (format === "24h") return [{ text: format24h(date) }];

  const { clock, period } = format12hClock(date, locale);
  if (locale === "zhHans") {
    return [periodSegment(period, locale), { text: clock }];
  }
  return [{ text: clock }, periodSegment(period, locale)];
}

/**
 * Format a clock time range into styled segments separated by an en-dash (`–`).
 *
 * - `24h` (all locales): zero-padded `HH:MM–HH:MM`.
 * - `12h` `en`/`es`: superscript `A`/`P` or `a`/`p` after end (same-half) or both ends (cross-half).
 * - `12h` `zhHans`: `0.65×` prefix `上午`/`下午` before start (same-half) or both starts (cross-half).
 */
export function formatClockTimeRangeSegments(
  start: Date,
  end: Date,
  format: TimeFormat,
  locale: DisplayLocale = "en"
): TimeSegment[] {
  if (!isValidDate(start) || !isValidDate(end)) return [];
  if (format === "24h") {
    return [{ text: `${format24h(start)}${EN_DASH}${format24h(end)}` }];
  }

  const startParts = format12hClock(start, locale);
  const endParts = format12hClock(end, locale);

  if (locale === "zhHans") {
    if (startParts.isPm === endParts.isPm) {
      return [
        periodSegment(startParts.period, locale),
        { text: `${startParts.clock}${EN_DASH}${endParts.clock}` }
      ];
    }
    return [
      periodSegment(startParts.period, locale),
      { text: `${startParts.clock}${EN_DASH}` },
      periodSegment(endParts.period, locale),
      { text: endParts.clock }
    ];
  }

  if (startParts.isPm === endParts.isPm) {
    return [
      { text: `${startParts.clock}${EN_DASH}${endParts.clock}` },
      periodSegment(endParts.period, locale)
    ];
  }

  return [
    { text: startParts.clock },
    periodSegment(startParts.period, locale),
    { text: `${EN_DASH}${endParts.clock}` },
    periodSegment(endParts.period, locale)
  ];
}

/** Plain-text single clock time. */
export function formatClockTime(
  date: Date,
  format: TimeFormat,
  locale: DisplayLocale = "en"
): string {
  return segmentsToPlainText(formatClockTimeSegments(date, format, locale));
}

/** Plain-text clock time range. */
export function formatClockTimeRange(
  start: Date,
  end: Date,
  format: TimeFormat,
  locale: DisplayLocale = "en"
): string {
  return segmentsToPlainText(formatClockTimeRangeSegments(start, end, format, locale));
}

/**
 * Visual character width of formatted time segments, counting superscript segments at
 * `superscriptScale` (default `0.55×`), scaled prefix segments at their own `scale`, and
 * fullwidth CJK characters at `CJK_WIDTH_UNITS` (`1 / 0.6`).
 */
export function timeSegmentsVisualWidth(
  segments: readonly TimeSegment[],
  superscriptScale = SUPERSCRIPT_SCALE
): number {
  const supScale = Number.isFinite(superscriptScale)
    ? Math.max(0, superscriptScale)
    : SUPERSCRIPT_SCALE;
  let width = 0;
  for (const segment of segments) {
    const segScale = segment.superscript
      ? supScale
      : segment.scale !== undefined && Number.isFinite(segment.scale)
        ? Math.max(0, segment.scale)
        : 1;
    let textUnits = 0;
    for (const ch of segment.text) {
      textUnits += isCjkOrFullwidth(ch) ? CJK_WIDTH_UNITS : 1;
    }
    width += textUnits * segScale;
  }
  return width;
}
