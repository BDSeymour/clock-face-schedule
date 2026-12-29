/**
 * Pure geometry and filtering for the agenda panel's compact all-day top band (#170).
 *
 * All-day events have no clock angle on the dial (`filterEventsForPeriod` drops them) and sit in a
 * single `~32u` pill row above timed cards, outside progress math, collapsing to 1 pill + `"+N more"`
 * past two events so they never starve timed cards. Pure arithmetic without host types so
 * `src/shared/` compiles without the DOM lib (ADR 0003) and tree-shakes out of `build/Code.gs`.
 */
import { SWATCH_RESERVE } from './card-swatch';
import { combineTitleWithEmoji, getDayStart, parseEventTitle, roundCoord } from './clock-utils';
import { type TextWidthMeasurer, normaliseText, packLines, textWidth } from './pack-lines';
import type { ClockEventInput } from './types';

/** Slim pill height (in viewBox units) keeping the all-day top band compact (~32u with stroke). */
export const ALL_DAY_PILL_HEIGHT = 30;

/** Pill typography size (in viewBox units): readable from distance without matching 21.2576u timed titles. */
export const ALL_DAY_FONT_SIZE = 16;

/** Horizontal gap between side-by-side pills or pill and overflow badge, matching `PANEL_CARD_GAP`. */
export const ALL_DAY_PILL_GAP = 5;

/** Pill inset, matching `PANEL_CARD_PADDING` and `RECT_PADDING_X` / `RECT_PADDING_Y`. */
export const ALL_DAY_PILL_PADDING = { x: 6, y: 3 };

/** Pill border stroke weight at `ALL_DAY_FONT_SIZE` (`cardStrokeWidth(16)`). */
export const ALL_DAY_PILL_STROKE = 1.28;

/** A resolved all-day event active on the current calendar day. */
export interface AllDayEntry {
  id: string;
  /** Title with colour-dot stripped and event emoji inline, matching timed agenda cards. */
  title: string;
  color: string;
}

/** A placed all-day event pill in panel viewBox coordinates. */
export interface AllDayPill {
  id: string;
  title: string;
  /** Single-line ellipsized text guaranteed to fit within `width - 18u`. */
  text: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  didOverflow: boolean;
}

/** A calm neutral collapse badge (`"+N more"`) placed beside the visible pill(s). */
export interface AllDayOverflowBadge {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AllDayBandPlan {
  pills: AllDayPill[];
  /** Number of omitted all-day events (`0` when `<= 2` events; `entries.length - 1` when `> 2`). */
  overflowCount: number;
  overflowBadge: AllDayOverflowBadge | null;
  /** Total vertical space occupied by the band including outer border stroke (`0` when empty). */
  bandHeight: number;
}

/**
 * Extract, filter, and deterministically sort all-day events active on `now`'s local calendar day.
 *
 * Uses half-open day overlap `[dayStart, dayStart + 24h)`: an event passes iff
 * `start < dayEnd && end > dayStart`. Multi-day all-day events are included on every day they span.
 */
export function allDayEntries(events: readonly ClockEventInput[], now: Date): AllDayEntry[] {
  const dayStartMs = getDayStart(now).getTime();
  const dayEndMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime();

  return events
    .filter((event) => {
      if (!event.isAllDay) return false;
      const startMs = new Date(event.startDate).getTime();
      const endMs = new Date(event.endDate).getTime();
      return (
        Number.isFinite(startMs) &&
        Number.isFinite(endMs) &&
        endMs > startMs &&
        startMs < dayEndMs &&
        endMs > dayStartMs
      );
    })
    .sort((a, b) => {
      const byStart = new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      return byStart !== 0 ? byStart : a.id.localeCompare(b.id);
    })
    .map((event) => {
      const parsed = parseEventTitle(event.title, event.fallbackColor);
      return {
        id: event.id,
        title: combineTitleWithEmoji(parsed.cleanTitle, parsed.eventEmoji),
        color: parsed.color
      };
    });
}

function buildPill(
  entry: AllDayEntry,
  box: { x: number; y: number; width: number; height: number },
  fontSize: number,
  paddingX: number,
  measureWidth?: TextWidthMeasurer
): AllDayPill {
  const textAreaWidth = Math.max(0, box.width - SWATCH_RESERVE - paddingX * 2);
  const fit = packLines(normaliseText(entry.title), textAreaWidth, 1, {
    fontSize,
    measureWidth
  });

  return {
    id: entry.id,
    title: entry.title,
    text: fit.lines[0] ?? '',
    color: entry.color,
    x: roundCoord(box.x),
    y: roundCoord(box.y),
    width: roundCoord(box.width),
    height: roundCoord(box.height),
    didOverflow: fit.didOverflow
  };
}

/**
 * Lay out today's all-day events into a single compact `~32u` top band row.
 */
export function planAllDayBand(
  entries: readonly AllDayEntry[],
  options: {
    width: number;
    fontSize?: number;
    strokeWidth?: number;
    pillHeight?: number;
    gap?: number;
    padding?: { x: number; y: number };
    measureWidth?: TextWidthMeasurer;
  }
): AllDayBandPlan {
  if (entries.length === 0) {
    return { pills: [], overflowCount: 0, overflowBadge: null, bandHeight: 0 };
  }

  const fontSize = options.fontSize ?? ALL_DAY_FONT_SIZE;
  const stroke = Math.max(0, options.strokeWidth ?? ALL_DAY_PILL_STROKE);
  const pillHeight = options.pillHeight ?? ALL_DAY_PILL_HEIGHT;
  const gap = options.gap ?? ALL_DAY_PILL_GAP;
  const padding = options.padding ?? ALL_DAY_PILL_PADDING;
  const measureWidth = options.measureWidth;

  const inset = stroke / 2;
  const usableWidth = Math.max(0, options.width - stroke);
  if (usableWidth <= 0 || pillHeight <= 0) {
    return { pills: [], overflowCount: entries.length, overflowBadge: null, bandHeight: 0 };
  }

  const bandHeight = roundCoord(pillHeight + stroke);
  const y = inset;

  if (entries.length <= 2) {
    const count = entries.length;
    const pillWidth = Math.max(0, (usableWidth - gap * (count - 1)) / count);
    const pills: AllDayPill[] = [];
    for (let i = 0; i < count; i += 1) {
      pills.push(
        buildPill(
          entries[i],
          { x: inset + i * (pillWidth + gap), y, width: pillWidth, height: pillHeight },
          fontSize,
          padding.x,
          measureWidth
        )
      );
    }
    return {
      pills,
      overflowCount: 0,
      overflowBadge: null,
      bandHeight
    };
  }

  let overflowCount = entries.length - 1;
  let badgeText = `+${overflowCount} more`;
  let badgeWidth = Math.min(
    usableWidth,
    textWidth(badgeText, fontSize, measureWidth) + padding.x * 2
  );
  const firstPillWidth = Math.max(0, usableWidth - gap - badgeWidth);

  if (firstPillWidth <= 0) {
    overflowCount = entries.length;
    badgeText = `+${overflowCount} more`;
    badgeWidth = Math.min(
      usableWidth,
      textWidth(badgeText, fontSize, measureWidth) + padding.x * 2
    );
  }

  const pills =
    firstPillWidth > 0
      ? [
          buildPill(
            entries[0],
            { x: inset, y, width: firstPillWidth, height: pillHeight },
            fontSize,
            padding.x,
            measureWidth
          )
        ]
      : [];

  const badgeX = firstPillWidth > 0 ? inset + firstPillWidth + gap : inset;

  return {
    pills,
    overflowCount,
    overflowBadge: {
      text: badgeText,
      x: roundCoord(badgeX),
      y: roundCoord(y),
      width: roundCoord(badgeWidth),
      height: roundCoord(pillHeight)
    },
    bandHeight
  };
}
