/**
 * The teacher-set countdown timer's runtime: advancing, surviving re-renders, and pausing.
 *
 * Pure and DOM-free so it can be driven by the dial's existing per-second tick rather than a
 * second `setInterval` that would drift against it. See
 * docs/brainstorms/2026-08-17-class-timer.md and issue #43.
 */

import type { DisplayLocale } from './locale';

export type TimerStatus = 'running' | 'paused' | 'finished';

/**
 * Why a `finished` timer got there — `tick` and `stopTimer` both land on the same `status`, but a
 * completion cue must fire for one and not the other (see issue #45): stopping a timer early is a
 * cancellation, not an arrival.
 */
export type TimerCompletionReason = 'expired' | 'stopped' | null;

export interface TimerState {
  status: TimerStatus;
  /** Set only once `status` is `finished`; `null` otherwise. See `TimerCompletionReason`. */
  completionReason: TimerCompletionReason;
  /** Total duration requested, in seconds. */
  durationSeconds: number;
  /**
   * Elapsed seconds accumulated before the current running segment. The full elapsed total once
   * paused or finished.
   */
  bankedSeconds: number;
  /** When the current running segment began. `null` while paused or finished. */
  segmentStartedAt: Date | null;
  /**
   * Degrees at which zero-seconds-elapsed-in-the-current-band sits. Re-derived on every resume
   * so the drain edge keeps tracking the second hand's own angle through a pause of any length —
   * see `resumeTimer`.
   */
  seamDegrees: number;
}

function mod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Wall-clock seconds-past-the-minute, including the fractional part. */
function secondsOfMinute(date: Date): number {
  return date.getSeconds() + date.getMilliseconds() / 1000;
}

export function startTimer(durationSeconds: number, now: Date): TimerState {
  return {
    status: 'running',
    completionReason: null,
    durationSeconds,
    bankedSeconds: 0,
    segmentStartedAt: now,
    seamDegrees: mod(secondsOfMinute(now) * 6, 360)
  };
}

/** Total seconds elapsed since the timer started, excluding any paused time. */
export function elapsedSeconds(state: TimerState, now: Date): number {
  if (state.status === 'running' && state.segmentStartedAt) {
    return state.bankedSeconds + (now.getTime() - state.segmentStartedAt.getTime()) / 1000;
  }
  return state.bankedSeconds;
}

export function remainingSeconds(state: TimerState, now: Date): number {
  return Math.max(0, state.durationSeconds - elapsedSeconds(state, now));
}

/** How many concentric bands remain — the ring count a viewer counts, per the epic's encoding. */
export function remainingBandCount(state: TimerState, now: Date): number {
  return Math.ceil(remainingSeconds(state, now) / 60);
}

/**
 * The drain edge's angle. While running, this reduces to `secondsOf(now) × 6°` — the second
 * hand's own angle — so a renderer needs no separate mark for it; the identity is what lets the
 * timer reuse the existing hand instead of drawing a second one.
 */
export function drainEdgeDegrees(state: TimerState, now: Date): number {
  return mod(state.seamDegrees + mod(elapsedSeconds(state, now), 60) * 6, 360);
}

/**
 * Advance the timer. Called alongside the dial's existing per-second `setTime`, not a separate
 * interval — remaining time is computed from real elapsed wall-clock time (see `elapsedSeconds`),
 * so this only needs to detect completion, not accumulate anything itself.
 */
export function tick(state: TimerState, now: Date): TimerState {
  if (state.status !== 'running') return state;
  if (remainingSeconds(state, now) > 0) return state;

  return {
    ...state,
    status: 'finished',
    completionReason: 'expired',
    bankedSeconds: state.durationSeconds,
    segmentStartedAt: null
  };
}

export function pauseTimer(state: TimerState, now: Date): TimerState {
  if (state.status !== 'running') return state;

  return {
    ...state,
    status: 'paused',
    bankedSeconds: elapsedSeconds(state, now),
    segmentStartedAt: null
  };
}

/**
 * Resume a paused timer.
 *
 * A pause of any duration leaves `bankedSeconds` exactly correct — it is frozen wall-clock elapsed
 * time, seam-independent. But the *drain edge*, which is supposed to track the second hand, drifts
 * out of alignment with it unless the pause happened to last an exact multiple of 60 seconds: the
 * second hand keeps sweeping through the pause while the countdown does not. Re-deriving the seam
 * from the resume instant repairs the identity going forward, at the cost of a one-off jump in
 * exactly where the current band's edge sits — which is honest, since a pause did just happen.
 */
export function resumeTimer(state: TimerState, now: Date): TimerState {
  if (state.status !== 'paused') return state;

  const elapsedInBand = mod(state.bankedSeconds, 60);
  return {
    ...state,
    status: 'running',
    segmentStartedAt: now,
    seamDegrees: mod(secondsOfMinute(now) * 6 - elapsedInBand * 6, 360)
  };
}

export function stopTimer(state: TimerState, now: Date): TimerState {
  // Idempotent past `finished` so stopping an already-naturally-expired timer can't overwrite
  // `completionReason: 'expired'` with `'stopped'`.
  if (state.status === 'finished') return state;

  return {
    ...state,
    status: 'finished',
    completionReason: 'stopped',
    bankedSeconds: elapsedSeconds(state, now),
    segmentStartedAt: null
  };
}

/**
 * Whether a completion cue should play, given the previous and next state — true exactly on the
 * edge into a naturally-expired `finished`, not on every subsequent tick while already finished,
 * and not for a timer that was stopped rather than run out. `previous` is `undefined` for a fresh
 * mount; an already-expired state at mount does not fire retroactively, since there is no live
 * transition to react to (and per the brainstorm, a timer never survives a reload anyway).
 */
export function shouldPlayCompletionCue(previous: TimerState | undefined, next: TimerState): boolean {
  if (next.status !== 'finished' || next.completionReason !== 'expired') return false;
  return previous !== undefined && !(previous.status === 'finished' && previous.completionReason === 'expired');
}

/**
 * Whether the dial should show its second hand.
 *
 * `showSeconds` defaults to `false` on `analogClock`, and `main.ts` happens to pass `true` — but a
 * coupling this load-bearing (the second hand *is* the timer's drain edge) cannot rest on that
 * happening to agree. A running or paused timer forces it on regardless of the viewer's own
 * preference; a paused timer keeps it on too, since a hand that vanished mid-pause would read as
 * the display breaking rather than as a pause.
 */
export function effectiveShowSeconds(preference: boolean, status: TimerStatus | undefined): boolean {
  return status === 'running' || status === 'paused' || preference;
}

export const TIMER_STYLES = ['bands', 'pie'] as const;
export type TimerStyle = (typeof TIMER_STYLES)[number];

export const TIMER_DIRECTIONS = ['empties', 'fills'] as const;
export type TimerDirection = (typeof TIMER_DIRECTIONS)[number];

export const TIMER_PRESET_MINUTES = [1, 2, 5, 10, 20] as const;

/** Default timer canvas radii inside the 600×600 viewBox (Decision #7, #46). */
export const TIMER_INNER_RADIUS = 52;
export const TIMER_OUTER_RADIUS = 240;

const BAND_CAP = 12;
const MINUTE_SECONDS = 60;

export type TimerBandState = 'full' | 'active' | 'empty';

export interface TimerBand {
  readonly index: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly capacitySeconds: number;
  readonly fillFraction: number;
  readonly state: TimerBandState;
}

export interface PlanTimerBandsOptions {
  readonly innerRadius?: number;
  readonly outerRadius?: number;
  readonly gap?: number;
}

export interface TimerPiePlan {
  readonly fraction: number;
  readonly sweepDegrees: number;
  readonly remainingFraction: number;
  readonly elapsedFraction: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function pad2(value: number): string {
  const s = String(value);
  return s.length < 2 ? `0${s}` : s;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? (value as number) : fallback;
}

function splitDuration(totalSeconds: number): { hours: number; minutes: number; seconds: number } {
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60
  };
}

/**
 * Duration (in seconds) represented by each concentric band for a timer of `durationSeconds`.
 *
 * - `<= 9 min`: 1 min/band (`60s`), up to 9 bands
 * - `<= 45 min`: 5 min/band (`300s`), up to 9 bands
 * - `<= 120 min`: 10 min/band (`600s`), up to 12 bands (6 bands at 60 min)
 * - `> 120 min`: smallest whole-minute multiple keeping total bands `<= 12` (reaching `3600s` at 12h)
 */
export function timerBandStepSeconds(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 9 * MINUTE_SECONDS) {
    return MINUTE_SECONDS;
  }
  if (durationSeconds <= 45 * MINUTE_SECONDS) {
    return 5 * MINUTE_SECONDS;
  }
  if (durationSeconds <= 120 * MINUTE_SECONDS) {
    return 10 * MINUTE_SECONDS;
  }
  return Math.ceil(durationSeconds / (BAND_CAP * MINUTE_SECONDS)) * MINUTE_SECONDS;
}

const REMAINDER_ABSORB_RATIO = 0.25;
const CAP_EPSILON = 1e-9;

/**
 * Duration capacity (in seconds) of each concentric band from innermost (`0`) to outermost (`N - 1`).
 *
 * Implements Decision #1 (#272) Option C (Round Inner Bands + Guarded Proportional Remainder):
 * - `<= 60s`: one full-face band with capacity `durationSeconds` so sub-minute timers sweep 0° ↔ 360°.
 * - `> 60s`: full inner bands keep `timerBandStepSeconds(durationSeconds)` (`60s` / `300s` / `600s`).
 *   A trailing remainder `< 25%` of the step is absorbed into the outermost full band so small
 *   remainders (e.g. `1m 01s`, `5m 02s`, `10m 05s`) never collapse into sub-pixel sliver rings;
 *   larger remainders become a proportional-area outermost band sweeping 0° ↔ 360°.
 */
export function timerBandCapacities(durationSeconds: number): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return [MINUTE_SECONDS];
  }
  if (durationSeconds <= MINUTE_SECONDS) {
    return [durationSeconds];
  }
  const step = timerBandStepSeconds(durationSeconds);
  const full = Math.floor(durationSeconds / step);
  const remainder = durationSeconds - full * step;
  if (remainder <= CAP_EPSILON) {
    return Array.from({ length: full }, () => step);
  }
  if (full >= 1 && remainder < step * REMAINDER_ABSORB_RATIO) {
    const capacities = Array.from({ length: full }, () => step);
    capacities[capacities.length - 1] += remainder;
    return capacities;
  }
  return [...Array.from({ length: full }, () => step), remainder];
}

function formatBandCapacity(seconds: number, locale: DisplayLocale = 'en'): string {
  const rounded = Math.round(seconds);
  if (locale === 'zhHans') {
    if (rounded < MINUTE_SECONDS) return `${rounded}秒`;
    if (rounded % MINUTE_SECONDS === 0) return `${rounded / MINUTE_SECONDS}分钟`;
    const mins = Math.floor(rounded / MINUTE_SECONDS);
    const secs = rounded % MINUTE_SECONDS;
    return `${mins}分${secs}秒`;
  }
  if (locale === 'es') {
    if (rounded < MINUTE_SECONDS) return `${rounded} s`;
    if (rounded % MINUTE_SECONDS === 0) return `${rounded / MINUTE_SECONDS} min`;
    const mins = Math.floor(rounded / MINUTE_SECONDS);
    const secs = rounded % MINUTE_SECONDS;
    return `${mins} min ${secs} s`;
  }
  if (rounded < MINUTE_SECONDS) {
    return `${rounded} sec`;
  }
  if (rounded % MINUTE_SECONDS === 0) {
    return `${rounded / MINUTE_SECONDS} min`;
  }
  const mins = Math.floor(rounded / MINUTE_SECONDS);
  const secs = rounded % MINUTE_SECONDS;
  return `${mins}m ${secs}s`;
}

function isOneMinute(seconds: number): boolean {
  return Math.abs(seconds - MINUTE_SECONDS) <= CAP_EPSILON;
}

/**
 * Human-readable caption describing the band scale when non-default (anything other than uniform
 * `1 min / band`), or `""` when every band is an exact 60-second minute.
 */
export function formatTimerBandScaleCaption(
  durationSeconds: number,
  locale: DisplayLocale = 'en'
): string {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return '';
  const capacities = timerBandCapacities(durationSeconds);
  const first = capacities[0]!;
  const last = capacities[capacities.length - 1]!;

  if (capacities.length === 1) {
    return isOneMinute(first) ? '' : formatBandCapacity(first, locale);
  }
  if (Math.abs(first - last) <= CAP_EPSILON) {
    if (isOneMinute(first)) return '';
    const cap = formatBandCapacity(first, locale);
    if (locale === 'zhHans') return `${cap}/圈`;
    if (locale === 'es') return `${cap} / banda`;
    return `${cap} / band`;
  }
  const firstCap = formatBandCapacity(first, locale);
  const lastCap = formatBandCapacity(last, locale);
  if (locale === 'zhHans') return `内圈${firstCap} · 外圈${lastCap}`;
  if (locale === 'es') return `Bandas int. ${firstCap} · ext. ${lastCap}`;
  return `${firstCap} inner bands · outer ${lastCap}`;
}

/**
 * Plan proportional-area concentric rings from innermost (`index = 0`) to outermost (`N - 1`).
 *
 * Each band's annulus area is proportional to `capacitySeconds / durationSeconds` so colored area
 * tracks time linearly across every duration, and every band sweeps a full `0° ↔ 360°`.
 *
 * Progress conventions:
 * - `'empties'`: starts with every band `'full'` (`1`) and drains outside-in (`1 -> 0`).
 * - `'fills'`: starts with every band `'empty'` (`0`) and fills inside-out (`0 -> 1`).
 */
export function planTimerBands(
  durationSeconds: number,
  remainingSecs: number,
  direction: TimerDirection,
  options?: PlanTimerBandsOptions
): TimerBand[] {
  const safeDuration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const capacities = timerBandCapacities(safeDuration);
  const bandCount = capacities.length;

  const rInner = Math.max(0, finiteOr(options?.innerRadius, TIMER_INNER_RADIUS));
  const rOuter = Math.max(rInner, finiteOr(options?.outerRadius, TIMER_OUTER_RADIUS));
  const requestedGap = Math.max(0, finiteOr(options?.gap, 0));

  const rInnerSq = rInner * rInner;
  const areaSpan = Math.max(0, rOuter * rOuter - rInnerSq);

  const clampedRemaining = clamp(remainingSecs, 0, safeDuration);
  const clampedElapsed = safeDuration - clampedRemaining;

  const bands: TimerBand[] = [];
  let cumulativeAreaFraction = 0;
  let cumulativeCapacity = 0;

  for (let k = 0; k < bandCount; k += 1) {
    const capacity = capacities[k]!;
    const areaFraction = safeDuration > 0 ? capacity / safeDuration : 1 / bandCount;
    const rawR0 = Math.sqrt(rInnerSq + cumulativeAreaFraction * areaSpan);
    cumulativeAreaFraction = Math.min(1, cumulativeAreaFraction + areaFraction);
    const rawR1 = Math.sqrt(rInnerSq + cumulativeAreaFraction * areaSpan);
    const rawWidth = rawR1 - rawR0;
    const halfGap = Math.min(requestedGap / 2, rawWidth * 0.4);

    const innerRadius = k > 0 ? rawR0 + halfGap : rawR0;
    const outerRadius = k < bandCount - 1 ? rawR1 - halfGap : rawR1;

    const bandProgressSeconds =
      direction === 'empties'
        ? clamp(clampedRemaining - cumulativeCapacity, 0, capacity)
        : clamp(clampedElapsed - cumulativeCapacity, 0, capacity);
    cumulativeCapacity += capacity;

    const fillFraction = safeDuration > 0 && capacity > 0 ? clamp01(bandProgressSeconds / capacity) : 0;
    const state: TimerBandState =
      fillFraction <= 0 ? 'empty' : fillFraction >= 1 ? 'full' : 'active';

    bands.push({
      index: k,
      innerRadius,
      outerRadius,
      capacitySeconds: capacity,
      fillFraction,
      state
    });
  }

  return bands;
}

/**
 * Plan a solid-pie countdown sector clamped to `[0, 1]` and `[0, 360]`.
 *
 * `fraction` and `sweepDegrees` reflect `remainingFraction` in `'empties'` mode and
 * `elapsedFraction` in `'fills'` mode.
 */
export function planTimerPie(
  durationSeconds: number,
  remainingSecs: number,
  direction: TimerDirection
): TimerPiePlan {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return { fraction: 0, sweepDegrees: 0, remainingFraction: 0, elapsedFraction: 0 };
  }

  const clampedRemaining = clamp(remainingSecs, 0, durationSeconds);
  const remainingFraction = clamp01(clampedRemaining / durationSeconds);
  const elapsedFraction = clamp01(1 - remainingFraction);
  const fraction = direction === 'empties' ? remainingFraction : elapsedFraction;

  return {
    fraction,
    sweepDegrees: clamp(fraction * 360, 0, 360),
    remainingFraction,
    elapsedFraction
  };
}

/**
 * Whether the digital countdown readout should be shown: honours `preference`, and auto-enables
 * whenever bands are scaled (`> 60s/band`) or the timer is in its final minute (`<= 60s`).
 */
export function effectiveTimerShowDigital(
  preference: boolean,
  durationSeconds: number,
  remainingSecs: number
): boolean {
  if (preference) return true;
  if (timerBandStepSeconds(durationSeconds) > MINUTE_SECONDS) return true;
  return Number.isFinite(remainingSecs) && remainingSecs <= MINUTE_SECONDS;
}

function ceilWholeSeconds(remainingSecs: number): number {
  if (!Number.isFinite(remainingSecs) || remainingSecs <= 0) return 0;
  return Math.ceil(remainingSecs);
}

/**
 * Format remaining seconds for the dial readout (`MM:SS` under 1h, `H:MM:SS` at `>= 1h`),
 * rounding fractional seconds upward so `0.2s` renders `00:01` and `0` renders `00:00`.
 */
export function formatTimerReadout(remainingSecs: number): string {
  const { hours, minutes, seconds } = splitDuration(ceilWholeSeconds(remainingSecs));

  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/**
 * Format remaining seconds for the compact top-bar Skylight pill (`00:00` at 0, `:SS` under 1m,
 * `M:SS` under 1h, `H:MM:SS` at `>= 1h`).
 */
export function formatTimerPillReadout(remainingSecs: number): string {
  const total = ceilWholeSeconds(remainingSecs);
  if (total === 0) return '00:00';
  if (total < 60) return `:${pad2(total)}`;

  const { hours, minutes, seconds } = splitDuration(total);
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${minutes}:${pad2(seconds)}`;
}

/** Restart a timer from the full `state.durationSeconds` anchored to `now`. */
export function restartTimer(state: TimerState, now: Date): TimerState {
  return startTimer(state.durationSeconds, now);
}
