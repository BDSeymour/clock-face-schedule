/**
 * Fixture schedule for `?demo=1` and the local preview.
 *
 * Reached only in demo mode, which labels itself on screen — a display showing invented events has
 * to be obviously doing so. It ships to the deployed app on purpose: judging arc legibility means
 * judging it on the smart board, and waiting for the viewer's real day to contain a useful overlap
 * is not a plan.
 *
 * Chosen to exercise what is hardest to judge from a specification — a four-deep overlap, which is as
 * many rings as `maxRings` will open, carrying both a two-line title and a one-line one on rings that
 * divide the band four ways (#67), a title too long for its arc, an event short enough to need
 * the minimum-width floor, an event crossing each end of the rolling window (#25), a floating label
 * washed with a colour the palette itself fails contrast for once filled (⚫, #26/#27), a card
 * whose duration line is wider than its title (#35), and an event straddling `now` so the drain
 * (#28) is in the *default* picture rather than a state a reviewer has to know to ask for — the
 * mechanism by which masks that drained nothing survived two releases (#71, #76).
 *
 * Anchored to `windowStart` — the rolling window's own leading edge — rather than a fixed
 * `periodStart`, so the whole fixture lands inside whatever window is live the moment demo mode
 * loads, regardless of the time of day. The window is 11 hours (was 12), so "y" — the event
 * meant to cross the *trailing* edge — moved 15 minutes earlier to still cross it; every other
 * event already fit inside the shorter span unchanged. Because the window keeps moving with real
 * time after load, one copy of the fixture scrolls out of view over about thirteen hours, so
 * `recurringSampleEvents` tiles copies of it end to end rather than re-anchoring the one (#62).
 */
import type { ClockEventInput, DialScaleId } from "../shared/clock";

export function sampleEvents(windowStart: Date): ClockEventInput[] {
  const at = (hours: number, minutes: number) =>
    new Date(windowStart.getTime() + (hours * 60 + minutes) * 60_000).toISOString();
  const fallbackColor = "#3b82f6";

  return [
    // Already running when the window began — its leading end is the window's, not the event's.
    { id: "z", title: "⚪ Breakfast Club", startDate: at(-1, 10), endDate: at(0, 20), isAllDay: false, fallbackColor },
    // Four deep between 01:45 and 02:00 — the deepest stack the dial will open, so the rings here are
    // the thinnest it ever draws (15.56 units of a 75.92 band) and the case #67 and #70 are both about.
    // Was three deep; the fourth member is what makes the preview reach the geometry #67 added, since
    // a three-deep ring has room for a two-line stack without the cap binding.
    { id: "a", title: "🟢 🎮 Game Time", startDate: at(0, 30), endDate: at(2, 0), isAllDay: false, fallbackColor },
    { id: "b", title: "🔴 Deadline", startDate: at(1, 0), endDate: at(3, 0), isAllDay: false, fallbackColor },
    // A **one-line title on a four-deep ring**: 36 visual units against its ring's 48-character
    // budget. It keeps the full 4.36-unit font, because one line has radial room to spare — the room a
    // line that is not drawn does not get to take (#67).
    { id: "c", title: "🟣 Study Skills and Exam Revision Group", startDate: at(1, 30), endDate: at(2, 30), isAllDay: false, fallbackColor },
    // Innermost of the four, and the fixture's only **two-line title on a stacked ring** — every other
    // wrapping title here is on a lone arc, so nothing exercised text sized from a divided band
    // against an outline sized from the whole of it (#67). 45 visual units against the 44 its ring
    // gives, so it wraps by one word; well inside the 88 two lines can carry, so it stays on the arc
    // rather than overflowing to a card. This is the arc where the clearance cap binds hardest: the
    // stack's ink wants 5.45 units of half-height in the 4.12 the outline leaves, so the font yields
    // from 4.36 to 3.30 (#90 — it read 3.93 against the em box, and 3.59 against #89's offset).
    { id: "k", title: "🟠 Swimming Group B Kit Check and Coach Handover", startDate: at(1, 45), endDate: at(2, 45), isAllDay: false, fallbackColor },
    // Overlaps nothing — should keep the whole band despite the cluster above. Ends 55 minutes
    // before "j" starts, deliberately, so the stretch between them is empty *and inside* the
    // window — the one stress case the window-track (#25) exists to distinguish from the gap.
    { id: "d", title: "🟡 🍽️ Lunch", startDate: at(4, 30), endDate: at(5, 20), isAllDay: false, fallbackColor },
    // Straddles `now`, which is always fixture offset +3:00 — the fixture is seeded from
    // `getRollingWindow(new Date()).windowStart`, i.e. exactly `now − 3h`, so no other offset can
    // be the current time whatever the wall clock says. Without this event the *draining* state
    // (#28) never renders in demo mode at all, which is how masks that drained nothing survived
    // both #28 and #27 (#71). Yellow and 44 minutes on purpose: 22° clears the 20° title floor, so
    // the title renders on the arc rather than being promoted to a floating label that would
    // sidestep the question, and yellow takes a black title — 1.18:1 on the bare dial the drained
    // side exposes, so the title has to change colour across the seam. The title is long enough to
    // reach past the seam for the same reason: a short one sits entirely on the spent side and
    // never exercises the split. It overlaps "b" for thirty minutes and "k" for fifteen (2:30 to
    // 2:45), and a drained portion ends up beside a fully elapsed arc, which is the comparison a
    // viewer actually has to make.
    //
    // What keeps that safe is a property of the whole fixture rather than of this event's clashes:
    // peak concurrency anywhere in it is 4, at +1:45 where "a", "b", "c" and "k" run together, and
    // 4 is `maxRings`. Past the cap the dial does not open a fifth ring or drop the event — it
    // folds it onto the innermost one, at radii identical to a neighbour's, so the fifth arc is
    // drawn underneath and cannot be seen. That, not the cluster's thickness, is what the bound
    // buys; the thickness is `min(depth, maxRings)` and unchanged either way.
    //
    // It does not escape the cluster, though: overlapping "b" joins it, so `assignRings` reports
    // clusterDepth 4 for this arc and it renders at **15.56 units** — ring 0, shared with "a",
    // which it does not overlap — against the 75.92 a lone arc gets. So the drain the default
    // picture carries is the thinnest one the dial draws. Deliberate rather than a cost: the
    // hardest place to draw a drain is the useful default (#76), and `?now=04:15` puts one on a
    // 35.68-unit ring clear of the cluster for anyone judging drain geometry itself.
    { id: "n", title: "🟡 Tidy Up and Line Up", startDate: at(2, 30), endDate: at(3, 14), isAllDay: false, fallbackColor },
    // Sub-hour stress cases inside the 1-hour load window [+2:55, +3:50) (#212), placed after "n"
    // ends so peak cluster depth stays 4 on 12h while 1h gets a 1-min minimum span, 5-min
    // readable arc, 2-min emoji-only arc, and a ⚫ trailing-edge crosser.
    { id: "t", title: "🟠 Bell", startDate: at(3, 16), endDate: at(3, 17), isAllDay: false, fallbackColor },
    { id: "u", title: "🟡 🍎 Snack", startDate: at(3, 25), endDate: at(3, 30), isAllDay: false, fallbackColor },
    { id: "v", title: "🟤 🎨", startDate: at(3, 36), endDate: at(3, 38), isAllDay: false, fallbackColor },
    // Twenty-two minutes with a four-character title: 11° of arc against a three-character budget
    // on a lone ring, so it overflows onto a label whose duration line ("22 min", 6 units) is
    // *wider* than its title (4). Every other card here has a title wider than its duration, so nothing else
    // exercises a card that sizes itself to the trailing line rather than to the text (#35). Must
    // stay a lone arc to do that: on a two-deep ring the smaller font gives a 7-character budget,
    // "Yoga" fits, and there is no card at all.
    //
    // Sited in the empty in-window stretch after "d" rather than beside another label. Next to the
    // conference — the obvious free slot — its card landed *inside* that card, which is wide enough
    // at six o'clock to swallow it whole: #30's crowding, and nothing to do with the duration line,
    // so the fixture should not conflate the two.
    // Twenty-two rather than a round twenty because an exactly-20-minute event computes to
    // 9.999999999999943° and loses the 10° overflow floor to floating-point error, rendering no text
    // of any kind. Real, and not this change's to fix — see #69.
    { id: "j", title: "🔵 Yoga", startDate: at(6, 15), endDate: at(6, 37), isAllDay: false, fallbackColor },
    // ⚫ measures 1.32:1 on the band's own ground, so once elapsed its outline is invisible
    // without the neutral band beneath it. Placed clear of the cluster so the two stresses
    // stay separable, and sited across +3:50 so it is also a trailing-edge crosser on 1h.
    { id: "x", title: "⚫ Assembly", startDate: at(3, 46), endDate: at(4, 0), isAllDay: false, fallbackColor },
    // Short and ⚫-coloured, so it overflows into a floating label (#29): the one colour whose
    // wash and border are both load-bearing, since it is one of the two the palette itself fails
    // contrast for once drawn as a filled arc (#26/#27).
    { id: "w", title: "⚫ Staff Debrief and Planning", startDate: at(4, 0), endDate: at(4, 30), isAllDay: false, fallbackColor },
    // Ten minutes, held open by the minimum-span floor.
    { id: "e", title: "📚 Reading", startDate: at(8, 0), endDate: at(8, 10), isAllDay: false, fallbackColor },
    // 24 minutes is 12°: past the emoji floor, short of the title floor, and its title is the emoji
    // alone — the one shape that still draws a standalone radial glyph rather than inlining it.
    { id: "i", title: "🟤 ⚽", startDate: at(4, 2), endDate: at(4, 26), isAllDay: false, fallbackColor },
    // Long enough to be promoted to a floating label, and its emoji travels with the title rather
    // than staying on the arc — a glyph left behind overlapped this very card. Its 👩‍🏫 is also a ZWJ
    // sequence: one glyph across several code points, which must be charged as one emoji's width
    // and never sliced apart.
    { id: "f", title: "🔵 👩‍🏫 Parent Teacher Conference Planning Committee", startDate: at(9, 30), endDate: at(10, 40), isAllDay: false, fallbackColor },
    // Title wraps to two lines *and* carries an emoji — inline, so the wrap has to place the
    // glyph as part of the text rather than on its own radial line.
    { id: "g", title: "🟠 🎂 Reading and Snacks", startDate: at(6, 40), endDate: at(7, 55), isAllDay: false, fallbackColor },
    // A run of emoji, which must wrap as one token rather than scattering a glyph per line. Sited
    // in the clear gap between "Reading" and the conference so it does not deepen the cluster above.
    // The run is space-free after the first glyph, which is the worst case for the width heuristic:
    // only the *leading* emoji is stripped, so 🪀🎈 stay adjacent inside cleanTitle, and a line of
    // pure emoji gets none of the slack that over-charged plain characters usually provide.
    { id: "h", title: "🟣 🧸 🪀🎈 Free Play", startDate: at(8, 20), endDate: at(9, 25), isAllDay: false, fallbackColor },
    // Runs on past the window's end, so the dial must not claim it finishes there. Also the
    // fixture's last event, so under `recurringSampleEvents` it abuts the next copy's "z" exactly,
    // on the same ring and with no separator between them — the two read as separate arcs only
    // because 🟢 against ⚪ is a strong colour change. Recolouring either to the other's colour
    // would merge them into one apparent arc at every seam.
    { id: "y", title: "🟢 Aftercare", startDate: at(10, 50), endDate: at(13, 15), isAllDay: false, fallbackColor },
  ];
}

/**
 * A fixture and the tiling facts derived from it (#62, #212).
 *
 * One unified fixture now serves both the 12-hour and 1-hour scales (#212), so toggling `12h <-> 1h`
 * zooms into a strict subset of the exact same day's events. Deriving the period from the
 * fixture's own span lets consecutive copies abut cleanly without gaps or seam-induced concurrency.
 */
export interface DemoFixture {
  /** The fixture itself, seeded from the unified anchor. */
  events: (windowStart: Date) => ClockEventInput[];
  /** Minutes from the anchor to the fixture's earliest start and its latest end. */
  firstStartMinutes: number;
  lastEndMinutes: number;
  /**
   * How far apart consecutive copies sit — the fixture's own span, whatever it is.
   *
   * Derived rather than chosen, and that is the whole of why the tiling works. At exactly the span,
   * a copy's first event begins at the instant the previous copy's last event ends: the seam adds
   * no concurrency, so peak overlap stays the depth the fixture was authored around, and the 12h
   * window at load reaches neither neighbour, so the picture every screenshot judged is unchanged.
   */
  periodMinutes: number;
}

function demoFixtureOf(events: (windowStart: Date) => ClockEventInput[]): DemoFixture {
  const anchor = new Date(0);
  const minutesFromAnchor = (iso: string) => (new Date(iso).getTime() - anchor.getTime()) / 60_000;
  const seeded = events(anchor);

  const firstStartMinutes = Math.min(...seeded.map((event) => minutesFromAnchor(event.startDate)));
  const lastEndMinutes = Math.max(...seeded.map((event) => minutesFromAnchor(event.endDate)));

  return {
    events,
    firstStartMinutes,
    lastEndMinutes,
    periodMinutes: lastEndMinutes - firstStartMinutes,
  };
}

export const UNIFIED_FIXTURE = demoFixtureOf(sampleEvents);
export const TWELVE_HOUR_FIXTURE = UNIFIED_FIXTURE;
export const ONE_HOUR_FIXTURE = UNIFIED_FIXTURE;

/** The fixture the dial should draw at any scale — one unified day schedule (#212). */
export function demoFixture(_scale: DialScaleId): DemoFixture {
  return UNIFIED_FIXTURE;
}

/**
 * How far apart consecutive copies of the 12-hour fixture sit.
 *
 * Kept as a named export because the README's figures and the recurrence suite are both written
 * against this one fixture specifically; `DemoFixture.periodMinutes` is the general form.
 */
export const FIXTURE_PERIOD_MINUTES = TWELVE_HOUR_FIXTURE.periodMinutes;

/**
 * Which copies of `fixture` reach `[windowStart, windowEnd)`, as offsets in whole periods from the
 * load-time anchor.
 *
 * Usually one, two across a seam. `fixture-refresh.ts` re-emits only when this changes, so it must
 * be stable between advances rather than recomputed into a new-looking value every poll.
 *
 * A copy is bounded by its span, and a fixture need not be contiguous — the 12-hour one's largest
 * internal gap is 55 minutes. So a window narrower than that gap could be handed a copy with
 * nothing actually in view; that is the reason this returns candidate copies rather than claiming
 * each one is drawn. Worth noting the 1-hour fixture is the case that makes the caution concrete
 * and then defuses it: its window is 55 minutes, but its largest internal gap is one.
 */
export function fixtureCopyIndices(
  fixture: DemoFixture,
  anchor: Date,
  { windowStart, windowEnd }: { windowStart: Date; windowEnd: Date }
): number[] {
  const start = (windowStart.getTime() - anchor.getTime()) / 60_000;
  const end = (windowEnd.getTime() - anchor.getTime()) / 60_000;

  // Copy k spans [k·P + firstStart, k·P + lastEnd], and overlap is strict at both ends to match
  // filterEventsForPeriod — an event ending exactly at windowStart is not in view.
  const first = Math.floor((start - fixture.lastEndMinutes) / fixture.periodMinutes) + 1;
  const last = Math.ceil((end - fixture.firstStartMinutes) / fixture.periodMinutes) - 1;

  const indices: number[] = [];
  for (let index = first; index <= last; index += 1) indices.push(index);
  return indices;
}

/**
 * The fixture, recurring: every copy that reaches the given window (#62).
 *
 * A display left on `?demo=1` outlives one copy — the rolling window walks off the 12-hour fixture
 * in about thirteen hours and the dial goes blank, and off the 1-hour one inside the hour, since
 * that window is 55 minutes wide rather than eleven hours (#34). Re-anchoring the single copy to
 * the current window would fix the blankness by freezing the picture instead: the anchor is the
 * window's own start, so every event's offset from `now` would be constant and nothing would ever
 * elapse or drain (#76 measured that invariance). Tiling keeps time moving — events age out at the
 * leading edge exactly as they do now, and the next copy arrives at the trailing one.
 *
 * Copy 0 keeps its bare ids, because they reach the DOM as `data-testid="event-arc-<id>"` and are
 * what every existing reference to the fixture names.
 */
/**
 * Un-tiled all-day fixture event for the agenda panel's top band (#170).
 *
 * Kept outside `sampleEvents` (which drives timed dial recurrence spans and README's arc-count /
 * span guards) and emitted once per view in `recurringSampleEvents` so tiling timed copies across
 * seams never duplicates all-day events. Anchoring to `dayStart(shiftedAnchor)` over a 48h span
 * keeps the all-day event active across the entire calendar day of `now` without depending on
 * sub-second `now()` jitter during load (#152).
 */
export function sampleAllDayEvents(anchor: Date, copySuffix = ""): ClockEventInput[] {
  const dayStart = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, 0, 0, 0);
  const startDate = dayStart.toISOString();
  const endDate = new Date(dayStart.getTime() + 48 * 60 * 60_000).toISOString();
  return [
    {
      id: copySuffix ? `allday-1@${copySuffix}` : "allday-1",
      title: "🟣 🏫 Spirit Day",
      startDate,
      endDate,
      isAllDay: true,
      fallbackColor: "#3b82f6",
    },
  ];
}

export function recurringSampleEvents(
  fixture: DemoFixture,
  anchor: Date,
  view: { windowStart: Date; windowEnd: Date }
): ClockEventInput[] {
  const indices = fixtureCopyIndices(fixture, anchor, view);
  const tiled = indices.flatMap((index) => {
    const shifted = new Date(anchor.getTime() + index * fixture.periodMinutes * 60_000);
    return fixture.events(shifted).map((event) =>
      index === 0 ? event : { ...event, id: `${event.id}@${index}` }
    );
  });
  const firstIndex = indices[0] ?? 0;
  const firstShifted = new Date(anchor.getTime() + firstIndex * fixture.periodMinutes * 60_000);
  return [...sampleAllDayEvents(firstShifted), ...tiled];
}

