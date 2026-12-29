/**
 * Server-side persistence for an active countdown timer in `PropertiesService.getUserProperties()` (#276).
 *
 * Stored under `timer.active` — deliberately outside `pref.*` (`src/server/preferences.ts`) so
 * `resetPreferences()` never clears an active timer and timer updates never touch preferences.
 * Never uses `ScriptProperties`, keeping every user's active timer isolated.
 */
import {
  type PersistedActiveTimer,
  decodeActiveTimer,
  encodeActiveTimer,
} from "../shared/active-timer";
import type { PropertyBag } from "./preferences";

export const ACTIVE_TIMER_PROPERTY = "timer.active";

export type ActiveTimerStoreSource = () => PropertyBag;

const userPropertiesStore: ActiveTimerStoreSource = () => PropertiesService.getUserProperties();

/**
 * Read the user's persisted active timer, never throwing so `doGet` can template cleanly even when
 * `PropertiesService` is temporarily unreachable.
 */
export function readActiveTimer(
  acquire: ActiveTimerStoreSource = userPropertiesStore
): PersistedActiveTimer | null {
  try {
    const props = acquire().getProperties();
    return decodeActiveTimer(props[ACTIVE_TIMER_PROPERTY]);
  } catch (error) {
    console.error(`active timer unreadable, ignoring — ${(error as Error).message}`);
    return null;
  }
}

/** Validated, re-encoded active timer wire string for `doGet` to template into `Index.html`. */
export function activeTimerWire(acquire?: ActiveTimerStoreSource): string {
  return encodeActiveTimer(readActiveTimer(acquire));
}

/**
 * Validate and persist an active timer wire string from the browser.
 *
 * Untrusted client input is decoded and re-encoded through `shared/active-timer` before storage so
 * no unvalidated string can reach `PropertiesService`. An empty or invalid wire clears the stored
 * property rather than writing corrupt state.
 */
export function saveActiveTimer(
  wire: string,
  acquire: ActiveTimerStoreSource = userPropertiesStore
): string {
  const bag = acquire();
  const parsed = decodeActiveTimer(wire);
  if (!parsed) {
    const held = bag.getProperties();
    if (held[ACTIVE_TIMER_PROPERTY] !== undefined) {
      bag.deleteProperty(ACTIVE_TIMER_PROPERTY);
    }
    return "";
  }

  const cleanWire = encodeActiveTimer(parsed);
  bag.setProperties({ [ACTIVE_TIMER_PROPERTY]: cleanWire });
  return cleanWire;
}

/** Remove any stored active timer from the accessing user's properties. */
export function clearActiveTimer(
  acquire: ActiveTimerStoreSource = userPropertiesStore
): string {
  const bag = acquire();
  const held = bag.getProperties();
  if (held[ACTIVE_TIMER_PROPERTY] !== undefined) {
    bag.deleteProperty(ACTIVE_TIMER_PROPERTY);
  }
  return "";
}
