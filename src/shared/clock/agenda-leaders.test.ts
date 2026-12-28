import { describe, expect, it } from 'vitest';
import {
  type AgendaLeaderCandidate,
  clearsTangentWindow,
  planAgendaLeaders,
  segmentIntersectsRect
} from './agenda-leaders';
import type { Rect } from './rect-edge';

describe('segmentIntersectsRect', () => {
  const box: Rect = { x: 100, y: 100, width: 80, height: 40 };

  it('detects diagonal segments crossing through the rect', () => {
    expect(segmentIntersectsRect({ x: 80, y: 80 }, { x: 200, y: 160 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 200, y: 80 }, { x: 80, y: 160 }, box)).toBe(true);
  });

  it('rejects diagonal segments whose bounding box overlaps the rect without touching it', () => {
    // Line passes above top-left corner (100, 100): at x=100, y = 70 < 100.
    expect(segmentIntersectsRect({ x: 80, y: 90 }, { x: 120, y: 50 }, box)).toBe(false);
    // Line passes below bottom-right corner (180, 140).
    expect(segmentIntersectsRect({ x: 160, y: 170 }, { x: 210, y: 120 }, box)).toBe(false);
  });

  it('handles axis-aligned horizontal and vertical segments', () => {
    expect(segmentIntersectsRect({ x: 50, y: 120 }, { x: 220, y: 120 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 50, y: 99 }, { x: 220, y: 99 }, box)).toBe(false);
    expect(segmentIntersectsRect({ x: 140, y: 50 }, { x: 140, y: 180 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 99, y: 50 }, { x: 99, y: 180 }, box)).toBe(false);
  });

  it('treats closed boundary grazing and containment as intersecting', () => {
    expect(segmentIntersectsRect({ x: 100, y: 80 }, { x: 100, y: 160 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 120, y: 120 }, { x: 140, y: 120 }, box)).toBe(true);
  });

  it('respects segment endpoints so rays pointing at the rect do not trigger early', () => {
    expect(segmentIntersectsRect({ x: 20, y: 120 }, { x: 95, y: 120 }, box)).toBe(false);
    expect(segmentIntersectsRect({ x: 185, y: 120 }, { x: 250, y: 120 }, box)).toBe(false);
  });

  it('expands the rect by margin when supplied', () => {
    expect(segmentIntersectsRect({ x: 98, y: 80 }, { x: 98, y: 160 }, box, 0)).toBe(false);
    expect(segmentIntersectsRect({ x: 98, y: 80 }, { x: 98, y: 160 }, box, 2)).toBe(true);
  });

  it('returns false for non-finite inputs or negative-dimension rects even with positive margin', () => {
    expect(segmentIntersectsRect({ x: NaN, y: 120 }, { x: 200, y: 120 }, box)).toBe(false);
    expect(segmentIntersectsRect({ x: 50, y: 120 }, { x: 200, y: 120 }, { ...box, width: -1 })).toBe(false);
    expect(segmentIntersectsRect({ x: 100, y: 120 }, { x: 110, y: 120 }, { x: 100, y: 100, width: -10, height: 40 }, 10)).toBe(false);
    expect(segmentIntersectsRect({ x: 100, y: 100 }, { x: 100, y: 110 }, { x: 100, y: 100, width: 40, height: -10 }, 10)).toBe(false);
  });

  it('handles zero-length degenerate segments (a === b) inside vs outside', () => {
    expect(segmentIntersectsRect({ x: 120, y: 120 }, { x: 120, y: 120 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 100, y: 100 }, { x: 100, y: 100 }, box)).toBe(true);
    expect(segmentIntersectsRect({ x: 50, y: 120 }, { x: 50, y: 120 }, box)).toBe(false);
  });
});

describe('clearsTangentWindow', () => {
  const center = { x: 300, y: 300 };

  it('accepts outward targets on the right side and rejects inward crossings', () => {
    // 3 o'clock anchor: outward normal is (+1, 0).
    const three = { x: 592, y: 300 };
    expect(clearsTangentWindow(three, { x: 844, y: 100 }, center)).toBe(true);
    expect(clearsTangentWindow(three, { x: 844, y: 500 }, center)).toBe(true);
    expect(clearsTangentWindow(three, { x: 592, y: 400 }, center)).toBe(true);
    expect(clearsTangentWindow(three, { x: 591, y: 300 }, center)).toBe(false);

    // 1 o'clock anchor (30°): outward normal is (+0.5, -sqrt(3)/2).
    const rad30 = (30 * Math.PI) / 180;
    const one = { x: 300 + 292 * Math.sin(rad30), y: 300 - 292 * Math.cos(rad30) };
    expect(clearsTangentWindow(one, { x: 844, y: 48 }, center)).toBe(true);
    expect(clearsTangentWindow(one, { x: 844, y: 500 }, center)).toBe(false);
  });

  it('works identically for the left agenda side', () => {
    // 9 o'clock anchor: outward normal is (-1, 0).
    const nine = { x: 8, y: 300 };
    expect(clearsTangentWindow(nine, { x: -244, y: 100 }, center)).toBe(true);
    expect(clearsTangentWindow(nine, { x: -244, y: 500 }, center)).toBe(true);
    expect(clearsTangentWindow(nine, { x: 844, y: 300 }, center)).toBe(false);

    // 11 o'clock anchor (330°): outward normal is (-0.5, -sqrt(3)/2).
    const rad330 = (330 * Math.PI) / 180;
    const eleven = { x: 300 + 292 * Math.sin(rad330), y: 300 - 292 * Math.cos(rad330) };
    expect(clearsTangentWindow(eleven, { x: -244, y: 48 }, center)).toBe(true);
    expect(clearsTangentWindow(eleven, { x: -244, y: 500 }, center)).toBe(false);
  });

  it('accepts zero-length target P === B and exact tangent boundary dot === 0', () => {
    const three = { x: 592, y: 300 };
    expect(clearsTangentWindow(three, three, center)).toBe(true);
    expect(clearsTangentWindow(three, { x: 592, y: 450 }, center)).toBe(true);
    // Exact 45° anchor (300 + 200, 300 - 200): tangent delta (50, 50) gives exact dot === 0.
    const fortyFive = { x: 500, y: 100 };
    expect(clearsTangentWindow(fortyFive, { x: 550, y: 150 }, center)).toBe(true);
    expect(clearsTangentWindow(fortyFive, { x: 550, y: 150.001 }, center)).toBe(false);
  });

  it('rejects degenerate center/anchor or non-finite inputs', () => {
    expect(clearsTangentWindow(center, { x: 800, y: 300 }, center)).toBe(false);
    expect(clearsTangentWindow({ x: 592, y: 300 }, { x: NaN, y: 300 }, center)).toBe(false);
  });
});

describe('planAgendaLeaders', () => {
  const center = { x: 300, y: 300 };

  it('promotes tangent-clearing candidates and leaves non-panel or tangent-blocked ones as floating labels', () => {
    const candidates: AgendaLeaderCandidate[] = [
      { id: 'right-ok', anchor: { x: 592, y: 300 }, target: { x: 844, y: 200 } },
      { id: 'opposite', anchor: { x: 8, y: 300 }, target: { x: 844, y: 300 } },
      { id: 'no-panel', anchor: { x: 550, y: 150 }, target: null }
    ];

    const plan = planAgendaLeaders({
      candidates,
      center,
      layoutKept: (keptIndices) => ({
        rects: keptIndices.map((idx) => ({
          x: idx === 1 ? 100 : 650,
          y: 130,
          width: 80,
          height: 40
        })),
        layout: keptIndices
      })
    });

    expect(plan.leaders.map((leader) => leader.id)).toEqual(['right-ok']);
    expect(plan.keptIndices).toEqual([1, 2]);
  });

  it('demotes candidates blocked by remaining floating labels and converges via fixed point', () => {
    // Round 1: c0 and c1 are tentatively discharged; only c2 (elapsed) is laid out.
    // c2 sits in c0's corridor -> c0 is demoted.
    // Round 2: c0 is now laid out as a floating label, which sits in c1's corridor -> c1 is demoted.
    // Round 3: all three are floating labels -> 0 leaders, 0 intersections, 0 orphans.
    const candidates: AgendaLeaderCandidate[] = [
      { id: 'c0', anchor: { x: 592, y: 200 }, target: { x: 844, y: 200 } },
      { id: 'c1', anchor: { x: 592, y: 320 }, target: { x: 844, y: 320 } },
      { id: 'c2-elapsed', anchor: { x: 592, y: 180 }, target: null }
    ];

    const rectFor = (index: number): Rect => {
      if (index === 2) return { x: 680, y: 180, width: 100, height: 40 }; // blocks c0
      if (index === 0) return { x: 680, y: 300, width: 100, height: 40 }; // blocks c1
      return { x: 680, y: 400, width: 100, height: 40 };
    };

    const plan = planAgendaLeaders({
      candidates,
      center,
      layoutKept: (keptIndices) => ({
        rects: keptIndices.map(rectFor),
        layout: keptIndices
      })
    });

    expect(plan.leaders).toEqual([]);
    expect(plan.keptIndices).toEqual([0, 1, 2]);
  });

  it('is independent of candidate input order', () => {
    const a: AgendaLeaderCandidate = { id: 'a', anchor: { x: 592, y: 200 }, target: { x: 844, y: 200 } };
    const b: AgendaLeaderCandidate = { id: 'b', anchor: { x: 592, y: 360 }, target: { x: 844, y: 360 } };
    const blocker: AgendaLeaderCandidate = { id: 'blk', anchor: { x: 592, y: 250 }, target: null };

    const rectById = (id: string): Rect => {
      if (id === 'blk') return { x: 660, y: 185, width: 100, height: 35 }; // blocks 'a'
      if (id === 'a') return { x: 660, y: 250, width: 100, height: 35 }; // does NOT block 'b'
      return { x: 660, y: 420, width: 100, height: 35 };
    };

    const run = (candidates: AgendaLeaderCandidate[]) =>
      planAgendaLeaders({
        candidates,
        center,
        layoutKept: (kept) => ({
          rects: kept.map((i) => rectById(candidates[i].id)),
          layout: null
        })
      });

    const forward = run([a, b, blocker]);
    const reversed = run([blocker, b, a]);

    expect(forward.leaders.map((l) => l.id)).toEqual(['b']);
    expect(reversed.leaders.map((l) => l.id)).toEqual(['b']);
    expect(forward.keptIndices.map((i) => [a, b, blocker][i].id).sort()).toEqual(['a', 'blk']);
    expect(reversed.keptIndices.map((i) => [blocker, b, a][i].id).sort()).toEqual(['a', 'blk']);
  });
});
