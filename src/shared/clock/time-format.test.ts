import { describe, expect, it } from "vitest";

import {
  PERIOD_PREFIX_SCALE,
  SUPERSCRIPT_SCALE,
  TIME_FORMATS,
  formatClockTime,
  formatClockTimeRange,
  formatClockTimeRangeSegments,
  formatClockTimeSegments,
  timeSegmentsVisualWidth
} from "./time-format";

function localTime(hours: number, minutes: number, day = 18): Date {
  return new Date(2026, 7, day, hours, minutes, 0, 0);
}

describe("TIME_FORMATS", () => {
  it("lists 12h and 24h in canonical order", () => {
    expect(TIME_FORMATS).toEqual(["12h", "24h"]);
  });
});

describe("24h formatting", () => {
  it.each([
    [0, 0, "00:00"],
    [0, 5, "00:05"],
    [9, 0, "09:00"],
    [12, 0, "12:00"],
    [12, 30, "12:30"],
    [13, 10, "13:10"],
    [23, 59, "23:59"]
  ])("formats %i:%i as zero-padded %s", (hours, minutes, expected) => {
    const date = localTime(hours, minutes);

    expect(formatClockTimeSegments(date, "24h")).toEqual([{ text: expected }]);
    expect(formatClockTime(date, "24h")).toBe(expected);
  });

  it.each([
    [localTime(9, 0), localTime(9, 45), "09:00–09:45"],
    [localTime(11, 30), localTime(12, 15), "11:30–12:15"],
    [localTime(13, 10), localTime(14, 25), "13:10–14:25"],
    [localTime(0, 5), localTime(0, 45), "00:05–00:45"],
    [localTime(23, 30, 18), localTime(0, 15, 19), "23:30–00:15"]
  ])("formats range as zero-padded HH:MM–HH:MM with en-dash", (start, end, expected) => {
    expect(formatClockTimeRangeSegments(start, end, "24h")).toEqual([{ text: expected }]);
    expect(formatClockTimeRange(start, end, "24h")).toBe(expected);
    expect(expected).toContain("\u2013");
  });
});

describe("12h single-time formatting", () => {
  it.each([
    [0, 0, "12:00", "A", "12:00ᴬ"],
    [0, 5, "12:05", "A", "12:05ᴬ"],
    [9, 0, "9:00", "A", "9:00ᴬ"],
    [11, 59, "11:59", "A", "11:59ᴬ"],
    [12, 0, "12:00", "P", "12:00ᴾ"],
    [12, 30, "12:30", "P", "12:30ᴾ"],
    [13, 10, "1:10", "P", "1:10ᴾ"],
    [23, 59, "11:59", "P", "11:59ᴾ"]
  ])("formats %i:%i as %s + superscript %s", (hours, minutes, clock, period, plain) => {
    const date = localTime(hours, minutes);

    expect(formatClockTimeSegments(date, "12h")).toEqual([
      { text: clock },
      { text: period, superscript: true }
    ]);
    expect(formatClockTime(date, "12h")).toBe(plain);
  });
});

describe("12h range formatting", () => {
  it.each([
    ["both AM", localTime(9, 0), localTime(9, 45), "9:00–9:45", "A", "9:00–9:45ᴬ"],
    ["midnight hour AM", localTime(0, 5), localTime(0, 45), "12:05–12:45", "A", "12:05–12:45ᴬ"],
    ["both PM", localTime(13, 10), localTime(14, 25), "1:10–2:25", "P", "1:10–2:25ᴾ"],
    ["noon to afternoon PM", localTime(12, 0), localTime(13, 30), "12:00–1:30", "P", "12:00–1:30ᴾ"]
  ])("places superscript only after the end time for same-half ranges (%s)", (_label, start, end, range, period, plain) => {
    expect(formatClockTimeRangeSegments(start, end, "12h")).toEqual([
      { text: range },
      { text: period, superscript: true }
    ]);
    expect(formatClockTimeRange(start, end, "12h")).toBe(plain);
  });

  it.each([
    [
      "AM to PM crossing noon",
      localTime(11, 30),
      localTime(12, 15),
      [
        { text: "11:30" },
        { text: "A", superscript: true },
        { text: "–12:15" },
        { text: "P", superscript: true }
      ],
      "11:30ᴬ–12:15ᴾ"
    ],
    [
      "PM to AM crossing midnight",
      localTime(23, 30, 18),
      localTime(0, 15, 19),
      [
        { text: "11:30" },
        { text: "P", superscript: true },
        { text: "–12:15" },
        { text: "A", superscript: true }
      ],
      "11:30ᴾ–12:15ᴬ"
    ],
    [
      "morning AM to afternoon PM",
      localTime(9, 0),
      localTime(13, 0),
      [
        { text: "9:00" },
        { text: "A", superscript: true },
        { text: "–1:00" },
        { text: "P", superscript: true }
      ],
      "9:00ᴬ–1:00ᴾ"
    ]
  ])("places superscript after each end for cross-half ranges (%s)", (_label, start, end, expectedSegments, plain) => {
    expect(formatClockTimeRangeSegments(start, end, "12h")).toEqual(expectedSegments);
    expect(formatClockTimeRange(start, end, "12h")).toBe(plain);
  });
});

describe("timeSegmentsVisualWidth", () => {
  it("uses 0.55× as the default superscript scale", () => {
    expect(SUPERSCRIPT_SCALE).toBe(0.55);
    expect(timeSegmentsVisualWidth(formatClockTimeSegments(localTime(9, 0), "12h"))).toBeCloseTo(
      4.55,
      6
    );
    expect(
      timeSegmentsVisualWidth(
        formatClockTimeRangeSegments(localTime(9, 0), localTime(9, 45), "12h")
      )
    ).toBeCloseTo(9.55, 6);
    expect(
      timeSegmentsVisualWidth(
        formatClockTimeRangeSegments(localTime(0, 5), localTime(0, 45), "12h")
      )
    ).toBeCloseTo(11.55, 6);
    expect(
      timeSegmentsVisualWidth(
        formatClockTimeRangeSegments(localTime(11, 30), localTime(12, 15), "12h")
      )
    ).toBeCloseTo(12.1, 6);
    expect(
      timeSegmentsVisualWidth(
        formatClockTimeRangeSegments(localTime(9, 0), localTime(9, 45), "24h")
      )
    ).toBe(11);
  });

  it("accepts a custom superscript scale", () => {
    const segments = formatClockTimeRangeSegments(localTime(11, 30), localTime(12, 15), "12h");

    expect(timeSegmentsVisualWidth(segments, 0.5)).toBe(12);
    expect(timeSegmentsVisualWidth(segments, 0)).toBe(11);
    expect(timeSegmentsVisualWidth(segments, -0.5)).toBe(11);
    expect(timeSegmentsVisualWidth(segments, Number.NaN)).toBeCloseTo(12.1, 6);
  });
});

describe("invalid dates", () => {
  const invalid = new Date(Number.NaN);

  it("returns empty segments and empty string", () => {
    expect(formatClockTimeSegments(invalid, "12h")).toEqual([]);
    expect(formatClockTimeSegments(invalid, "24h")).toEqual([]);
    expect(formatClockTime(invalid, "12h")).toBe("");
    expect(formatClockTimeRangeSegments(invalid, localTime(9, 0), "12h")).toEqual([]);
    expect(formatClockTimeRangeSegments(localTime(9, 0), invalid, "24h")).toEqual([]);
    expect(formatClockTimeRange(invalid, invalid, "12h")).toBe("");
    expect(timeSegmentsVisualWidth([])).toBe(0);
  });
});

describe("localized 12h formatting (#282 L3-A)", () => {
  it("formats Spanish 12h single, same-half, and cross-half ranges with lowercase superscripts", () => {
    expect(formatClockTimeSegments(localTime(9, 0), "12h", "es")).toEqual([
      { text: "9:00" },
      { text: "a", superscript: true }
    ]);
    expect(formatClockTime(localTime(9, 0), "12h", "es")).toBe("9:00ᵃ");
    expect(formatClockTime(localTime(14, 15), "12h", "es")).toBe("2:15ᵖ");

    expect(formatClockTimeRangeSegments(localTime(9, 0), localTime(9, 45), "12h", "es")).toEqual([
      { text: "9:00–9:45" },
      { text: "a", superscript: true }
    ]);
    expect(formatClockTimeRange(localTime(11, 30), localTime(12, 15), "12h", "es")).toBe(
      "11:30ᵃ–12:15ᵖ"
    );
    expect(formatClockTimeRange(localTime(14, 30), localTime(15, 15), "24h", "es")).toBe(
      "14:30–15:15"
    );
  });

  it("formats Mandarin 12h single, same-half, and cross-half ranges with 0.65x baseline-aligned prefixes", () => {
    expect(PERIOD_PREFIX_SCALE).toBe(0.65);

    expect(formatClockTimeSegments(localTime(9, 0), "12h", "zhHans")).toEqual([
      { text: "上午", scale: 0.65, fontWeight: 600 },
      { text: "9:00" }
    ]);
    expect(formatClockTime(localTime(9, 0), "12h", "zhHans")).toBe("上午9:00");
    expect(formatClockTime(localTime(14, 15), "12h", "zhHans")).toBe("下午2:15");

    expect(formatClockTimeRangeSegments(localTime(9, 0), localTime(10, 15), "12h", "zhHans")).toEqual([
      { text: "上午", scale: 0.65, fontWeight: 600 },
      { text: "9:00–10:15" }
    ]);
    expect(formatClockTimeRange(localTime(9, 0), localTime(10, 15), "12h", "zhHans")).toBe(
      "上午9:00–10:15"
    );

    expect(formatClockTimeRangeSegments(localTime(11, 30), localTime(12, 15), "12h", "zhHans")).toEqual([
      { text: "上午", scale: 0.65, fontWeight: 600 },
      { text: "11:30–" },
      { text: "下午", scale: 0.65, fontWeight: 600 },
      { text: "12:15" }
    ]);
    expect(formatClockTimeRange(localTime(11, 30), localTime(12, 15), "12h", "zhHans")).toBe(
      "上午11:30–下午12:15"
    );
    expect(formatClockTimeRange(localTime(14, 30), localTime(15, 15), "24h", "zhHans")).toBe(
      "14:30–15:15"
    );
  });

  it("counts fullwidth CJK prefix glyphs at CJK_WIDTH_UNITS × scale in timeSegmentsVisualWidth (#282)", () => {
    const cjkUnit = 1 / 0.6;
    const single = formatClockTimeSegments(localTime(9, 0), "12h", "zhHans");
    expect(timeSegmentsVisualWidth(single)).toBeCloseTo(2 * cjkUnit * PERIOD_PREFIX_SCALE + 4, 6);

    const cross = formatClockTimeRangeSegments(localTime(11, 30), localTime(12, 15), "12h", "zhHans");
    expect(timeSegmentsVisualWidth(cross)).toBeCloseTo(4 * cjkUnit * PERIOD_PREFIX_SCALE + 11, 6);
  });
});
