/**
 * Pure leader geometry and fixed-point corridor guard for agenda-named overflowing arcs
 * (#172, #217, Decision #4 Wave 2).
 *
 * Replaces the silent collision-drop (`labelsDischargedByPanel`) with visible cross-panel leader
 * lines wherever a straight segment `B -> P` clears both:
 * 1. The sliding tangent half-plane at the arc's outer anchor `B` (`(P - B) · n̂ >= 0`), so no
 *    leader cuts back across the arc band or clock face.
 * 2. Every remaining floating label's final rendered rect (`segmentIntersectsRect`), including
 *    elapsed or `#7+` non-agenda cards sitting in the corridor between dial and panel.
 *
 * Pure arithmetic — no DOM or host types, so `src/shared/` compiles without the DOM lib (ADR 0003)
 * and tree-shakes cleanly out of the server bundle (`build/Code.gs`).
 */
import type { Rect } from './rect-edge';

/** 2D point in `#dial` viewBox coordinates. */
export interface Point {
  x: number;
  y: number;
}

/**
 * Exact Liang-Barsky / slab intersection test between closed segment `a -> b` and axis-aligned
 * rectangle `rect` expanded on all sides by `margin` (default `0`).
 */
export function segmentIntersectsRect(
  a: Point,
  b: Point,
  rect: Rect,
  margin = 0
): boolean {
  if (
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    !Number.isFinite(margin)
  ) {
    return false;
  }

  const minX = rect.x - margin;
  const maxX = rect.x + rect.width + margin;
  const minY = rect.y - margin;
  const maxY = rect.y + rect.height + margin;
  if (maxX < minX || maxY < minY) return false;

  let tMin = 0;
  let tMax = 1;

  const dx = b.x - a.x;
  if (dx === 0) {
    if (a.x < minX || a.x > maxX) return false;
  } else {
    const invDx = 1 / dx;
    let t1 = (minX - a.x) * invDx;
    let t2 = (maxX - a.x) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  const dy = b.y - a.y;
  if (dy === 0) {
    if (a.y < minY || a.y > maxY) return false;
  } else {
    const invDy = 1 / dy;
    let t1 = (minY - a.y) * invDy;
    let t2 = (maxY - a.y) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return true;
}

/**
 * Whether leader segment `anchor -> target` stays on or outside the tangent half-plane at
 * `anchor` on the circle centred at `center`:
 * `(P - B) · n̂ >= 0`, where `n̂ = (B - C) / |B - C|`.
 *
 * Works identically for both `'right'` and `'left'` agenda sides.
 */
export function clearsTangentWindow(
  anchor: Point,
  target: Point,
  center: Point
): boolean {
  if (
    !Number.isFinite(anchor.x) ||
    !Number.isFinite(anchor.y) ||
    !Number.isFinite(target.x) ||
    !Number.isFinite(target.y) ||
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y)
  ) {
    return false;
  }

  const rx = anchor.x - center.x;
  const ry = anchor.y - center.y;
  const radius = Math.hypot(rx, ry);
  if (!(radius > 0)) return false;

  const nx = rx / radius;
  const ny = ry / radius;
  const dot = (target.x - anchor.x) * nx + (target.y - anchor.y) * ny;
  return dot >= 0;
}

/** One overflowing arc considered for an agenda leader. */
export interface AgendaLeaderCandidate {
  id: string;
  anchor: Point;
  /** Target point on the agenda card's clock-facing border in dial coordinates, or `null`. */
  target: Point | null;
}

/** An overflowing arc promoted to a clean agenda leader line. */
export interface AgendaLeaderAssignment {
  /** Index into the input `candidates` array. */
  index: number;
  id: string;
  anchor: Point;
  target: Point;
}

export interface AgendaLeaderLayoutResult<TLayout> {
  rects: readonly Rect[];
  layout: TLayout;
}

export interface PlanAgendaLeadersParams<TLayout> {
  candidates: readonly AgendaLeaderCandidate[];
  center: Point;
  /** Lay out floating labels for `keptIndices` and return their final rendered rects. */
  layoutKept: (keptIndices: number[]) => AgendaLeaderLayoutResult<TLayout>;
  corridorMargin?: number;
}

export interface AgendaLeaderPlan<TLayout> {
  leaders: AgendaLeaderAssignment[];
  keptIndices: number[];
  layout: TLayout;
}

/**
 * Deterministic fixed-point partition of overflowing arcs into clean agenda leaders vs kept
 * floating labels (#172, #217, Decision #4).
 *
 * Starts with all tangent-clearing panel-backed candidates tentatively discharged, lays out the
 * remaining floating labels, and simultaneously demotes all candidates whose leader segment
 * `B -> P` intersects any remaining floating label's final rect. Repeats until fixed point:
 * monotone shrinking of the discharged set guarantees finite termination in <= N steps with zero
 * order dependence and zero orphan suppressions.
 */
export function planAgendaLeaders<TLayout>({
  candidates,
  center,
  layoutKept,
  corridorMargin = 0
}: PlanAgendaLeadersParams<TLayout>): AgendaLeaderPlan<TLayout> {
  const discharged = new Set<number>();

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (
      candidate.target !== null &&
      clearsTangentWindow(candidate.anchor, candidate.target, center)
    ) {
      discharged.add(i);
    }
  }

  for (let step = 0; step <= candidates.length; step += 1) {
    const keptIndices: number[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      if (!discharged.has(i)) keptIndices.push(i);
    }

    const { rects, layout } = layoutKept(keptIndices);
    const blocked: number[] = [];

    discharged.forEach((index) => {
      const candidate = candidates[index];
      const target = candidate.target;
      if (target === null) {
        blocked.push(index);
        return;
      }
      for (let r = 0; r < rects.length; r += 1) {
        if (segmentIntersectsRect(candidate.anchor, target, rects[r], corridorMargin)) {
          blocked.push(index);
          break;
        }
      }
    });

    if (blocked.length === 0) {
      const leaders: AgendaLeaderAssignment[] = [];
      for (let i = 0; i < candidates.length; i += 1) {
        if (!discharged.has(i)) continue;
        const candidate = candidates[i];
        if (candidate.target !== null) {
          leaders.push({
            index: i,
            id: candidate.id,
            anchor: candidate.anchor,
            target: candidate.target
          });
        }
      }
      return { leaders, keptIndices, layout };
    }

    for (let b = 0; b < blocked.length; b += 1) {
      discharged.delete(blocked[b]);
    }
  }

  const allIndices = candidates.map((_c, index) => index);
  return { leaders: [], keptIndices: allIndices, layout: layoutKept(allIndices).layout };
}
