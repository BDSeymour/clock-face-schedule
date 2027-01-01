import { describe, expect, it } from 'vitest';
import {
  TIMER_DIRECTIONS,
  TIMER_INNER_RADIUS,
  TIMER_OUTER_RADIUS,
  TIMER_PRESET_MINUTES,
  TIMER_STYLES,
  drainEdgeDegrees,
  effectiveShowSeconds,
  effectiveTimerShowDigital,
  elapsedSeconds,
  formatTimerBandScaleCaption,
  formatTimerPillReadout,
  formatTimerReadout,
  pauseTimer,
  planTimerBands,
  planTimerPie,
  remainingBandCount,
  remainingSeconds,
  restartTimer,
  resumeTimer,
  shouldPlayCompletionCue,
  startTimer,
  stopTimer,
  tick,
  timerBandCapacities,
  timerBandStepSeconds,
  type TimerState
} from './timer';

function at(hour: number, minute: number, second: number, ms = 0): Date {
  return new Date(2026, 7, 18, hour, minute, second, ms);
}

describe('startTimer / elapsedSeconds / remainingSeconds', () => {
  it('has zero elapsed and full remaining at the instant it starts', () => {
    const start = at(14, 32, 17);
    const state = startTimer(125, start);
    expect(elapsedSeconds(state, start)).toBe(0);
    expect(remainingSeconds(state, start)).toBe(125);
  });

  it('counts down continuously with real elapsed time', () => {
    const start = at(14, 32, 17);
    const state = startTimer(125, start);
    const later = new Date(start.getTime() + 40_000);
    expect(elapsedSeconds(state, later)).toBe(40);
    expect(remainingSeconds(state, later)).toBe(85);
  });

  it('never reports negative remaining time past the duration', () => {
    const start = at(14, 32, 17);
    const state = startTimer(60, start);
    const wayLater = new Date(start.getTime() + 600_000);
    expect(remainingSeconds(state, wayLater)).toBe(0);
  });
});

describe('remainingBandCount', () => {
  it.each([
    [125, 0, 3], // 2:05 remaining -> 3 bands, the odd 5s spent from the outermost first
    [125, 5, 2],
    [125, 65, 1],
    [60, 0, 1],
    [60, 59, 1],
    [60, 60, 0]
  ])('%s total, %ss elapsed -> %s band(s) remaining', (duration, elapsed, expected) => {
    const start = at(14, 0, 0);
    const state = startTimer(duration, start);
    const now = new Date(start.getTime() + elapsed * 1000);
    expect(remainingBandCount(state, now)).toBe(expected);
  });
});

describe('tick', () => {
  it('leaves a running timer with time left untouched', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const now = new Date(start.getTime() + 30_000);
    expect(tick(state, now)).toEqual(state);
  });

  it('transitions to finished once remaining time reaches zero', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const now = new Date(start.getTime() + 60_000);
    const finished = tick(state, now);
    expect(finished.status).toBe('finished');
    expect(remainingSeconds(finished, now)).toBe(0);
  });

  it('is a no-op on a timer that is already paused or finished', () => {
    const start = at(14, 0, 0);
    const paused = pauseTimer(startTimer(60, start), new Date(start.getTime() + 10_000));
    expect(tick(paused, new Date(start.getTime() + 999_000))).toEqual(paused);
  });
});

describe('drainEdgeDegrees — the second-hand identity', () => {
  it.each([
    ['on the minute', 0],
    ['a quarter past', 17.25],
    ['just before rollover', 59.9],
    ['just after rollover', 0.1]
  ])('reduces to secondsOf(now) × 6°, starting %s', (_label, startSecond) => {
    const start = new Date(2026, 7, 18, 14, 32, Math.floor(startSecond), (startSecond % 1) * 1000);
    const state = startTimer(600, start);

    for (const elapsed of [0, 5, 59, 61, 125.5]) {
      const now = new Date(start.getTime() + elapsed * 1000);
      const secondHandAngle = (now.getSeconds() + now.getMilliseconds() / 1000) * 6;
      expect(drainEdgeDegrees(state, now)).toBeCloseTo(secondHandAngle % 360, 6);
    }
  });

  it('breaks without a re-seam when the pause is not a multiple of 60s — the regression this exists for', () => {
    // Same scenario measured with node -e before writing this module: start 14:32:17, run 40s,
    // pause 10s (not a 60s multiple), resume, check 5s later at 14:33:12.
    const start = at(14, 32, 17);
    let state = startTimer(600, start);
    const pauseAt = new Date(start.getTime() + 40_000); // 14:32:57
    state = pauseTimer(state, pauseAt);

    const resumeAt = new Date(pauseAt.getTime() + 10_000); // 14:33:07 — 10s pause
    const resumed = resumeTimer(state, resumeAt);
    const checkAt = new Date(resumeAt.getTime() + 5_000); // 14:33:12

    const secondHandAngle = checkAt.getSeconds() * 6; // 12 * 6 = 72
    expect(drainEdgeDegrees(resumed, checkAt)).toBeCloseTo(secondHandAngle, 6);

    // Confirms the fix is load-bearing: reusing the *pre-resume* state without re-seaming would
    // have put the drain edge at 12° instead of 72°.
    const withoutReseam = { ...state, status: 'running' as const, segmentStartedAt: resumeAt };
    expect(drainEdgeDegrees(withoutReseam, checkAt)).not.toBeCloseTo(secondHandAngle, 6);
  });

  it('re-seaming after a pause that IS a multiple of 60s reproduces the original seam', () => {
    const start = at(14, 32, 17);
    let state = startTimer(600, start);
    state = pauseTimer(state, new Date(start.getTime() + 40_000));
    const resumeAt = new Date(start.getTime() + 40_000 + 60_000); // exactly 60s pause
    const resumed = resumeTimer(state, resumeAt);
    expect(resumed.seamDegrees).toBeCloseTo(state.seamDegrees, 6);
  });

  it('keeps remaining-time bookkeeping exact through a pause, independent of the seam', () => {
    const start = at(14, 0, 0);
    let state = startTimer(300, start);
    state = pauseTimer(state, new Date(start.getTime() + 40_000));
    expect(remainingSeconds(state, new Date(start.getTime() + 999_000))).toBe(260);

    state = resumeTimer(state, new Date(start.getTime() + 999_000));
    expect(remainingSeconds(state, new Date(start.getTime() + 999_000 + 20_000))).toBe(240);
  });
});

describe('pauseTimer / resumeTimer / stopTimer', () => {
  it('freezes elapsed and remaining time while paused', () => {
    const start = at(14, 0, 0);
    let state = startTimer(60, start);
    state = pauseTimer(state, new Date(start.getTime() + 20_000));
    expect(state.status).toBe('paused');

    const muchLater = new Date(start.getTime() + 500_000);
    expect(elapsedSeconds(state, muchLater)).toBe(20);
    expect(remainingSeconds(state, muchLater)).toBe(40);
  });

  it('is a no-op pausing something already paused, or resuming something already running', () => {
    const start = at(14, 0, 0);
    const running = startTimer(60, start);
    expect(resumeTimer(running, new Date(start.getTime() + 5_000))).toEqual(running);

    const paused = pauseTimer(running, new Date(start.getTime() + 5_000));
    expect(pauseTimer(paused, new Date(start.getTime() + 999_000))).toEqual(paused);
  });

  it('stopTimer finishes a running timer, banking exactly the elapsed time', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const now = new Date(start.getTime() + 25_000);
    const stopped = stopTimer(state, now);
    expect(stopped.status).toBe('finished');
    expect(stopped.segmentStartedAt).toBeNull();
    expect(elapsedSeconds(stopped, new Date(now.getTime() + 999_000))).toBe(25);
  });
});

describe('completionReason', () => {
  it('is null while running or paused', () => {
    const start = at(14, 0, 0);
    const running = startTimer(60, start);
    expect(running.completionReason).toBeNull();

    const paused = pauseTimer(running, new Date(start.getTime() + 10_000));
    expect(paused.completionReason).toBeNull();
  });

  it('is "expired" once tick carries a timer past its duration', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const finished = tick(state, new Date(start.getTime() + 60_000));
    expect(finished.completionReason).toBe('expired');
  });

  it('is "stopped" when stopTimer ends a still-running timer', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const stopped = stopTimer(state, new Date(start.getTime() + 25_000));
    expect(stopped.completionReason).toBe('stopped');
  });

  it('stopTimer cannot overwrite an already-expired reason with "stopped"', () => {
    const start = at(14, 0, 0);
    const state = startTimer(60, start);
    const expired = tick(state, new Date(start.getTime() + 60_000));
    const stoppedAfterExpiry = stopTimer(expired, new Date(start.getTime() + 90_000));
    expect(stoppedAfterExpiry).toEqual(expired);
  });
});

describe('shouldPlayCompletionCue', () => {
  const start = at(14, 0, 0);
  const running = startTimer(60, start);
  const paused = pauseTimer(running, new Date(start.getTime() + 10_000));
  const expired = tick(running, new Date(start.getTime() + 60_000));
  const stopped = stopTimer(running, new Date(start.getTime() + 25_000));
  const expiredAgain = tick(expired, new Date(start.getTime() + 61_000));

  it.each([
    ['fresh mount, no timer yet', undefined, running, false],
    ['still running', running, running, false],
    ['running -> expired: the edge to fire on', running, expired, true],
    ['running -> stopped: cancelled, not completed', running, stopped, false],
    ['already-expired -> still expired: do not refire every tick', expired, expiredAgain, false],
    ['mounting directly into an already-expired state does not fire retroactively', undefined, expired, false],
    ['paused stays silent', paused, paused, false]
  ] as Array<[string, TimerState | undefined, TimerState, boolean]>)('%s', (_label, previous, next, expected) => {
    expect(shouldPlayCompletionCue(previous, next)).toBe(expected);
  });
});

describe('effectiveShowSeconds', () => {
  it.each([
    [false, 'running' as const, true],
    [false, 'paused' as const, true],
    [true, 'running' as const, true],
    [false, 'finished' as const, false],
    [false, undefined, false],
    [true, undefined, true]
  ])('preference=%s, status=%s -> %s', (preference, status, expected) => {
    expect(effectiveShowSeconds(preference, status)).toBe(expected);
  });
});

describe('timer geometry constants', () => {
  it('exposes expected styles, directions, presets, and dial-slot radii', () => {
    expect(TIMER_STYLES).toEqual(['bands', 'pie']);
    expect(TIMER_DIRECTIONS).toEqual(['empties', 'fills']);
    expect(TIMER_PRESET_MINUTES).toEqual([1, 2, 5, 10, 20]);
    expect(TIMER_INNER_RADIUS).toBe(52);
    expect(TIMER_OUTER_RADIUS).toBe(240);
  });
});

describe('timerBandStepSeconds', () => {
  it.each([
    [0, 60],
    [60, 60],
    [9 * 60, 60],
    [9 * 60 + 1, 300],
    [10 * 60, 300],
    [45 * 60, 300],
    [45 * 60 + 1, 600],
    [60 * 60, 600],
    [120 * 60, 600],
    [120 * 60 + 1, 660],
    [180 * 60, 900],
    [12 * 3600, 3600],
    [24 * 3600, 7200],
    [Number.NaN, 60]
  ])('duration %ss -> %ss per band', (durationSeconds, expectedStep) => {
    expect(timerBandStepSeconds(durationSeconds)).toBe(expectedStep);
  });

  it('keeps total band count at or below 12 for any duration up to 24 hours', () => {
    for (let minutes = 1; minutes <= 24 * 60; minutes += 7) {
      const duration = minutes * 60;
      const step = timerBandStepSeconds(duration);
      expect(step % 60).toBe(0);
      expect(Math.ceil(duration / step)).toBeLessThanOrEqual(12);
    }
  });
});

describe('timerBandCapacities & formatTimerBandScaleCaption (Option C, #272)', () => {
  it.each([
    [15, [15], '15 sec'],
    [26, [26], '26 sec'],
    [45, [45], '45 sec'],
    [60, [60], ''],
    [61, [61], '1m 1s'],
    [74, [74], '1m 14s'],
    [75, [60, 15], '1 min inner bands · outer 15 sec'],
    [86, [60, 26], '1 min inner bands · outer 26 sec'],
    [125, [60, 65], '1 min inner bands · outer 1m 5s'],
    [150, [60, 60, 30], '1 min inner bands · outer 30 sec'],
    [300, [60, 60, 60, 60, 60], ''],
    [302, [60, 60, 60, 60, 62], '1 min inner bands · outer 1m 2s'],
    [450, [60, 60, 60, 60, 60, 60, 60, 30], '1 min inner bands · outer 30 sec'],
    [605, [300, 305], '5 min inner bands · outer 5m 5s'],
    [720, [300, 300, 120], '5 min inner bands · outer 2 min'],
    [900, [300, 300, 300], '5 min / band'],
    [3600, [600, 600, 600, 600, 600, 600], '10 min / band']
  ])('duration %ss -> capacities %j and caption %j', (duration, expectedCaps, expectedCaption) => {
    expect(timerBandCapacities(duration)).toEqual(expectedCaps);
    expect(formatTimerBandScaleCaption(duration)).toBe(expectedCaption);
  });

  it('localizes band scale captions for es and zhHans (#282 L5-A)', () => {
    expect(formatTimerBandScaleCaption(30, 'es')).toBe('30 s');
    expect(formatTimerBandScaleCaption(900, 'es')).toBe('5 min / banda');
    expect(formatTimerBandScaleCaption(150, 'es')).toBe('Bandas int. 1 min · ext. 30 s');

    expect(formatTimerBandScaleCaption(30, 'zhHans')).toBe('30秒');
    expect(formatTimerBandScaleCaption(900, 'zhHans')).toBe('5分钟/圈');
    expect(formatTimerBandScaleCaption(150, 'zhHans')).toBe('内圈1分钟 · 外圈30秒');
    expect(formatTimerBandScaleCaption(60, 'zhHans')).toBe('');
  });
});

describe('planTimerBands', () => {
  it.each([26, 60, 61, 86, 120, 150, 300, 302, 450, 540, 720, 2700, 3600, 7200, 43200])(
    'produces strictly time-proportional annulus areas and full 0↔1 endpoints for %ss',
    (durationSeconds) => {
      const totalArea =
        TIMER_OUTER_RADIUS * TIMER_OUTER_RADIUS - TIMER_INNER_RADIUS * TIMER_INNER_RADIUS;

      const emptiesStart = planTimerBands(durationSeconds, durationSeconds, 'empties');
      const emptiesEnd = planTimerBands(durationSeconds, 0, 'empties');
      const fillsStart = planTimerBands(durationSeconds, durationSeconds, 'fills');
      const fillsEnd = planTimerBands(durationSeconds, 0, 'fills');

      expect(emptiesStart[0]?.innerRadius).toBeCloseTo(TIMER_INNER_RADIUS, 8);
      expect(emptiesStart[emptiesStart.length - 1]?.outerRadius).toBeCloseTo(TIMER_OUTER_RADIUS, 8);

      for (let i = 0; i < emptiesStart.length; i += 1) {
        const band = emptiesStart[i]!;
        expect(band.index).toBe(i);
        const area = band.outerRadius * band.outerRadius - band.innerRadius * band.innerRadius;
        expect(area).toBeCloseTo(totalArea * (band.capacitySeconds / durationSeconds), 6);
        if (i > 0) {
          expect(band.innerRadius).toBeCloseTo(emptiesStart[i - 1]!.outerRadius, 8);
        }
        // Every duration starts 100% full in empties and ends 100% full in fills (#272).
        expect(emptiesStart[i]!.fillFraction).toBe(1);
        expect(emptiesStart[i]!.state).toBe('full');
        expect(emptiesEnd[i]!.fillFraction).toBe(0);
        expect(emptiesEnd[i]!.state).toBe('empty');
        expect(fillsStart[i]!.fillFraction).toBe(0);
        expect(fillsStart[i]!.state).toBe('empty');
        expect(fillsEnd[i]!.fillFraction).toBe(1);
        expect(fillsEnd[i]!.state).toBe('full');
      }
    }
  );

  it('applies radial gap insets between bands without breaking ordering', () => {
    const bands = planTimerBands(300, 150, 'empties', { innerRadius: 60, outerRadius: 200, gap: 3 });
    expect(bands).toHaveLength(5);
    expect(bands[0]!.innerRadius).toBe(60);
    expect(bands[4]!.outerRadius).toBe(200);
    for (let i = 0; i < bands.length; i += 1) {
      expect(bands[i]!.innerRadius).toBeLessThan(bands[i]!.outerRadius);
      if (i > 0) {
        expect(bands[i]!.innerRadius - bands[i - 1]!.outerRadius).toBeCloseTo(3, 6);
      }
    }

    // Even an oversized gap clamps safely rather than inverting radii.
    const tight = planTimerBands(540, 270, 'empties', { gap: 100 });
    for (let i = 0; i < tight.length; i += 1) {
      expect(tight[i]!.innerRadius).toBeLessThan(tight[i]!.outerRadius);
      if (i > 0) {
        expect(tight[i]!.innerRadius).toBeGreaterThanOrEqual(tight[i - 1]!.outerRadius);
      }
    }
  });

  it('empties outside-in and handles partial outermost remainder bands', () => {
    const full = planTimerBands(180, 180, 'empties');
    expect(full.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [1, 'full'],
      [1, 'full']
    ]);

    const drainingOuter = planTimerBands(180, 150, 'empties');
    expect(drainingOuter.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [1, 'full'],
      [0.5, 'active']
    ]);

    const drainingMiddle = planTimerBands(180, 90, 'empties');
    expect(drainingMiddle.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [0.5, 'active'],
      [0, 'empty']
    ]);

    const done = planTimerBands(180, 0, 'empties');
    expect(done.map((b) => [b.fillFraction, b.state])).toEqual([
      [0, 'empty'],
      [0, 'empty'],
      [0, 'empty']
    ]);

    // 2:05 (125s): tiny 5s remainder (< 25% of 60s) absorbs into outer band [60, 65] so no
    // sliver ring appears; at t=0 both bands start full, and after 5s the outer band is 60/65.
    const absorbedStart = planTimerBands(125, 125, 'empties');
    expect(absorbedStart.map((b) => [b.capacitySeconds, b.fillFraction, b.state])).toEqual([
      [60, 1, 'full'],
      [65, 1, 'full']
    ]);

    const afterFive = planTimerBands(125, 120, 'empties');
    expect(afterFive[0]!.state).toBe('full');
    expect(afterFive[1]!.state).toBe('active');
    expect(afterFive[1]!.fillFraction).toBeCloseTo(60 / 65, 8);

    // 1:26 (86s): 26s remainder (>= 25% of 60s) becomes a proportional outer band [60, 26]
    // starting full (1.0) and draining cleanly to 0 at 60s remaining.
    const propStart = planTimerBands(86, 86, 'empties');
    expect(propStart.map((b) => [b.capacitySeconds, b.fillFraction, b.state])).toEqual([
      [60, 1, 'full'],
      [26, 1, 'full']
    ]);
    const propMid = planTimerBands(86, 73, 'empties');
    expect(propMid[1]!.fillFraction).toBeCloseTo(0.5, 8);
    const propAfterOuter = planTimerBands(86, 60, 'empties');
    expect(propAfterOuter.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [0, 'empty']
    ]);
  });

  it('fills inside-out monotonically from t=0 to t=duration', () => {
    const start = planTimerBands(180, 180, 'fills');
    expect(start.map((b) => [b.fillFraction, b.state])).toEqual([
      [0, 'empty'],
      [0, 'empty'],
      [0, 'empty']
    ]);

    const firstBandHalf = planTimerBands(180, 150, 'fills');
    expect(firstBandHalf.map((b) => [b.fillFraction, b.state])).toEqual([
      [0.5, 'active'],
      [0, 'empty'],
      [0, 'empty']
    ]);

    const secondBandHalf = planTimerBands(180, 90, 'fills');
    expect(secondBandHalf.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [0.5, 'active'],
      [0, 'empty']
    ]);

    const done = planTimerBands(180, 0, 'fills');
    expect(done.map((b) => [b.fillFraction, b.state])).toEqual([
      [1, 'full'],
      [1, 'full'],
      [1, 'full']
    ]);
  });

  it.each(['empties', 'fills'] as const)(
    'progresses monotonically from t=0 to t=duration in %s mode',
    (direction) => {
      const duration = 300;
      let prev = planTimerBands(duration, duration, direction).map((b) => b.fillFraction);
      for (let elapsed = 15; elapsed <= duration; elapsed += 15) {
        const curr = planTimerBands(duration, duration - elapsed, direction).map(
          (b) => b.fillFraction
        );
        for (let i = 0; i < curr.length; i += 1) {
          if (direction === 'empties') {
            expect(curr[i]!).toBeLessThanOrEqual(prev[i]!);
          } else {
            expect(curr[i]!).toBeGreaterThanOrEqual(prev[i]!);
          }
        }
        prev = curr;
      }
    }
  );

  it('clamps out-of-range remainingSeconds and zero/negative durations safely', () => {
    const over = planTimerBands(120, 999, 'empties');
    expect(over.map((b) => b.fillFraction)).toEqual([1, 1]);

    const under = planTimerBands(120, -10, 'empties');
    expect(under.map((b) => b.fillFraction)).toEqual([0, 0]);

    const zero = planTimerBands(0, 0, 'empties');
    expect(zero).toHaveLength(1);
    expect(zero[0]!.fillFraction).toBe(0);
    expect(zero[0]!.state).toBe('empty');
  });
});

describe('planTimerPie', () => {
  it('computes remaining, elapsed, fraction, and sweepDegrees for empties and fills', () => {
    expect(planTimerPie(120, 120, 'empties')).toEqual({
      fraction: 1,
      sweepDegrees: 360,
      remainingFraction: 1,
      elapsedFraction: 0
    });
    expect(planTimerPie(120, 30, 'empties')).toEqual({
      fraction: 0.25,
      sweepDegrees: 90,
      remainingFraction: 0.25,
      elapsedFraction: 0.75
    });
    expect(planTimerPie(120, 30, 'fills')).toEqual({
      fraction: 0.75,
      sweepDegrees: 270,
      remainingFraction: 0.25,
      elapsedFraction: 0.75
    });
    expect(planTimerPie(120, 0, 'fills')).toEqual({
      fraction: 1,
      sweepDegrees: 360,
      remainingFraction: 0,
      elapsedFraction: 1
    });
  });

  it('clamps out-of-range inputs and degenerate durations cleanly', () => {
    expect(planTimerPie(120, 200, 'empties')).toEqual({
      fraction: 1,
      sweepDegrees: 360,
      remainingFraction: 1,
      elapsedFraction: 0
    });
    expect(planTimerPie(120, -5, 'empties')).toEqual({
      fraction: 0,
      sweepDegrees: 0,
      remainingFraction: 0,
      elapsedFraction: 1
    });
    expect(planTimerPie(0, 10, 'empties')).toEqual({
      fraction: 0,
      sweepDegrees: 0,
      remainingFraction: 0,
      elapsedFraction: 0
    });
    expect(planTimerPie(120, Number.NaN, 'empties')).toEqual({
      fraction: 0,
      sweepDegrees: 0,
      remainingFraction: 0,
      elapsedFraction: 1
    });
  });
});

describe('effectiveTimerShowDigital', () => {
  it.each([
    [true, 300, 250, true],
    [false, 300, 61, false],
    [false, 300, 60, true],
    [false, 300, 0.5, true],
    [false, 300, 0, true],
    [false, 540, 500, false],
    [false, 541, 500, true],
    [false, 600, 500, true],
    [false, 3600, 3500, true]
  ])('pref=%s, duration=%ss, remaining=%ss -> %s', (pref, duration, remaining, expected) => {
    expect(effectiveTimerShowDigital(pref, duration, remaining)).toBe(expected);
  });
});

describe('formatTimerReadout', () => {
  it.each([
    [0, '00:00'],
    [-3, '00:00'],
    [0.2, '00:01'],
    [1, '00:01'],
    [49, '00:49'],
    [59.1, '01:00'],
    [300, '05:00'],
    [3599, '59:59'],
    [3599.2, '1:00:00'],
    [3600, '1:00:00'],
    [3665, '1:01:05'],
    [43200, '12:00:00'],
    [Number.NaN, '00:00']
  ])('%ss -> %s', (remaining, expected) => {
    expect(formatTimerReadout(remaining)).toBe(expected);
  });
});

describe('formatTimerPillReadout', () => {
  it.each([
    [0, '00:00'],
    [-2, '00:00'],
    [0.2, ':01'],
    [9, ':09'],
    [49, ':49'],
    [59, ':59'],
    [59.2, '1:00'],
    [60, '1:00'],
    [272, '4:32'],
    [725, '12:05'],
    [3600, '1:00:00'],
    [3900, '1:05:00'],
    [Number.NaN, '00:00']
  ])('%ss -> %s', (remaining, expected) => {
    expect(formatTimerPillReadout(remaining)).toBe(expected);
  });
});

describe('restartTimer', () => {
  it('restarts at full durationSeconds anchored to now from paused or finished state', () => {
    const start = at(14, 0, 10);
    const paused = pauseTimer(startTimer(300, start), at(14, 1, 0));
    const restartAt = at(14, 5, 25);
    const restarted = restartTimer(paused, restartAt);

    expect(restarted).toEqual(startTimer(300, restartAt));
    expect(restarted.status).toBe('running');
    expect(restarted.completionReason).toBeNull();
    expect(restarted.bankedSeconds).toBe(0);
    expect(remainingSeconds(restarted, restartAt)).toBe(300);

    const expired = tick(restarted, at(14, 10, 25));
    const restartAfterExpiry = at(14, 11, 3);
    expect(restartTimer(expired, restartAfterExpiry)).toEqual(
      startTimer(300, restartAfterExpiry)
    );
  });
});
