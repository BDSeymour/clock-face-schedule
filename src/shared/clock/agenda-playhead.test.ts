import { describe, expect, it } from 'vitest';
import {
  eventProgress,
  findConcurrentGroups,
  findCurrentEventGap,
  formatRemainingDuration
} from './agenda-playhead';
import type { ClockEventInput } from './types';

const BASE = new Date(2026, 7, 22, 9, 0, 0);
const INACTIVE = { isActive: false, remainingMs: 0, remainingFraction: 0 };

function atMinutes(offsetMinutes: number, offsetSeconds = 0): Date {
  return new Date(BASE.getTime() + offsetMinutes * 60_000 + offsetSeconds * 1000);
}

function event(
  id: string,
  startMinutes: number,
  endMinutes: number,
  isAllDay = false
): ClockEventInput {
  return {
    id,
    title: `Event ${id}`,
    startDate: atMinutes(startMinutes).toISOString(),
    endDate: atMinutes(endMinutes).toISOString(),
    isAllDay,
    fallbackColor: '#3b82f6'
  };
}

describe('formatRemainingDuration', () => {
  it('returns empty string for zero, negative, or non-finite values', () => {
    expect(formatRemainingDuration(0)).toBe('');
    expect(formatRemainingDuration(-1)).toBe('');
    expect(formatRemainingDuration(-60_000)).toBe('');
    expect(formatRemainingDuration(Number.NaN)).toBe('');
    expect(formatRemainingDuration(Number.POSITIVE_INFINITY)).toBe('');
    expect(formatRemainingDuration(Number.NEGATIVE_INFINITY)).toBe('');
  });

  it('never formats a running sub-minute remainder as 0m left', () => {
    expect(formatRemainingDuration(1)).toBe('<1m left');
    expect(formatRemainingDuration(10_000)).toBe('<1m left');
    expect(formatRemainingDuration(59_999)).toBe('<1m left');
  });

  it('formats minutes under an hour and hours cleanly', () => {
    expect(formatRemainingDuration(60_000)).toBe('1m left');
    expect(formatRemainingDuration(10 * 60_000)).toBe('10m left');
    expect(formatRemainingDuration(59 * 60_000 + 1)).toBe('1h left');
    expect(formatRemainingDuration(60 * 60_000)).toBe('1h left');
    expect(formatRemainingDuration(80 * 60_000)).toBe('1h 20m left');
    expect(formatRemainingDuration(120 * 60_000)).toBe('2h left');
  });

  it('formats localized Spanish and Mandarin remaining durations (#282 L5-A)', () => {
    expect(formatRemainingDuration(10_000, 'es')).toBe('Queda <1 min');
    expect(formatRemainingDuration(60_000, 'es')).toBe('Queda 1 min');
    expect(formatRemainingDuration(14 * 60_000, 'es')).toBe('Quedan 14 min');
    expect(formatRemainingDuration(60 * 60_000, 'es')).toBe('Queda 1 h');
    expect(formatRemainingDuration(75 * 60_000, 'es')).toBe('Quedan 1 h 15');
    expect(formatRemainingDuration(120 * 60_000, 'es')).toBe('Quedan 2 h');

    expect(formatRemainingDuration(10_000, 'zhHans')).toBe('剩<1分');
    expect(formatRemainingDuration(14 * 60_000, 'zhHans')).toBe('剩14分钟');
    expect(formatRemainingDuration(60 * 60_000, 'zhHans')).toBe('剩1小时');
    expect(formatRemainingDuration(75 * 60_000, 'zhHans')).toBe('剩1小时15分');
  });
});

describe('eventProgress', () => {
  const start = atMinutes(0); // 09:00
  const end = atMinutes(60); // 10:00

  it('reports future events as inactive with remainingFraction = 1', () => {
    const progress = eventProgress(start.toISOString(), end.toISOString(), atMinutes(-15));
    expect(progress).toEqual({
      isActive: false,
      remainingMs: 60 * 60_000,
      remainingFraction: 1
    });
  });

  it('reports active events at start inclusive and strictly before end', () => {
    expect(eventProgress(start, end, start)).toEqual({
      isActive: true,
      remainingMs: 60 * 60_000,
      remainingFraction: 1
    });

    const quarter = eventProgress(start, end, atMinutes(45));
    expect(quarter.isActive).toBe(true);
    expect(quarter.remainingMs).toBe(15 * 60_000);
    expect(quarter.remainingFraction).toBeCloseTo(0.25, 6);
  });

  it('reports elapsed events at or past end as inactive with remainingFraction = 0', () => {
    expect(eventProgress(start, end, end)).toEqual(INACTIVE);
    expect(eventProgress(start, end, atMinutes(90))).toEqual(INACTIVE);
  });

  it('handles non-finite or zero/negative-span events safely', () => {
    expect(eventProgress(start, start, start)).toEqual(INACTIVE);
    expect(eventProgress('not-a-date', end, start)).toEqual(INACTIVE);
  });
});

describe('findCurrentEventGap', () => {
  it('returns null when any timed event is currently active', () => {
    const events = [event('a', -15, 15), event('b', 30, 60)];
    expect(findCurrentEventGap(events, BASE)).toBeNull();
  });

  it('returns null when there are no upcoming timed events', () => {
    const events = [event('past', -60, -10), event('all-day', 0, 1440, true)];
    expect(findCurrentEventGap(events, BASE)).toBeNull();
  });

  it('ignores all-day events when checking active state and anchoring gap edges', () => {
    const events = [
      event('all-day', -60, 1440, true),
      event('prev', -30, -15),
      event('next', 15, 45)
    ];
    const gap = findCurrentEventGap(events, BASE);
    expect(gap).not.toBeNull();
    expect(gap?.prevEnd?.getTime()).toBe(atMinutes(-15).getTime());
    expect(gap?.nextStart.getTime()).toBe(atMinutes(15).getTime());
    expect(gap?.remainingMs).toBe(15 * 60_000);
    expect(gap?.remainingFraction).toBeCloseTo(0.5, 6);
    expect(gap?.title).toBe('Now \u00b7 Free');
    expect(gap?.subtitle).toBe('15 min until next');
  });

  it('anchors remainingFraction to 1 when no ended event exists on the same calendar day', () => {
    const events = [event('yesterday', -660, -570), event('next', 20, 50)];

    const gap = findCurrentEventGap(events, BASE);
    expect(gap).not.toBeNull();
    expect(gap?.prevEnd).toBeNull();
    expect(gap?.remainingFraction).toBe(1);
    expect(gap?.subtitle).toBe('20 min until next');
  });

  it('formats sub-minute gaps cleanly and matches ceiling-minute rounding', () => {
    const events = [
      { ...event('prev', -30, 0), endDate: atMinutes(0, -30).toISOString() },
      { ...event('next', 0, 30), startDate: atMinutes(0, 30).toISOString() }
    ];

    const gap = findCurrentEventGap(events, BASE);
    expect(gap).not.toBeNull();
    expect(gap?.remainingMs).toBe(30_000);
    expect(gap?.remainingFraction).toBeCloseTo(0.5, 6);
    expect(gap?.subtitle).toBe('<1 min until next');

    const ceilingGap = findCurrentEventGap(
      [{ ...event('next-ceil', 1, 30), startDate: atMinutes(1, 29).toISOString() }],
      BASE
    );
    expect(ceilingGap?.subtitle).toBe('2 min until next');
  });

  it('picks the latest ended event today and earliest upcoming event', () => {
    const events = [
      event('older', -120, -90),
      event('latest-prev', -60, -20),
      event('later-next', 60, 90),
      event('earliest-next', 10, 40)
    ];
    const gap = findCurrentEventGap(events, BASE);
    expect(gap?.prevEnd?.getTime()).toBe(atMinutes(-20).getTime());
    expect(gap?.nextStart.getTime()).toBe(atMinutes(10).getTime());
    expect(gap?.remainingFraction).toBeCloseTo(10 / 30, 6);
    expect(gap?.subtitle).toBe('10 min until next');
  });
});

describe('findConcurrentGroups', () => {
  it('returns empty for zero, one, or non-overlapping/touching intervals', () => {
    expect(findConcurrentGroups([])).toEqual([]);
    expect(findConcurrentGroups([{ startMs: 0, endMs: 100 }])).toEqual([]);
    expect(
      findConcurrentGroups([
        { startMs: 0, endMs: 100 },
        { startMs: 100, endMs: 200 },
        { startMs: 200, endMs: 300 }
      ])
    ).toEqual([]);
  });

  it('groups transitive overlap clusters and keeps separate clusters distinct', () => {
    const groups = findConcurrentGroups([
      { startMs: 100, endMs: 200 }, // 0: bridges 1 and 2
      { startMs: 120, endMs: 140 }, // 1: nested inside 0
      { startMs: 160, endMs: 240 }, // 2: overlaps 0 even though after 1
      { startMs: 240, endMs: 300 }, // 3: touches 2 -> solo, not grouped
      { startMs: 310, endMs: 400 }, // 4: overlaps 5
      { startMs: 350, endMs: 420 } // 5
    ]);

    expect(groups).toEqual([
      { startIndex: 0, endIndex: 2 },
      { startIndex: 4, endIndex: 5 }
    ]);
  });

  it('handles zero-length or non-finite intervals cleanly', () => {
    expect(
      findConcurrentGroups([
        { startMs: 100, endMs: 200 },
        { startMs: 100, endMs: 100 },
        { startMs: 150, endMs: 220 }
      ])
    ).toEqual([]);

    expect(
      findConcurrentGroups([
        { startMs: 100, endMs: 200 },
        { startMs: 150, endMs: 150 }
      ])
    ).toEqual([]);

    expect(
      findConcurrentGroups([
        { startMs: 100, endMs: 200 },
        { startMs: 150, endMs: 150 },
        { startMs: 160, endMs: 220 }
      ])
    ).toEqual([]);

    expect(
      findConcurrentGroups([
        { startMs: 100, endMs: 200 },
        { startMs: 150, endMs: 250 },
        { startMs: Number.NaN, endMs: 300 },
        { startMs: 260, endMs: 320 },
        { startMs: 280, endMs: 340 }
      ])
    ).toEqual([
      { startIndex: 0, endIndex: 1 },
      { startIndex: 3, endIndex: 4 }
    ]);
  });
});
