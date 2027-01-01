import { describe, expect, it } from "vitest";
import {
  formatCompactDate,
  formatFullDate,
  formatHeaderDate,
  formatLocaleDateTime,
  formatLocaleTime,
  formatNumericDate,
  isSameCalendarDay,
} from "./date-format";

// Tuesday, September 15, 2026 — 9:15:07 AM
const TUE_AM = new Date(2026, 8, 15, 9, 15, 7);
// Tuesday, September 15, 2026 — 11:59:30 PM
const TUE_PM = new Date(2026, 8, 15, 23, 59, 30);
// Sunday, January 4, 2026 — 12:00:00 AM
const MIDNIGHT = new Date(2026, 0, 4, 0, 0, 0);
// Wednesday, July 1, 2026 — 12:05:00 PM
const NOON = new Date(2026, 6, 1, 12, 5, 0);
const INVALID = new Date(Number.NaN);

describe("date-format (DT2-A / DT4-A)", () => {
  it("formats above-dial header dates with exact classroom wording for en, es, and zhHans", () => {
    expect(formatHeaderDate(TUE_AM, "en")).toBe("Tuesday, September 15");
    expect(formatHeaderDate(TUE_AM, "es")).toBe("martes, 15 de septiembre");
    expect(formatHeaderDate(TUE_AM, "zhHans")).toBe("9月15日 星期二");

    expect(formatHeaderDate(MIDNIGHT, "en")).toBe("Sunday, January 4");
    expect(formatHeaderDate(MIDNIGHT, "es")).toBe("domingo, 4 de enero");
    expect(formatHeaderDate(MIDNIGHT, "zhHans")).toBe("1月4日 星期日");
    expect(formatHeaderDate(INVALID, "en")).toBe("");
  });

  it("formats compact preview pill dates for en, es, and zhHans", () => {
    expect(formatCompactDate(TUE_AM, "en")).toBe("Tue, Sep 15");
    expect(formatCompactDate(TUE_AM, "es")).toBe("mar, 15 de sept");
    expect(formatCompactDate(TUE_AM, "zhHans")).toBe("9月15日 星期二");
    expect(formatCompactDate(INVALID, "es")).toBe("");
  });

  it("formats full dates with year for picker echo and cross-year details", () => {
    expect(formatFullDate(TUE_AM, "en")).toBe("Tuesday, September 15, 2026");
    expect(formatFullDate(TUE_AM, "es")).toBe("martes, 15 de septiembre de 2026");
    expect(formatFullDate(TUE_AM, "zhHans")).toBe("2026年9月15日 星期二");
    expect(formatFullDate(INVALID, "zhHans")).toBe("");
  });

  it("formats numeric dates in MDY (en), DMY (es), and YMD (zhHans) order", () => {
    expect(formatNumericDate(TUE_AM, "en")).toBe("9/15/2026");
    expect(formatNumericDate(TUE_AM, "es")).toBe("15/9/2026");
    expect(formatNumericDate(TUE_AM, "zhHans")).toBe("2026/9/15");
    expect(formatNumericDate(INVALID, "en")).toBe("");
  });

  it("formats prose times respecting both timeFormat and locale, with optional seconds", () => {
    expect(formatLocaleTime(TUE_AM, "12h", "en")).toBe("9:15 AM");
    expect(formatLocaleTime(TUE_AM, "12h", "es")).toBe("9:15 a. m.");
    expect(formatLocaleTime(TUE_AM, "12h", "zhHans")).toBe("上午9:15");
    expect(formatLocaleTime(TUE_AM, "24h", "en")).toBe("09:15");
    expect(formatLocaleTime(TUE_AM, "24h", "es")).toBe("09:15");
    expect(formatLocaleTime(TUE_AM, "24h", "zhHans")).toBe("09:15");

    expect(formatLocaleTime(TUE_AM, "12h", "en", { seconds: true })).toBe("9:15:07 AM");
    expect(formatLocaleTime(TUE_AM, "12h", "es", { seconds: true })).toBe("9:15:07 a. m.");
    expect(formatLocaleTime(TUE_AM, "12h", "zhHans", { seconds: true })).toBe("上午9:15:07");
    expect(formatLocaleTime(TUE_AM, "24h", "en", { seconds: true })).toBe("09:15:07");

    expect(formatLocaleTime(TUE_PM, "12h", "en")).toBe("11:59 PM");
    expect(formatLocaleTime(TUE_PM, "12h", "es")).toBe("11:59 p. m.");
    expect(formatLocaleTime(TUE_PM, "12h", "zhHans")).toBe("下午11:59");
    expect(formatLocaleTime(MIDNIGHT, "12h", "en")).toBe("12:00 AM");
    expect(formatLocaleTime(MIDNIGHT, "24h", "zhHans")).toBe("00:00");
    expect(formatLocaleTime(NOON, "12h", "zhHans")).toBe("下午12:05");
    expect(formatLocaleTime(INVALID, "12h", "en")).toBe("");
  });

  it("formats combined date+time strings for numeric, compact, header, and full styles", () => {
    expect(formatLocaleDateTime(TUE_AM, "12h", "en", { dateStyle: "numeric" })).toBe(
      "9/15/2026 9:15 AM"
    );
    expect(formatLocaleDateTime(TUE_AM, "12h", "es", { dateStyle: "numeric" })).toBe(
      "15/9/2026 9:15 a. m."
    );
    expect(formatLocaleDateTime(TUE_AM, "12h", "zhHans", { dateStyle: "numeric" })).toBe(
      "2026/9/15 上午9:15"
    );
    expect(formatLocaleDateTime(TUE_AM, "24h", "es", { dateStyle: "numeric", seconds: true })).toBe(
      "15/9/2026 09:15:07"
    );
    expect(formatLocaleDateTime(TUE_AM, "12h", "es", { dateStyle: "compact" })).toBe(
      "mar, 15 de sept · 9:15 a. m."
    );
    expect(formatLocaleDateTime(TUE_AM, "12h", "zhHans", { dateStyle: "full" })).toBe(
      "2026年9月15日 星期二 · 上午9:15"
    );
    expect(formatLocaleDateTime(TUE_AM, "24h", "en", { dateStyle: "header" })).toBe(
      "Tuesday, September 15 · 09:15"
    );
    expect(formatLocaleDateTime(INVALID, "12h", "en")).toBe("");
  });

  it("compares local calendar days accurately", () => {
    expect(isSameCalendarDay(TUE_AM, TUE_PM)).toBe(true);
    expect(isSameCalendarDay(TUE_AM, NOON)).toBe(false);
    expect(isSameCalendarDay(TUE_AM, new Date(2027, 8, 15, 9, 15, 7))).toBe(false);
  });
});
