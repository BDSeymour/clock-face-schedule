/**
 * Global 12-hour and 24-hour clock time formatting (#169).
 *
 * Pure and emoji-free so the barrel can re-export it without pulling `emoji.ts`'s top-level regex
 * into `Code.gs` (ADR 0003). Structured segments let SVG renderers style superscript `A`/`P` at
 * 0.55× size and Semi-Bold 600 weight while keeping plain-text and width-budget calculations in
 * step with the same formatting rules.
 */

export type TimeFormat = "12h" | "24h";

export const TIME_FORMATS: readonly TimeFormat[] = ["12h", "24h"];

/** Font-size scale for 12-hour superscript `A`/`P` indicators. */
export const SUPERSCRIPT_SCALE = 0.55;

export interface TimeSegment {
  readonly text: string;
  readonly superscript?: boolean;
}

const EN_DASH = "\u2013";

const SUPERSCRIPT_GLYPHS: Record<string, string> = {
  A: "\u1D2C",
  P: "\u1D3E"
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function format24h(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function format12hClock(date: Date): { clock: string; period: "A" | "P" } {
  const hours = date.getHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return {
    clock: `${hour12}:${pad2(date.getMinutes())}`,
    period: hours < 12 ? "A" : "P"
  };
}

function isValidDate(date: Date): boolean {
  return !Number.isNaN(date.getTime());
}

/** Flatten styled time segments to plain text using `ᴬ`/`ᴾ` superscript glyphs. */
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
 * - `24h`: zero-padded `HH:MM` (e.g. `09:00`, `00:05`).
 * - `12h`: unpadded `H:MM` followed by superscript `A` or `P` (e.g. `9:00` + sup `A`).
 */
export function formatClockTimeSegments(date: Date, format: TimeFormat): TimeSegment[] {
  if (!isValidDate(date)) return [];
  if (format === "24h") return [{ text: format24h(date) }];

  const { clock, period } = format12hClock(date);
  return [{ text: clock }, { text: period, superscript: true }];
}

/**
 * Format a clock time range into styled segments separated by an en-dash (`–`).
 *
 * - `24h`: zero-padded `HH:MM–HH:MM`.
 * - `12h` same-half (both AM or both PM): superscript `A`/`P` only after the end time.
 * - `12h` cross-half (crossing noon or midnight): superscript `A`/`P` after each end.
 */
export function formatClockTimeRangeSegments(
  start: Date,
  end: Date,
  format: TimeFormat
): TimeSegment[] {
  if (!isValidDate(start) || !isValidDate(end)) return [];
  if (format === "24h") {
    return [{ text: `${format24h(start)}${EN_DASH}${format24h(end)}` }];
  }

  const startParts = format12hClock(start);
  const endParts = format12hClock(end);

  if (startParts.period === endParts.period) {
    return [
      { text: `${startParts.clock}${EN_DASH}${endParts.clock}` },
      { text: endParts.period, superscript: true }
    ];
  }

  return [
    { text: startParts.clock },
    { text: startParts.period, superscript: true },
    { text: `${EN_DASH}${endParts.clock}` },
    { text: endParts.period, superscript: true }
  ];
}

/** Plain-text single clock time using `ᴬ`/`ᴾ` for 12-hour superscripts. */
export function formatClockTime(date: Date, format: TimeFormat): string {
  return segmentsToPlainText(formatClockTimeSegments(date, format));
}

/** Plain-text clock time range using `ᴬ`/`ᴾ` for 12-hour superscripts. */
export function formatClockTimeRange(start: Date, end: Date, format: TimeFormat): string {
  return segmentsToPlainText(formatClockTimeRangeSegments(start, end, format));
}

/**
 * Visual character width of formatted time segments, counting superscript segments at
 * `superscriptScale` (default `0.55×`) so downstream agenda layout can budget accurately.
 */
export function timeSegmentsVisualWidth(
  segments: readonly TimeSegment[],
  superscriptScale = SUPERSCRIPT_SCALE
): number {
  const scale = Number.isFinite(superscriptScale) ? Math.max(0, superscriptScale) : SUPERSCRIPT_SCALE;
  let width = 0;
  for (const segment of segments) {
    width += segment.text.length * (segment.superscript ? scale : 1);
  }
  return width;
}
