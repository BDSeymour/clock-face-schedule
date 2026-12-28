import { describe, expect, it } from "vitest";

import {
  AGENDA_SIDES,
  AGENDA_SIDE_HYSTERESIS,
  agendaUpcomingMidpointAngles,
  chooseAgendaSide,
  panelNamedKey
} from "./agenda-side";
import { dialOrigin, dialScale, dialWindow } from "./scale";
import type { ClockEventInput } from "./types";

function event(id: string, startIso: string, endIso: string, isAllDay = false): ClockEventInput {
  return {
    id,
    title: id,
    startDate: startIso,
    endDate: endIso,
    isAllDay,
    fallbackColor: "#3b82f6"
  };
}

describe("chooseAgendaSide", () => {
  it("exposes the closed set of agenda side values and hysteresis floor", () => {
    expect(AGENDA_SIDES).toEqual(["auto", "right", "left"]);
    expect(AGENDA_SIDE_HYSTERESIS).toBe(2);
  });

  it("always honours explicit right or left preferences regardless of event bearings", () => {
    expect(
      chooseAgendaSide({
        preference: "right",
        currentSide: "left",
        upcomingAngles: [200, 240, 280, 300]
      })
    ).toBe("right");

    expect(
      chooseAgendaSide({
        preference: "left",
        currentSide: "right",
        upcomingAngles: [20, 45, 90, 120]
      })
    ).toBe("left");
  });

  it("defaults to right when auto has no events or a tie", () => {
    expect(
      chooseAgendaSide({ preference: "auto", upcomingAngles: [] })
    ).toBe("right");

    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "right",
        upcomingAngles: [45, 90, 210, 300]
      })
    ).toBe("right");

    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "left",
        upcomingAngles: [45, 90, 210, 300]
      })
    ).toBe("left");
  });

  it("enforces >= 2 hysteresis when flipping from right to left and back", () => {
    // 1-event lead on left is below hysteresis -> stay right
    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "right",
        upcomingAngles: [60, 210, 240]
      })
    ).toBe("right");

    // 2-event lead on left clears hysteresis -> flip to left
    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "right",
        upcomingAngles: [60, 210, 240, 270]
      })
    ).toBe("left");

    // Once on left, a 1-event lead on right stays left (zero flapping near 12/6)
    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "left",
        upcomingAngles: [30, 60, 90, 210, 240]
      })
    ).toBe("left");

    // 2-event lead on right clears hysteresis -> flip back to right
    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "left",
        upcomingAngles: [30, 60, 90, 120, 210, 240]
      })
    ).toBe("right");
  });

  it("treats [0, 180) as right and [180, 360) as left across wrapped and negative bearings", () => {
    // 0, 360, 179.9 -> right; 180, 540, -10 (350) -> left
    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "right",
        upcomingAngles: [180, 540, -10]
      })
    ).toBe("left");

    expect(
      chooseAgendaSide({
        preference: "auto",
        currentSide: "left",
        upcomingAngles: [0, 360, 179.9, Number.NaN, Number.POSITIVE_INFINITY]
      })
    ).toBe("right");
  });
});

describe("agendaUpcomingMidpointAngles", () => {
  it("computes midpoint bearings on the 12h scale only for visible, non-all-day, non-ended events", () => {
    const now = new Date(2026, 0, 12, 3, 0, 0, 0);
    const scale = dialScale("12h");
    const periodStart = dialOrigin(now, scale);

    const events: ClockEventInput[] = [
      // Ended before now -> excluded
      event("ended", new Date(2026, 0, 12, 1, 0).toISOString(), new Date(2026, 0, 12, 3, 0).toISOString()),
      // All-day -> excluded
      event("allday", new Date(2026, 0, 12, 0, 0).toISOString(), new Date(2026, 0, 13, 0, 0).toISOString(), true),
      // Not in visibleIds -> excluded
      event("hidden", new Date(2026, 0, 12, 4, 0).toISOString(), new Date(2026, 0, 12, 5, 0).toISOString()),
      // Running across now: 02:30–03:30 -> midpoint 03:00 -> 90°
      event("running", new Date(2026, 0, 12, 2, 30).toISOString(), new Date(2026, 0, 12, 3, 30).toISOString()),
      // Future in left semicircle: 08:00–09:00 -> midpoint 08:30 -> 255°
      event("future", new Date(2026, 0, 12, 8, 0).toISOString(), new Date(2026, 0, 12, 9, 0).toISOString())
    ];

    const visibleIds = new Set(["ended", "allday", "running", "future"]);
    const angles = agendaUpcomingMidpointAngles(
      events,
      now,
      visibleIds,
      periodStart,
      scale.periodMinutes
    );

    expect(angles).toEqual([90, 255]);
  });

  it("narrows to the active dial window on the 1h scale and clamps boundary arcs", () => {
    const now = new Date(2026, 0, 12, 10, 10, 0, 0);
    const scale = dialScale("1h");
    const periodStart = dialOrigin(now, scale);
    const { windowStart, windowEnd } = dialWindow(now, scale); // 10:05 .. 11:00

    const events: ClockEventInput[] = [
      // Inside 1h window: 10:15–10:25 -> midpoint 10:20 -> 120°
      event("in-hour", new Date(2026, 0, 12, 10, 15).toISOString(), new Date(2026, 0, 12, 10, 25).toISOString()),
      // Outside 1h window (11:30–11:40) -> ignored when dial window bounds are provided
      event("later-hour", new Date(2026, 0, 12, 11, 30).toISOString(), new Date(2026, 0, 12, 11, 40).toISOString()),
      // Crosses windowEnd (10:40–11:20) -> clamped to 10:40–11:00 -> midpoint 10:50 -> 300°
      event("crossing", new Date(2026, 0, 12, 10, 40).toISOString(), new Date(2026, 0, 12, 11, 20).toISOString())
    ];

    const visibleIds = new Set(["in-hour", "later-hour", "crossing"]);
    const angles = agendaUpcomingMidpointAngles(
      events,
      now,
      visibleIds,
      periodStart,
      scale.periodMinutes,
      windowStart,
      windowEnd
    );

    expect(angles).toEqual([120, 300]);
  });

  it("maps an event crossing 12:00 (11:30–12:30) to 0° in the right semicircle", () => {
    const now = new Date(2026, 0, 12, 11, 0, 0, 0);
    const scale = dialScale("12h");
    const periodStart = dialOrigin(now, scale);
    const { windowStart, windowEnd } = dialWindow(now, scale);

    const crossing = event(
      "noon",
      new Date(2026, 0, 12, 11, 30).toISOString(),
      new Date(2026, 0, 12, 12, 30).toISOString()
    );
    const angles = agendaUpcomingMidpointAngles(
      [crossing],
      now,
      new Set(["noon"]),
      periodStart,
      scale.periodMinutes,
      windowStart,
      windowEnd
    );

    expect(angles).toEqual([0]);
    expect(chooseAgendaSide({ preference: "auto", currentSide: "left", upcomingAngles: angles })).toBe("left");
    expect(chooseAgendaSide({ preference: "auto", currentSide: "right", upcomingAngles: angles })).toBe("right");
  });

  it("returns empty for non-positive periodMinutes and skips invalid dates", () => {
    const now = new Date(2026, 0, 12, 9, 0, 0, 0);
    const scale = dialScale("12h");
    const periodStart = dialOrigin(now, scale);
    const visibleIds = new Set(["bad", "good"]);
    const events: ClockEventInput[] = [
      event("bad", "not-a-date", new Date(2026, 0, 12, 10, 0).toISOString()),
      event("good", new Date(2026, 0, 12, 9, 30).toISOString(), new Date(2026, 0, 12, 10, 30).toISOString())
    ];

    expect(agendaUpcomingMidpointAngles(events, now, visibleIds, periodStart, 0)).toEqual([]);
    expect(agendaUpcomingMidpointAngles(events, now, visibleIds, periodStart, -60)).toEqual([]);
    expect(agendaUpcomingMidpointAngles(events, now, visibleIds, periodStart, Number.NaN)).toEqual([]);
    expect(agendaUpcomingMidpointAngles(events, now, visibleIds, periodStart, scale.periodMinutes)).toEqual([300]);
  });
});

describe("panelNamedKey", () => {
  it("is the same key for the same members in a different order", () => {
    expect(panelNamedKey(new Set(["b", "a"]))).toBe(panelNamedKey(new Set(["a", "b"])));
  });

  it("separates members that a space-joined key would confuse", () => {
    expect(panelNamedKey(new Set(["a b", "c"]))).not.toBe(panelNamedKey(new Set(["a", "b c"])));
  });

  it("distinguishes an empty panel from a panel naming one event", () => {
    expect(panelNamedKey(new Set())).not.toBe(panelNamedKey(new Set(["a"])));
  });
});
