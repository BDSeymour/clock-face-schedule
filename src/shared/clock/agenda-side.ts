/**
 * Dynamic left/right agenda panel placement with hysteresis (#172, Decision #4 P2).
 *
 * Counts visible upcoming agenda events in the right `[0°, 180°)` vs left `[180°, 360°)`
 * semicircles on the active dial scale, flipping from the current side only when the opposite
 * semicircle leads by at least `AGENDA_SIDE_HYSTERESIS` (`2`) so events crossing 12:00 or 6:00
 * never cause the panel to flap.
 */
import {
  angleForTime,
  eventsToClockEvents,
  filterEventsForPeriod,
  normaliseAngle
} from './clock-utils';
import type { ClockEventInput } from './types';

export const AGENDA_SIDES = ['auto', 'right', 'left'] as const;

export type AgendaSide = 'auto' | 'right' | 'left';
export type ResolvedAgendaSide = 'right' | 'left';

/** Minimum event-count lead required to flip sides in `'auto'` mode. */
export const AGENDA_SIDE_HYSTERESIS = 2;

export interface ChooseAgendaSideParams {
  preference: AgendaSide;
  currentSide?: ResolvedAgendaSide;
  upcomingAngles: readonly number[];
}

/** Choose which side of the dial (`'right'` or `'left'`) the agenda panel occupies. */
export function chooseAgendaSide({
  preference,
  currentSide = 'right',
  upcomingAngles
}: ChooseAgendaSideParams): ResolvedAgendaSide {
  if (preference === 'right' || preference === 'left') return preference;

  let rightCount = 0;
  let leftCount = 0;

  for (const angle of upcomingAngles) {
    if (!Number.isFinite(angle)) continue;
    if (normaliseAngle(angle) < 180) {
      rightCount += 1;
    } else {
      leftCount += 1;
    }
  }

  if (currentSide === 'right') {
    return leftCount - rightCount >= AGENDA_SIDE_HYSTERESIS ? 'left' : 'right';
  }
  return rightCount - leftCount >= AGENDA_SIDE_HYSTERESIS ? 'right' : 'left';
}

/**
 * Compute normalised `[0°, 360°)` midpoint bearings on the active dial scale for the upcoming
 * non-all-day events listed in `visibleIds`.
 *
 * When `windowStart` and `windowEnd` are supplied, narrows to events overlapping the active dial
 * window and uses clamped arc midpoints from `eventsToClockEvents`, matching the drawn arcs.
 */
export function agendaUpcomingMidpointAngles(
  events: readonly ClockEventInput[],
  now: Date,
  visibleIds: ReadonlySet<string>,
  periodStart: Date,
  periodMinutes: number,
  windowStart?: Date,
  windowEnd?: Date
): number[] {
  if (!Number.isFinite(periodMinutes) || !(periodMinutes > 0)) return [];

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs) || !Number.isFinite(periodStart.getTime())) return [];

  const upcomingVisible = events.filter(
    (event) =>
      !event.isAllDay &&
      visibleIds.has(event.id) &&
      new Date(event.endDate).getTime() > nowMs
  );

  if (upcomingVisible.length === 0) return [];

  if (windowStart !== undefined && windowEnd !== undefined) {
    const inWindow = filterEventsForPeriod(upcomingVisible, windowStart, windowEnd);
    const angles: number[] = [];
    for (const event of eventsToClockEvents(
      inWindow,
      periodStart,
      windowStart,
      windowEnd,
      periodMinutes
    )) {
      const mid = (event.startAngle + event.endAngle) / 2;
      if (Number.isFinite(mid)) angles.push(normaliseAngle(mid));
    }
    return angles;
  }

  const angles: number[] = [];
  for (const event of upcomingVisible) {
    const startAngle = angleForTime(new Date(event.startDate), periodStart, periodMinutes);
    const endAngle = angleForTime(new Date(event.endDate), periodStart, periodMinutes);
    const mid = (startAngle + endAngle) / 2;
    if (Number.isFinite(mid)) angles.push(normaliseAngle(mid));
  }
  return angles;
}

/**
 * Stable membership key for the event ids named in the agenda panel, used to detect panel column
 * shifts between minute boundaries.
 */
export function panelNamedKey(panelNamed: ReadonlySet<string>): string {
  return [...panelNamed].sort().join('\n');
}
