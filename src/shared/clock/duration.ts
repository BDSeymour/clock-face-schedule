/**
 * An event's duration as text — the second channel #35 gives duration, so it is readable rather
 * than only comparable.
 *
 * Angular extent is the only channel today and it is the saturated one: thickness means overlap
 * depth, colour means identity. Worse, `MIN_ARC_DEGREES` draws everything under 15 minutes at the
 * same 7.5°, so the shortest events carry no duration signal at all.
 */

import type { DisplayLocale } from './locale';

/** Minutes in an hour, named because the unit switch below is the whole decision. */
const MINUTES_PER_HOUR = 60;

/**
 * Format a duration in minutes for the given display locale (#35, #282 L5-A).
 *
 * The unit switch mirrors the dial's own: a clock face reads minutes below an hour and hours above,
 * which is what the two hands are, so the text splits where the face splits rather than at a
 * threshold invented for it.
 *
 * - `en`: `45 min`, `1 hr`, `1 hr 30` (trailing minutes unlabelled for compact arc/card budgets)
 * - `es`: RAE/SI symbols without periods — `45 min`, `1 h`, `1 h 30`
 * - `zhHans`: natural Mandarin — `45分钟`, `1小时`, `1小时30分`
 *
 * Returns an empty string for anything that does not round to at least a minute, so callers can
 * treat "no duration worth stating" and "no room to state it" the same way.
 */
export function formatEventDuration(minutes: number, locale: DisplayLocale = 'en'): string {
  if (!Number.isFinite(minutes)) return '';
  const whole = Math.round(minutes);
  if (whole < 1) return '';

  const hours = Math.floor(whole / MINUTES_PER_HOUR);
  const remainder = whole % MINUTES_PER_HOUR;

  if (locale === 'zhHans') {
    if (whole < MINUTES_PER_HOUR) return `${whole}分钟`;
    return remainder === 0 ? `${hours}小时` : `${hours}小时${remainder}分`;
  }

  if (locale === 'es') {
    if (whole < MINUTES_PER_HOUR) return `${whole} min`;
    return remainder === 0 ? `${hours} h` : `${hours} h ${remainder}`;
  }

  if (whole < MINUTES_PER_HOUR) return `${whole} min`;
  return remainder === 0 ? `${hours} hr` : `${hours} hr ${remainder}`;
}
