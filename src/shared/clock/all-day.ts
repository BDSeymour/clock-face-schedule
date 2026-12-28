/**
 * Pure geometry and filtering for the agenda panel's compact all-day top band (#170).
 *
 * All-day events have no clock angle on the dial (`filterEventsForPeriod` drops them). Instead of
 * spending full 95u timed-card slots or participating in progress math, active all-day events for
 * the current calendar day render in a compact `~32u` pill row at the top of `#panel`:
 * - 0 events -> `bandHeight = 0` (zero vertical space spent)
 * - 1 event -> single full-width pill
 * - 2 events -> 2 equal-width pills side-by-side
 * - > 2 events -> first pill + calm neutral `"+N more"` badge pill, never growing taller
 *
 * Pure arithmetic without host types so `src/shared/` compiles without the DOM lib (ADR 0003) and
 * tree-shakes out of `build/Code.gs`.
 */
import { SWATCH_RESERVE } from './card-swatch';
import { combineTitleWithEmoji, getDayStart, parseEventTitle, roundCoord } from './clock-utils';
import { charBudget, normaliseText, packLines, textWidth } from './pack-lines';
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
  const dayEndMs = dayStartMs + 86_400_000;

  return events
    .filter((event) => {
      if (!event.isAllDay) return false;
      const startMs = new Date(event.startDate).getTime();
      const endMs = new Date(event.endDate).getTime();
      return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs < dayEndMs && endMs > dayStartMs;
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
  paddingX: number
): AllDayPill {
  const textAreaWidth = Math.max(0, box.width - SWATCH_RESERVE - paddingX * 2);
  const budget = charBudget(textAreaWidth, fontSize);
  const fit = packLines(normaliseText(entry.title), budget, 1);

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

  const inset = stroke / 2;
  const usableWidth = Math.max(0, options.width - stroke);
  if (usableWidth <= 0 || pillHeight <= 0) {
    return { pills: [], overflowCount: entries.length, overflowBadge: null, bandHeight: 0 };
  }

  const bandHeight = roundCoord(pillHeight + stroke);
  const y = inset;

  if (entries.length === 1) {
    return {
      pills: [
        buildPill(
          entries[0],
          { x: inset, y, width: usableWidth, height: pillHeight },
          fontSize,
          padding.x
        )
      ],
      overflowCount: 0,
      overflowBadge: null,
      bandHeight
    };
  }

  if (entries.length === 2) {
    const pillWidth = Math.max(0, (usableWidth - gap) / 2);
    return {
      pills: [
        buildPill(
          entries[0],
          { x: inset, y, width: pillWidth, height: pillHeight },
          fontSize,
          padding.x
        ),
        buildPill(
          entries[1],
          { x: inset + pillWidth + gap, y, width: pillWidth, height: pillHeight },
          fontSize,
          padding.x
        )
      ],
      overflowCount: 0,
      overflowBadge: null,
      bandHeight
    };
  }

  const overflowCount = entries.length - 1;
  const badgeText = `+${overflowCount} more`;
  const badgeWidth = Math.min(usableWidth, textWidth(badgeText, fontSize) + padding.x * 2);
  const firstPillWidth = Math.max(0, usableWidth - gap - badgeWidth);

  const pills =
    firstPillWidth > 0
      ? [
          buildPill(
            entries[0],
            { x: inset, y, width: firstPillWidth, height: pillHeight },
            fontSize,
            padding.x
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
