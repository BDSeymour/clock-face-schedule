import { describe, expect, it } from 'vitest';
import {
  ALL_DAY_FONT_SIZE,
  ALL_DAY_PILL_GAP,
  ALL_DAY_PILL_HEIGHT,
  ALL_DAY_PILL_PADDING,
  ALL_DAY_PILL_STROKE,
  allDayEntries,
  planAllDayBand
} from './all-day';
import { SWATCH_RESERVE } from './card-swatch';
import { visualWidth } from './emoji';
import { charBudget } from './pack-lines';
import { PANEL_NARROW_WIDTH_UNITS, PANEL_WIDE_WIDTH_UNITS } from './panel-layout';
import type { ClockEventInput } from './types';

const NOW = new Date(2026, 7, 22, 9, 30, 0);

function dayAt(dayOffset: number, hour = 0): string {
  return new Date(2026, 7, 22 + dayOffset, hour, 0, 0).toISOString();
}

function allDayEvent(
  id: string,
  title: string,
  startDayOffset = 0,
  endDayOffset = 1,
  fallbackColor = '#3b82f6'
): ClockEventInput {
  return {
    id,
    title,
    startDate: dayAt(startDayOffset),
    endDate: dayAt(endDayOffset),
    isAllDay: true,
    fallbackColor
  };
}

describe('allDayEntries', () => {
  it('filters to all-day events overlapping today and ignores timed events', () => {
    const timed: ClockEventInput = {
      id: 'timed-1',
      title: '🔵 Math',
      startDate: dayAt(0, 9),
      endDate: dayAt(0, 10),
      isAllDay: false,
      fallbackColor: '#3b82f6'
    };
    const yesterday = allDayEvent('prev', 'Yesterday', -1, 0);
    const tomorrow = allDayEvent('next', 'Tomorrow', 1, 2);
    const today = allDayEvent('today', '🟣 🏫 Spirit Day', 0, 1);
    const multiDay = allDayEvent('multi', '🟢 Book Fair', -1, 2);

    const result = allDayEntries([timed, tomorrow, today, yesterday, multiDay], NOW);

    expect(result).toEqual([
      { id: 'multi', title: '🟢 Book Fair'.slice(3), color: '#22C55E' },
      { id: 'today', title: '🏫 Spirit Day', color: '#A855F7' }
    ]);
  });

  it('sorts deterministically by startDate then id', () => {
    const b = allDayEvent('b', '🔴 Event B');
    const a = allDayEvent('a', '🔵 Event A');
    const earlier = allDayEvent('z', '🟡 Multi-day', -1, 2);

    expect(allDayEntries([b, a, earlier], NOW).map((e) => e.id)).toEqual(['z', 'a', 'b']);
  });

  it('drops events with invalid, zero-length, or inverted timestamps cleanly', () => {
    const bad: ClockEventInput = {
      id: 'bad',
      title: 'Broken',
      startDate: 'not-a-date',
      endDate: dayAt(1),
      isAllDay: true,
      fallbackColor: '#3b82f6'
    };
    const zeroLen = allDayEvent('zero', 'Zero', 0, 0);
    const inverted = allDayEvent('inv', 'Inverted', 1, 0);
    expect(allDayEntries([bad, zeroLen, inverted], NOW)).toEqual([]);
  });
});

describe('planAllDayBand', () => {
  it('spends zero vertical space when there are no all-day events', () => {
    expect(planAllDayBand([], { width: PANEL_NARROW_WIDTH_UNITS })).toEqual({
      pills: [],
      overflowCount: 0,
      overflowBadge: null,
      bandHeight: 0
    });
  });

  it.each([
    ['narrow', PANEL_NARROW_WIDTH_UNITS],
    ['wide', PANEL_WIDE_WIDTH_UNITS]
  ] as const)('lays out 1 full-width pill within ~32u height in %s mode', (_mode, width) => {
    const plan = planAllDayBand(
      [{ id: 'allday-1', title: '🏫 Spirit Day', color: '#A855F7' }],
      { width }
    );

    expect(plan.overflowCount).toBe(0);
    expect(plan.overflowBadge).toBeNull();
    expect(plan.bandHeight).toBeGreaterThanOrEqual(30);
    expect(plan.bandHeight).toBeLessThanOrEqual(32);
    expect(plan.pills).toHaveLength(1);

    const [pill] = plan.pills;
    expect(pill.x).toBe(ALL_DAY_PILL_STROKE / 2);
    expect(pill.y).toBe(ALL_DAY_PILL_STROKE / 2);
    expect(pill.width).toBe(width - ALL_DAY_PILL_STROKE);
    expect(pill.height).toBe(ALL_DAY_PILL_HEIGHT);
    expect(pill.text).toBe('🏫 Spirit Day');
    expect(pill.didOverflow).toBe(false);
  });

  it.each([
    ['narrow', PANEL_NARROW_WIDTH_UNITS],
    ['wide', PANEL_WIDE_WIDTH_UNITS]
  ] as const)('lays out 2 equal-width pills side-by-side within ~32u height in %s mode', (_mode, width) => {
    const plan = planAllDayBand(
      [
        { id: 'a', title: '🏫 Spirit Day', color: '#A855F7' },
        { id: 'b', title: '📚 Book Fair', color: '#22C55E' }
      ],
      { width }
    );

    expect(plan.overflowCount).toBe(0);
    expect(plan.overflowBadge).toBeNull();
    expect(plan.bandHeight).toBeLessThanOrEqual(32);
    expect(plan.pills).toHaveLength(2);

    const [left, right] = plan.pills;
    expect(left.width).toBe(right.width);
    expect(left.y).toBe(right.y);
    expect(right.x - (left.x + left.width)).toBeCloseTo(ALL_DAY_PILL_GAP, 4);
    expect(right.x + right.width + ALL_DAY_PILL_STROKE / 2).toBeCloseTo(width, 4);

    for (const pill of plan.pills) {
      const budget = charBudget(
        pill.width - SWATCH_RESERVE - ALL_DAY_PILL_PADDING.x * 2,
        ALL_DAY_FONT_SIZE
      );
      expect(visualWidth(pill.text)).toBeLessThanOrEqual(budget);
    }
  });

  it.each([
    ['narrow', PANEL_NARROW_WIDTH_UNITS],
    ['wide', PANEL_WIDE_WIDTH_UNITS]
  ] as const)('collapses > 2 events into 1 pill + "+N more" badge without growing height in %s mode', (_mode, width) => {
    const entries = [
      { id: '1', title: '🏫 Spirit Day', color: '#A855F7' },
      { id: '2', title: '📚 Book Fair', color: '#22C55E' },
      { id: '3', title: '🧪 Science Assembly', color: '#3B82F6' },
      { id: '4', title: '🎨 Art Exhibition', color: '#F97316' }
    ];
    const plan = planAllDayBand(entries, { width });

    expect(plan.overflowCount).toBe(3);
    expect(plan.pills).toHaveLength(1);
    expect(plan.overflowBadge).not.toBeNull();
    expect(plan.overflowBadge?.text).toBe('+3 more');
    expect(plan.bandHeight).toBeLessThanOrEqual(32);

    const [pill] = plan.pills;
    const badge = plan.overflowBadge!;
    expect(badge.x - (pill.x + pill.width)).toBeCloseTo(ALL_DAY_PILL_GAP, 4);
    expect(badge.x + badge.width + ALL_DAY_PILL_STROKE / 2).toBeCloseTo(width, 4);
    expect(badge.height).toBe(ALL_DAY_PILL_HEIGHT);
  });

  it('ellipsizes overflowing pill titles via packLines so text never exceeds pill text budget', () => {
    const plan = planAllDayBand(
      [
        {
          id: 'long',
          title: '🏫 Whole School Parent Teacher Curriculum Celebration Day',
          color: '#A855F7'
        }
      ],
      { width: PANEL_NARROW_WIDTH_UNITS }
    );

    const [pill] = plan.pills;
    const budget = charBudget(
      pill.width - SWATCH_RESERVE - ALL_DAY_PILL_PADDING.x * 2,
      ALL_DAY_FONT_SIZE
    );
    expect(pill.didOverflow).toBe(true);
    expect(pill.text.endsWith('...') || pill.text.endsWith('…')).toBe(true);
    expect(visualWidth(pill.text)).toBeLessThanOrEqual(budget);
  });

  it('counts all entries in overflow badge when an ultra-narrow width leaves no room for a pill', () => {
    const entries = [
      { id: '1', title: 'Spirit Day', color: '#A855F7' },
      { id: '2', title: 'Book Fair', color: '#22C55E' },
      { id: '3', title: 'Science', color: '#3B82F6' }
    ];
    const plan = planAllDayBand(entries, { width: 70 });

    expect(plan.pills).toEqual([]);
    expect(plan.overflowCount).toBe(3);
    expect(plan.overflowBadge?.text).toBe('+3 more');
    expect(plan.overflowBadge?.width).toBeLessThanOrEqual(70 - ALL_DAY_PILL_STROKE);
  });
});
