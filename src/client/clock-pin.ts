/**
 * Where the pinned clock's two values come from, on both of the ways this page gets served.
 *
 * The deployed app runs in an HtmlService iframe on a rotating `googleusercontent.com` origin, so
 * the browser never sees the URL the viewer typed — which is why `doGet` templates `demo` onto the
 * mount as `data-demo` rather than the client reading `location.search`. The same applies here.
 *
 * `build/preview.html` has no server at all: the build resolves the includes and strips the
 * scriptlets, so the templated attributes arrive **empty** and the query string is the only source
 * left. Both paths matter, and empty is the common case rather than an edge one.
 */
import {
  type ClockPin,
  type DialScaleId,
  TWELVE_HOUR_SCALE,
  dialWindow,
  getDayStart,
  parseClockPin
} from "../shared/clock";

/** Empty is absent: a stripped `data-now="<?= pinnedNow ?>"` leaves the attribute behind. */
function firstPresent(...values: (string | null | undefined)[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

/**
 * Read the pin from the page. The templated attributes win, so a deployed URL cannot be overridden
 * by whatever the sandbox iframe happens to carry.
 */
export function readClockPin(
  mount: HTMLElement | null,
  search: string,
  reference: Date
): ClockPin | null {
  const query = new URLSearchParams(search);

  return parseClockPin(
    firstPresent(mount?.dataset["now"], query.get("now")),
    firstPresent(mount?.dataset["freeze"], query.get("freeze")),
    reference
  );
}

/**
 * Where the demo fixture's `at(h, m)` offsets are measured from.
 *
 * Belongs to the pin rather than to the fixture, because it is the pin that has to *mean*
 * something. Unpinned, #25 anchors the fixture to the 12-hour rolling window's own start so the
 * whole thing lands inside whatever window is live at load — but that start is `now − 3h`, so every
 * event's offset relative to `now` is a constant and the elapsed / in-progress / future partition
 * is invariant under any value of `?now`. Pinning the clock would rotate the picture and change
 * nothing about the states, which are the reason for pinning it.
 *
 * So a **displaced** clock anchors the fixture to that day's midnight instead. The offsets then
 * read as clock times and the pinned time of day becomes the phase between `now` and the anchor.
 * The two rules coincide at 03:00, where midnight *is* `now − 3h`, which makes the unpinned
 * picture "as if pinned to 03:00" rather than a third behaviour.
 *
 * **Scale-invariant (#212).** `_scale` is accepted for caller compatibility and deliberately
 * ignored: toggling `12h <-> 1h` must zoom into a strict subset of the exact same day's events
 * rather than shifting the anchor by 2h 55m when unpinned.
 *
 * **Displaced, not merely pinned.** `?freeze=1` alone holds the real clock still without moving
 * it, so re-anchoring for it would strip the dial to a single arc for no reason a viewer asked
 * for, because midnight anchoring puts the rest of the fixture behind the window.
 *
 * The figures are deliberately not restated here. README's "Pinning the clock" section carries
 * them for a reader, `clock-pin.test.ts` computes them, and a third copy in a comment is a copy
 * nothing checks — this one had already gone stale twice over by the time #103 counted them.
 */
export function fixtureAnchor(
  pin: ClockPin | null,
  now: Date,
  _scale: DialScaleId = "12h"
): Date {
  return pin?.displaced ? getDayStart(now) : dialWindow(now, TWELVE_HOUR_SCALE).windowStart;
}
