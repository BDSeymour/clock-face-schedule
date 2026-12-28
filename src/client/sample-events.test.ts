import { describe, expect, it } from "vitest";

import {
  type ClockEventInput,
  type DialScale,
  ONE_HOUR_SCALE,
  TWELVE_HOUR_SCALE,
  allDayEntries,
  angleForTime,
  assignRings,
  computeDrainFraction,
  dialOrigin,
  dialWindow,
  eventsToClockEvents,
  filterEventsForPeriod,
  getRollingWindow,
  hasEventInProgress,
} from "../shared/clock";
import {
  ARC_BAND_RATIO,
  DIAL_VIEWBOX_SIZE,
  EDGE_MARGIN,
  maxRingsForBand,
} from "./render/analog-clock";
import {
  FIXTURE_PERIOD_MINUTES,
  ONE_HOUR_FIXTURE,
  TWELVE_HOUR_FIXTURE,
  UNIFIED_FIXTURE,
  demoFixture,
  fixtureCopyIndices,
  recurringSampleEvents,
  sampleAllDayEvents,
  sampleEvents,
} from "./sample-events";

const MINUTE_MS = 60 * 1000;

/** An arbitrary anchor with a whole hour on it; the fixture's offsets are pure ms arithmetic. */
const ANCHOR = new Date(2026, 7, 18, 4, 0, 0, 0);

/** What the demo actually draws: the rolling window whose start is the anchor. */
function windowAtPhase(phaseMinutes: number): { windowStart: Date; windowEnd: Date } {
  // The anchor is `now - 3h`, so a phase of `t` minutes past load puts `now` at anchor + 3h + t.
  return getRollingWindow(new Date(ANCHOR.getTime() + (180 + phaseMinutes) * MINUTE_MS));
}

/**
 * The real filter, not a local re-implementation of it. `fixtureCopyIndices` claims to match this
 * predicate's strictness at the seam, so a copy of it here could keep agreeing with the code after
 * the predicate itself had moved.
 */
function inWindow(
  events: ClockEventInput[],
  { windowStart, windowEnd }: { windowStart: Date; windowEnd: Date }
): ClockEventInput[] {
  return filterEventsForPeriod(events, windowStart, windowEnd);
}

function offsetMinutes(iso: string): number {
  return (new Date(iso).getTime() - ANCHOR.getTime()) / MINUTE_MS;
}

/**
 * The deepest cluster the dial would open, measured the way `analog-clock.ts` measures it: through
 * the window clamp and the true angles, not from raw timestamps. `clusterDepth` is what the band
 * is divided by, so it is the number that decides whether an arc is too thin to read.
 */
function peakClusterDepth(
  events: ClockEventInput[],
  view: { windowStart: Date; windowEnd: Date },
  scale: DialScale = TWELVE_HOUR_SCALE
): number {
  // Reads the window's own start as the angle origin *and* as the rebase origin, exactly as
  // `analog-clock.ts` does. Letting `assignRings` default to 0 here would measure a stacking the
  // dial does not draw — that default silently mis-sorts any window reaching past 360°, which is
  // every 1-hour window that wraps (#34).
  const origin = dialOrigin(view.windowStart, scale);
  const resolved = eventsToClockEvents(
    filterEventsForPeriod(events, view.windowStart, view.windowEnd),
    origin,
    view.windowStart,
    view.windowEnd,
    scale.periodMinutes
  );
  const rings = assignRings(
    resolved.map((event) => ({
      id: event.id,
      startAngle: event.trueStartAngle,
      endAngle: event.trueEndAngle,
    })),
    angleForTime(view.windowStart, origin, scale.periodMinutes)
  );
  return Math.max(0, ...[...rings.values()].map((assignment) => assignment.clusterDepth));
}

/**
 * The depth the fixture is authored to — a four-deep cluster, as many rings as `maxRings` opens
 * (see `sample-events.ts`). Measured rather than restated so deepening the fixture cannot leave the
 * bound below it.
 */
const AUTHORED_CLUSTER_DEPTH = peakClusterDepth(sampleEvents(ANCHOR), windowAtPhase(0));

/**
 * The longest stretch inside one copy of the 12-hour fixture with nothing running — 55 minutes,
 * the deliberate empty span between `"d" 🟡 🍽️ Lunch` and `"j" 🔵 Yoga`.
 *
 * Derived rather than written down, for the same reason `AUTHORED_CLUSTER_DEPTH` is: a literal 55
 * would go on passing after the gap it was measured from had moved, which is how a hard-coded 3
 * outlived the three-deep cluster. Copies abut exactly (`FIXTURE_PERIOD_MINUTES` is the fixture's
 * own span), so a seam adds no gap of its own and the largest internal one bounds the tiling too.
 */
const LARGEST_INTERNAL_GAP_MINUTES = (() => {
  const spans = sampleEvents(ANCHOR)
    .map((event) => ({ start: offsetMinutes(event.startDate), end: offsetMinutes(event.endDate) }))
    .sort((left, right) => left.start - right.start);

  let covered = spans[0].end;
  let largest = 0;
  for (const span of spans.slice(1)) {
    largest = Math.max(largest, span.start - covered);
    covered = Math.max(covered, span.end);
  }
  return largest;
})();

/**
 * The one bound in this file that is *not* derived from the fixture, and the reason #209 asked for
 * it.
 *
 * `AUTHORED_CLUSTER_DEPTH` and the 1-hour fixture's `AUTHORED_DEPTH` are measured off the fixtures
 * themselves, deliberately — a literal 3 outlived the three-deep cluster it was written for. The
 * cost is that both move when the fixture does, so nothing noticed if a fixture were deepened past
 * what the band can divide: `analog-clock.ts` takes `min(clusterDepth, maxRings)`, so a fifth
 * concurrent event is not dropped and does not throw. It is folded onto the innermost ring and
 * drawn at radii identical to its neighbour's — one arc on top of another, silently, which is the
 * defect this file's other assertions are all shaped around.
 *
 * The band is built from the renderer's own exported constants rather than restated, on the
 * precedent `agenda-panel.test.ts` and `event-arc.test.ts` set: a local copy of 75.92 would stay
 * green while the dial divided something else.
 */
describe("the fixtures against the cap the dial actually applies", () => {
  const DIAL_BAND = (DIAL_VIEWBOX_SIZE / 2 - EDGE_MARGIN) * ARC_BAND_RATIO;

  /** The 1-hour window at load (`now = anchor + 3h`, `[+2:55, +3:50)`). */
  const oneHourView = dialWindow(
    new Date(ANCHOR.getTime() + 180 * MINUTE_MS),
    ONE_HOUR_SCALE
  );

  it("keeps the 12-hour fixture at the deepest stack the band can carry, and no deeper", () => {
    // Equality rather than a bound in one direction: the fixture is authored to reach `maxRings`
    // exactly (`sample-events.ts`), so a shallower fixture stops exercising the geometry #67 added
    // and a deeper one starts hiding an arc.
    expect(AUTHORED_CLUSTER_DEPTH).toBe(maxRingsForBand(DIAL_BAND));
  });

  it("keeps the unified fixture on the 1-hour scale inside the ring cap too", () => {
    expect(peakClusterDepth(sampleEvents(ANCHOR), oneHourView, ONE_HOUR_SCALE)).toBeLessThanOrEqual(
      maxRingsForBand(DIAL_BAND)
    );
    // At +2:00 (where the 4-deep cluster lands inside the 1h window), peak depth still hits
    // exactly `maxRings` without exceeding it.
    const clusterView = dialWindow(new Date(ANCHOR.getTime() + 120 * MINUTE_MS), ONE_HOUR_SCALE);
    expect(peakClusterDepth(sampleEvents(ANCHOR), clusterView, ONE_HOUR_SCALE)).toBeLessThanOrEqual(
      maxRingsForBand(DIAL_BAND)
    );
  });

  it("names 🟡 Tidy Up's real overlaps", () => {
    // Asserted from the fixture's own timestamps so moving either event has to come back through
    // here — the comment beside them is the copy nothing checks.
    const events = sampleEvents(ANCHOR);
    const tidyUp = events.find((event) => event.id === "n")!;
    const start = offsetMinutes(tidyUp.startDate);
    const end = offsetMinutes(tidyUp.endDate);

    const clashes = events
      .filter(
        (event) =>
          event.id !== "n" && offsetMinutes(event.startDate) < end && offsetMinutes(event.endDate) > start
      )
      .map((event) => event.id);

    expect(clashes.sort()).toEqual(["b", "k"]);
  });
});

describe("FIXTURE_PERIOD_MINUTES", () => {
  it("is the fixture's own span, so consecutive copies abut exactly", () => {
    const base = sampleEvents(ANCHOR);
    const firstStart = Math.min(...base.map((event) => offsetMinutes(event.startDate)));
    const lastEnd = Math.max(...base.map((event) => offsetMinutes(event.endDate)));

    expect(FIXTURE_PERIOD_MINUTES).toBe(lastEnd - firstStart);
    // A period of zero would make the copy-index loop run from -Infinity, hanging the browser.
    expect(FIXTURE_PERIOD_MINUTES).toBeGreaterThan(0);
  });
});

describe("recurringSampleEvents", () => {
  it("abuts consecutive copies exactly — no gap, and no overlap", () => {
    // The load-bearing property, and the one the period is chosen for. Asserted on generated copies
    // rather than on the period's formula, which would only restate the implementation: at P = 800
    // every other test in this file still passes while each seam overlaps by 45 minutes.
    // Mid-seam, where both copies are emitted — a phase where one has already left says nothing
    // about how the two meet.
    const view = windowAtPhase(400);
    const events = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view);
    const copy = (suffix: string) =>
      events.filter(
        (event) =>
          !event.isAllDay &&
          (suffix === "" ? !event.id.includes("@") : event.id.endsWith(suffix))
      );

    const lastEndOfFirst = Math.max(...copy("").map((event) => offsetMinutes(event.endDate)));
    const firstStartOfNext = Math.min(...copy("@1").map((event) => offsetMinutes(event.startDate)));

    expect(copy("").length).toBeGreaterThan(0);
    expect(firstStartOfNext).toBe(lastEndOfFirst);
  });

  it("draws exactly what a single copy drew at load, with the same ids", () => {
    // The whole point: every screenshot this repo has judged the fixture by is still valid. A
    // period other than the fixture's own span would pull a neighbouring copy into this window.
    const view = windowAtPhase(0);

    expect(inWindow(recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view), view)).toEqual(
      inWindow(sampleEvents(ANCHOR), view)
    );
  });

  it("keeps the window populated a day after load, where a single copy has emptied it", () => {
    // #62: the rolling window walks off a fixture pinned to load-time timestamps.
    const view = windowAtPhase(24 * 60);

    expect(inWindow(sampleEvents(ANCHOR), view)).toHaveLength(0);
    expect(inWindow(recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view), view).length).toBeGreaterThan(5);
  });

  // Nine distinct pictures: no two of these phases are equal modulo the period, so none of them
  // repeats another's dial. 135 and 794 are the first and last minute of the two-copy regime.
  it.each([0, 135, 270, 330, 500, 660, 794, 1000, 1500])(
    "fills the window at phase %i, and never past the depth the fixture was designed for",
    (phase) => {
      const view = windowAtPhase(phase);
      const events = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view);

      expect(inWindow(events, view).length).toBeGreaterThanOrEqual(10);
      // Measured against the authored cluster rather than a literal: a seam that overlapped would
      // open a ring past it, thinning every arc in that cluster — the defect #70 is about, arrived
      // at by accident. Deriving the bound is what keeps it honest when the fixture is deepened,
      // which is how a hard-coded 3 outlived the three-deep cluster it was written for.
      expect(peakClusterDepth(events, view)).toBeLessThanOrEqual(AUTHORED_CLUSTER_DEPTH);
    }
  );

  /**
   * The guard #76 was missing, and the reason it went unnoticed for three days: the *1-hour*
   * fixture has this assertion, written citing #76, and the 12-hour fixture — the one the default
   * preview draws — had none. So the drain being in the default picture rested on one source
   * comment, and moving `"n"`'s end back fourteen minutes takes it out again. That is the mechanism
   * by which #71's masks drained nothing through both #28 and #27.
   *
   * **Asserted through `computeDrainFraction`, which is what actually decides a drain.** #150 used
   * `hasEventInProgress` and justified it as "the function the renderer draws a drain with"; that
   * was wrong (`analog-clock.ts` uses it for the rebuild *cadence*), and the two disagree on
   * exactly the boundary this fixture keeps landing on — `hasEventInProgress` is inclusive at the
   * start, `computeDrainFraction` is strict. An event beginning exactly at `now` satisfies the
   * former and draws no drain, so the weaker assertion is green in the one state its own title
   * rules out (#153). Both are checked here: the cadence must keep ticking *and* something must
   * actually drain.
   *
   * Measured on the fixture as it stands, at load: 16 arcs drawn, 5 elapsed, 1 draining.
   */
  it("has an arc draining at load, so an unpinned look sees one", () => {
    const view = windowAtPhase(0);
    const now = new Date(ANCHOR.getTime() + 180 * MINUTE_MS);
    const drawn = inWindow(recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view), view);

    // Angles rather than timestamps, because that is what the renderer feeds the drain: an event
    // clamped to the window's edge has a true angle the raw times do not show.
    const origin = dialOrigin(view.windowStart, TWELVE_HOUR_SCALE);
    const resolved = eventsToClockEvents(
      drawn,
      origin,
      view.windowStart,
      view.windowEnd,
      TWELVE_HOUR_SCALE.periodMinutes
    );
    const nowAngle = angleForTime(now, origin, TWELVE_HOUR_SCALE.periodMinutes);
    const draining = resolved.filter(
      (event) =>
        computeDrainFraction(event.trueStartAngle, event.trueEndAngle, nowAngle) !== undefined
    );

    expect(draining.map((event) => event.id)).toHaveLength(1);
    expect(drawn).toHaveLength(19);
    expect(drawn.filter((event) => new Date(event.endDate) <= now)).toHaveLength(5);
    // The rebuild cadence has to agree, or the drain is drawn once and then never moves (#28).
    expect(hasEventInProgress(drawn, now)).toBe(true);
  });

  /**
   * Tiling has to keep the state reachable, not just present at the one minute a reviewer loads on
   * — the same claim the 1-hour fixture makes, and worth making separately because the two
   * fixtures' spans differ by an order of magnitude.
   *
   * Measured across three whole periods (2,535 minutes, one sample a minute): something in progress
   * at 2,238 of them, something elapsed at all 2,535, never fewer than 10 arcs drawn. The longest
   * stretch with nothing in progress is **55 minutes**, and that is the fixture's own deliberate
   * empty span between `"d" 🟡 🍽️ Lunch` and `"j" 🔵 Yoga` — the case the window-track exists to
   * tell apart from the gap.
   *
   * **What this bounds, honestly** (#153). Both sides of the gap assertion measure the same spans,
   * so widening the fixture's empty stretch raises the bound in lockstep — unlike
   * `AUTHORED_CLUSTER_DEPTH`, which compares a tiled measurement against a single-copy one. What
   * bites here is a *seam* opening a gap the fixture itself does not have, or
   * `filterEventsForPeriod` starting to drop an event that spans `now`. It is not a second guard on
   * the load state: the spec above is, and this one passes with `"n"` shortened, because `"b"`
   * already covers most of `"n"`'s span in each copy.
   */
  it("keeps an arc in progress reachable across the tiling, not just at load", () => {
    const running = (phase: number) => {
      const view = windowAtPhase(phase);
      const now = new Date(ANCHOR.getTime() + (180 + phase) * MINUTE_MS);
      return hasEventInProgress(inWindow(recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view), view), now);
    };

    const sampled = Array.from({ length: FIXTURE_PERIOD_MINUTES * 3 }, (_, phase) => running(phase));

    expect(sampled.filter(Boolean).length).toBeGreaterThan((sampled.length * 3) / 4);

    let longestGap = 0;
    let current = 0;
    for (const inProgress of sampled) {
      current = inProgress ? 0 : current + 1;
      longestGap = Math.max(longestGap, current);
    }
    expect(longestGap).toBeLessThanOrEqual(LARGEST_INTERNAL_GAP_MINUTES);
  });

  it("gives every copy distinct ids, leaving copy 0's bare", () => {
    // Ids reach the DOM as data-testid="event-arc-<id>", so a duplicate would collide there and a
    // renamed copy-0 id would break every existing reference to the fixture.
    const view = windowAtPhase(FIXTURE_PERIOD_MINUTES);
    const events = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view);
    const ids = events.map((event) => event.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("z@1");
    expect(recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(0)).map((event) => event.id)).toContain("z");
  });

  it("repeats a copy's own offsets exactly one period later", () => {
    const base = sampleEvents(ANCHOR);
    const next = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(FIXTURE_PERIOD_MINUTES)).filter(
      (event) => !event.isAllDay && event.id.endsWith("@1")
    );

    expect(next).toHaveLength(base.length);
    for (const event of next) {
      const original = base.find((candidate) => `${candidate.id}@1` === event.id);
      expect(original).toBeDefined();
      expect(offsetMinutes(event.startDate) - offsetMinutes(original!.startDate)).toBe(
        FIXTURE_PERIOD_MINUTES
      );
      expect(offsetMinutes(event.endDate) - offsetMinutes(original!.endDate)).toBe(
        FIXTURE_PERIOD_MINUTES
      );
    }
  });
});

describe("fixtureCopyIndices", () => {
  it("returns 0 alone at load — the neighbours do not reach the window", () => {
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(0))).toEqual([0]);
  });

  it("holds one copy, then two across a seam, and never more", () => {
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(120))).toEqual([0]);
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(400))).toEqual([0, 1]);
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(900))).toEqual([1]);
  });

  it("is stable inside the two-copy regime, where the poll gate depends on it", () => {
    // fixture-refresh.ts re-emits only when this changes, so churn here would redraw every arc
    // every five minutes. The single-copy regime is the easy case; this is the one worth sampling.
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(200))).toEqual(
      fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(600))
    );
  });

  it("looks back as well as forward, for a window opened before the anchor", () => {
    // Unreachable from main.ts, whose anchor is the load-time window start, but the function is
    // pure and its bounds are symmetric — a one-sided implementation would be wrong here.
    expect(fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, windowAtPhase(-FIXTURE_PERIOD_MINUTES))).toEqual([-1]);
  });

  it("never returns a copy that misses the window entirely", () => {
    for (const phase of [0, 200, 700, 845, 1200, 2535]) {
      const view = windowAtPhase(phase);
      for (const index of fixtureCopyIndices(TWELVE_HOUR_FIXTURE, ANCHOR, view)) {
        const copy = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, view).filter((event) =>
          index === 0 ? !event.id.includes("@") : event.id.endsWith(`@${index}`)
        );
        expect(inWindow(copy, view).length).toBeGreaterThan(0);
      }
    }
  });
});

/**
 * The unified fixture on the 1-hour scale (#212).
 *
 * Instead of an unrelated 78-minute fictional schedule, the 1-hour dial zooms into the exact
 * same unified day fixture anchored at the 12-hour reference instant (`now − 3h` at load, midnight
 * when displaced-pinned). At load (`now = anchor + 3h`), `[+2:55, +3:50)` carries 6 sub-hour /
 * edge arcs (`b, n, t, u, v, x`) that are a strict subset of the 12-hour dial's 19 arcs.
 */
describe("the unified fixture on the 1-hour scale (#212)", () => {
  function view1h(phaseMinutes: number): { windowStart: Date; windowEnd: Date } {
    return dialWindow(new Date(ANCHOR.getTime() + (180 + phaseMinutes) * MINUTE_MS), ONE_HOUR_SCALE);
  }

  const events1h = (phase: number) => recurringSampleEvents(demoFixture("1h"), ANCHOR, view1h(phase));

  it("returns the exact same unified DemoFixture for both scales", () => {
    expect(demoFixture("1h")).toBe(demoFixture("12h"));
    expect(ONE_HOUR_FIXTURE).toBe(UNIFIED_FIXTURE);
    expect(TWELVE_HOUR_FIXTURE).toBe(UNIFIED_FIXTURE);
  });

  it("zooms into a strict subset of the 12-hour events at load and across phases", () => {
    for (const phase of [-120, -60, 0, 75, 135, 270, 330, 500, 660, 794, 1000, 1500]) {
      const v12 = windowAtPhase(phase);
      const v1 = view1h(phase);
      const drawn12 = inWindow(recurringSampleEvents(demoFixture("12h"), ANCHOR, v12), v12);
      const drawn1 = inWindow(recurringSampleEvents(demoFixture("1h"), ANCHOR, v1), v1);

      const byId12 = new Map(drawn12.map((event) => [event.id, event]));
      for (const event of drawn1) {
        expect(byId12.get(event.id), `phase ${phase}: ${event.id} missing from 12h`).toEqual(event);
      }
    }
  });

  it("carries all 1-hour stress cases in the load window [+2:55, +3:50)", () => {
    const now = new Date(ANCHOR.getTime() + 180 * MINUTE_MS);
    const v1 = view1h(0);
    const drawn = inWindow(events1h(0), v1);

    expect(drawn.map((event) => event.id)).toEqual(["b", "n", "t", "u", "v", "x"]);
    expect(drawn.filter((event) => new Date(event.endDate) <= now).map((e) => e.id)).toEqual(["b"]);
    expect(
      drawn
        .filter((event) => new Date(event.startDate) < now && now < new Date(event.endDate))
        .map((e) => e.id)
    ).toEqual(["n"]);
    // 1-min minimum span (t), 5-min readable (u), 2-min emoji-only (v), trailing-edge ⚫ (x).
    const mins = (id: string) => {
      const ev = drawn.find((e) => e.id === id)!;
      return (new Date(ev.endDate).getTime() - new Date(ev.startDate).getTime()) / MINUTE_MS;
    };
    expect(mins("t")).toBe(1);
    expect(mins("u")).toBe(5);
    expect(mins("v")).toBe(2);
    expect(new Date(drawn.find((e) => e.id === "x")!.endDate).getTime()).toBeGreaterThan(
      v1.windowEnd.getTime()
    );
  });

  it("keeps the 1-hour window populated a day after load, where a single copy has emptied it", () => {
    const v1 = view1h(24 * 60);
    expect(inWindow(sampleEvents(ANCHOR), v1)).toHaveLength(0);
    expect(inWindow(events1h(24 * 60), v1).length).toBeGreaterThan(0);
  });

  it.each([-60, 0, 120, 400, 720, 1000, 1500])(
    "never exceeds maxRings on the 1-hour dial at phase %i",
    (phase) => {
      expect(peakClusterDepth(events1h(phase), view1h(phase), ONE_HOUR_SCALE)).toBeLessThanOrEqual(
        AUTHORED_CLUSTER_DEPTH
      );
    }
  );
});

describe("all-day fixture stress case (#170)", () => {
  it("emits exactly one un-tiled all-day event covering now at every hour on both scales (#170)", () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = new Date(2026, 7, 18, hour, 30, 0);
      const anchor = new Date(now.getTime() - TWELVE_HOUR_SCALE.lookbehindMinutes * MINUTE_MS);
      const view12 = dialWindow(now, TWELVE_HOUR_SCALE);
      const view1 = dialWindow(now, ONE_HOUR_SCALE);

      const events12 = recurringSampleEvents(demoFixture("12h"), anchor, view12);
      const events1 = recurringSampleEvents(demoFixture("1h"), anchor, view1);

      expect(events12.filter((event) => event.isAllDay).map((event) => event.id)).toEqual(["allday-1"]);
      expect(events1.filter((event) => event.isAllDay).map((event) => event.id)).toEqual(["allday-1"]);
      expect(allDayEntries(events12, now)).toEqual([
        { id: "allday-1", title: "🏫 Spirit Day", color: "#A855F7" },
      ]);
      expect(allDayEntries(events1, now)).toEqual([
        { id: "allday-1", title: "🏫 Spirit Day", color: "#A855F7" },
      ]);
    }

    // Never duplicated across multi-copy seams and never leaks into dial arcs.
    const seamView = windowAtPhase(400);
    const seamEvents = recurringSampleEvents(TWELVE_HOUR_FIXTURE, ANCHOR, seamView);
    expect(seamEvents.filter((event) => event.isAllDay)).toHaveLength(1);
    expect(filterEventsForPeriod(sampleAllDayEvents(seamView.windowStart), seamView.windowStart, seamView.windowEnd)).toEqual([]);
  });
});
