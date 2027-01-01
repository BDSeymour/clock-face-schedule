/**
 * Pure playhead, event-gap, and concurrency-group math for the agenda panel (#40 Part 1).
 *
 * Kept in `src/shared/clock/` with no DOM or host types (ADR 0003) and out of `index.ts` until
 * Wave 2 integration so the server bundle (`build/Code.gs`) stays unchanged.
 */
import { getDayStart } from './clock-utils';
import { formatEventDuration } from './duration';
import type { DisplayLocale } from './locale';
import type { ClockEventInput } from './types';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

export type TimestampInput = Date | string | number;

export interface EventProgress {
  isActive: boolean;
  remainingMs: number;
  remainingFraction: number;
}

export interface EventGap {
  prevEnd: Date | null;
  nextStart: Date;
  remainingMs: number;
  remainingFraction: number;
  title: 'Now \u00b7 Free';
  subtitle: string;
}

export interface ConcurrentGroup {
  /** Inclusive start index of the overlapping card cluster. */
  startIndex: number;
  /** Inclusive end index of the overlapping card cluster (`endIndex > startIndex`). */
  endIndex: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toMs(value: TimestampInput): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  return new Date(value).getTime();
}

/**
 * Format positive remaining time compactly for active agenda cards (#40, #282 L5-A):
 * - `<= 0` or non-finite -> `""`
 * - `en`: `"<1m left"`, `"10m left"`, `"1h left"`, `"1h 20m left"`
 * - `es`: `"Queda <1 min"`, `"Queda 1 min"`, `"Quedan 14 min"`, `"Queda 1 h"`, `"Quedan 1 h 15"`
 * - `zhHans`: `"剩<1分"`, `"剩14分钟"`, `"剩1小时"`, `"剩1小时15分"`
 */
export function formatRemainingDuration(
  remainingMs: number,
  locale: DisplayLocale = 'en'
): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';

  if (locale === 'zhHans') {
    if (remainingMs < MS_PER_MINUTE) return '剩<1分';
    const totalMinutes = Math.ceil(remainingMs / MS_PER_MINUTE);
    if (totalMinutes < MINUTES_PER_HOUR) return `剩${totalMinutes}分钟`;
    const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
    const minutes = totalMinutes % MINUTES_PER_HOUR;
    return minutes === 0 ? `剩${hours}小时` : `剩${hours}小时${minutes}分`;
  }

  if (locale === 'es') {
    if (remainingMs < MS_PER_MINUTE) return 'Queda <1 min';
    const totalMinutes = Math.ceil(remainingMs / MS_PER_MINUTE);
    if (totalMinutes === 1) return 'Queda 1 min';
    if (totalMinutes < MINUTES_PER_HOUR) return `Quedan ${totalMinutes} min`;
    const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
    const minutes = totalMinutes % MINUTES_PER_HOUR;
    if (minutes === 0) return `${hours === 1 ? 'Queda' : 'Quedan'} ${hours} h`;
    return `Quedan ${hours} h ${minutes}`;
  }

  if (remainingMs < MS_PER_MINUTE) return '<1m left';

  const totalMinutes = Math.ceil(remainingMs / MS_PER_MINUTE);
  if (totalMinutes < MINUTES_PER_HOUR) return `${totalMinutes}m left`;

  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return minutes === 0 ? `${hours}h left` : `${hours}h ${minutes}m left`;
}

/**
 * Compute whether an event is currently running at `now` and how much of its span remains.
 *
 * `isActive` holds iff `startMs <= nowMs && nowMs < endMs` with finite timestamps and
 * `endMs > startMs`. `remainingFraction` is clamped to `[0, 1]` (`0` when elapsed or invalid,
 * `1` when upcoming).
 */
export function eventProgress(
  startDate: TimestampInput,
  endDate: TimestampInput,
  now: TimestampInput
): EventProgress {
  const startMs = toMs(startDate);
  const endMs = toMs(endDate);
  const nowMs = toMs(now);

  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    !Number.isFinite(nowMs) ||
    endMs <= startMs
  ) {
    return { isActive: false, remainingMs: 0, remainingFraction: 0 };
  }

  const durationMs = endMs - startMs;
  if (nowMs >= endMs) {
    return { isActive: false, remainingMs: 0, remainingFraction: 0 };
  }
  if (nowMs < startMs) {
    return { isActive: false, remainingMs: durationMs, remainingFraction: 1 };
  }

  const remainingMs = endMs - nowMs;
  return {
    isActive: true,
    remainingMs,
    remainingFraction: clamp(remainingMs / durationMs, 0, 1)
  };
}

function formatGapSubtitle(remainingMs: number, locale: DisplayLocale = 'en'): string {
  if (locale === 'zhHans') {
    if (remainingMs < MS_PER_MINUTE) return '<1分钟后开始';
    const duration = formatEventDuration(Math.ceil(remainingMs / MS_PER_MINUTE), locale);
    return duration ? `${duration}后开始` : '<1分钟后开始';
  }
  if (locale === 'es') {
    if (remainingMs < MS_PER_MINUTE) return '<1 min para el siguiente';
    const duration = formatEventDuration(Math.ceil(remainingMs / MS_PER_MINUTE), locale);
    return duration ? `${duration} para el siguiente` : '<1 min para el siguiente';
  }
  if (remainingMs < MS_PER_MINUTE) return '<1 min until next';
  const duration = formatEventDuration(Math.ceil(remainingMs / MS_PER_MINUTE), locale);
  return duration ? `${duration} until next` : '<1 min until next';
}

/**
 * Describe the current free gap between timed events when nothing is running and at least one
 * timed event is still ahead.
 *
 * Returns `null` if any non-all-day timed event is active at `now` or if no timed event starts
 * after `now`. When an ended timed event exists on the same calendar day (`endMs <= nowMs`), it
 * anchors the left edge of `remainingFraction`; otherwise `remainingFraction` is `1`.
 */
export function findCurrentEventGap(
  events: readonly ClockEventInput[],
  now: Date,
  locale: DisplayLocale = 'en'
): EventGap | null {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return null;

  const dayStartMs = getDayStart(now).getTime();
  let nextStartMs = Infinity;
  let prevEndMs = -Infinity;

  for (const event of events) {
    if (event.isAllDay) continue;
    const startMs = new Date(event.startDate).getTime();
    const endMs = new Date(event.endDate).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

    if (startMs <= nowMs && nowMs < endMs) {
      return null;
    }

    if (startMs > nowMs && startMs < nextStartMs) {
      nextStartMs = startMs;
    }

    if (endMs <= nowMs && endMs >= dayStartMs && endMs > prevEndMs) {
      prevEndMs = endMs;
    }
  }

  if (!Number.isFinite(nextStartMs)) return null;

  const hasPrevEnd = Number.isFinite(prevEndMs);
  const prevEnd = hasPrevEnd ? new Date(prevEndMs) : null;
  const nextStart = new Date(nextStartMs);
  const remainingMs = nextStartMs - nowMs;
  const remainingFraction =
    hasPrevEnd && prevEndMs < nextStartMs
      ? clamp((nextStartMs - nowMs) / (nextStartMs - prevEndMs), 0, 1)
      : 1;

  return {
    prevEnd,
    nextStart,
    remainingMs,
    remainingFraction,
    title: 'Now \u00b7 Free',
    subtitle: formatGapSubtitle(remainingMs, locale)
  };
}

/**
 * Find contiguous connected components of overlapping intervals among sorted agenda items.
 *
 * Touching endpoints (`a.endMs === b.startMs`) do not overlap (`a.startMs < b.endMs &&
 * b.startMs < a.endMs`). Returns `{ startIndex, endIndex }` (inclusive) for every component
 * spanning `>= 2` cards.
 */
export function findConcurrentGroups(
  items: readonly { startMs: number; endMs: number }[]
): ConcurrentGroup[] {
  if (items.length < 2) return [];

  const groups: ConcurrentGroup[] = [];
  let groupStart = -1;
  let groupMinStart = Infinity;
  let groupMaxEnd = -Infinity;

  const flush = (endIndex: number) => {
    if (groupStart !== -1 && endIndex > groupStart) {
      groups.push({ startIndex: groupStart, endIndex });
    }
  };

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (
      !Number.isFinite(item.startMs) ||
      !Number.isFinite(item.endMs) ||
      item.endMs <= item.startMs
    ) {
      flush(i - 1);
      groupStart = -1;
      groupMinStart = Infinity;
      groupMaxEnd = -Infinity;
      continue;
    }

    if (groupStart === -1) {
      groupStart = i;
      groupMinStart = item.startMs;
      groupMaxEnd = item.endMs;
      continue;
    }

    if (item.startMs < groupMaxEnd && groupMinStart < item.endMs) {
      if (item.startMs < groupMinStart) groupMinStart = item.startMs;
      if (item.endMs > groupMaxEnd) groupMaxEnd = item.endMs;
    } else {
      flush(i - 1);
      groupStart = i;
      groupMinStart = item.startMs;
      groupMaxEnd = item.endMs;
    }
  }

  flush(items.length - 1);
  return groups;
}
