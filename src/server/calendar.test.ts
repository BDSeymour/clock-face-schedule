import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClockEventInput } from "../shared/clock";
import { getEvents } from "./calendar";

interface FakeCalendarEvent {
  getId(): string;
  getTitle(): string;
  getStartTime(): { getTime(): number };
  getEndTime(): { getTime(): number };
  isAllDayEvent(): boolean;
  getColor(): string;
}

function makeFakeEvent(id: string, title: string, startIso: string, endIso: string): FakeCalendarEvent {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  return {
    getId: () => id,
    getTitle: () => title,
    getStartTime: () => ({ getTime: () => startMs }),
    getEndTime: () => ({ getTime: () => endMs }),
    isAllDayEvent: () => false,
    getColor: () => "",
  };
}

function installGlobals(options: {
  cachedValue?: string | null;
  events?: FakeCalendarEvent[];
  calendarColor?: string;
  noCalendar?: boolean;
}) {
  const store = new Map<string, string>();
  const start = "2027-01-01T00:00:00.000Z";
  const end = "2027-01-02T00:00:00.000Z";
  const key = `events:${start}:${end}`;
  if (options.cachedValue !== undefined && options.cachedValue !== null) {
    store.set(key, options.cachedValue);
  }

  const cache = {
    get: vi.fn((k: string) => store.get(k) ?? null),
    put: vi.fn((k: string, value: string, _ttl: number) => {
      store.set(k, value);
    }),
    remove: vi.fn((k: string) => {
      store.delete(k);
    }),
  };

  const calendar = options.noCalendar
    ? null
    : {
        getColor: vi.fn(() => options.calendarColor ?? "#0b8043"),
        getEvents: vi.fn(() => options.events ?? []),
      };

  vi.stubGlobal("CacheService", { getUserCache: () => cache });
  vi.stubGlobal("CalendarApp", { getDefaultCalendar: () => calendar });

  return { start, end, key, store, cache, calendar };
}

describe("getEvents cache behavior (#291)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns cached events when bypassCache is omitted or false", () => {
    const cachedEvent: ClockEventInput = {
      id: "cached-1",
      title: "Cached Block",
      startDate: "2027-01-01T09:00:00.000Z",
      endDate: "2027-01-01T10:00:00.000Z",
      isAllDay: false,
      fallbackColor: "#0b8043",
    };
    const { start, end, key, cache, calendar } = installGlobals({
      cachedValue: JSON.stringify([cachedEvent]),
      events: [makeFakeEvent("fresh-1", "Fresh Block", "2027-01-01T09:00:00.000Z", "2027-01-01T10:00:00.000Z")],
    });

    expect(getEvents(start, end)).toEqual([cachedEvent]);
    expect(getEvents(start, end, false)).toEqual([cachedEvent]);
    expect(cache.get).toHaveBeenCalledTimes(2);
    expect(cache.get).toHaveBeenCalledWith(key);
    expect(calendar?.getEvents).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("skips cache read, fetches fresh events, and overwrites cache when bypassCache is true", () => {
    const cachedEvent: ClockEventInput = {
      id: "stale-1",
      title: "Old Title",
      startDate: "2027-01-01T09:00:00.000Z",
      endDate: "2027-01-01T10:00:00.000Z",
      isAllDay: false,
      fallbackColor: "#0b8043",
    };
    const { start, end, key, cache, calendar, store } = installGlobals({
      cachedValue: JSON.stringify([cachedEvent]),
      events: [
        makeFakeEvent(
          "fresh-1",
          "Updated Title",
          "2027-01-01T09:00:00.000Z",
          "2027-01-01T10:00:00.000Z"
        ),
      ],
    });

    const fresh = getEvents(start, end, true);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].title).toBe("Updated Title");
    expect(cache.get).not.toHaveBeenCalled();
    expect(calendar?.getEvents).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledWith(key, JSON.stringify(fresh), 60);
    expect(JSON.parse(store.get(key) ?? "[]")).toEqual(fresh);

    // Subsequent normal read receives the freshly overwritten cache entry.
    expect(getEvents(start, end)).toEqual(fresh);
    expect(calendar?.getEvents).toHaveBeenCalledTimes(1);
  });

  it("skips cache write and removes any stale entry when payload exceeds CACHE_MAX_CHARS during bypassCache", () => {
    const staleEvent: ClockEventInput = {
      id: "stale-1",
      title: "Old Smaller Block",
      startDate: "2027-01-01T09:00:00.000Z",
      endDate: "2027-01-01T10:00:00.000Z",
      isAllDay: false,
      fallbackColor: "#0b8043",
    };
    const hugeTitle = "x".repeat(101 * 1024);
    const { start, end, key, store, cache, calendar } = installGlobals({
      cachedValue: JSON.stringify([staleEvent]),
      events: [
        makeFakeEvent(
          "huge-1",
          hugeTitle,
          "2027-01-01T09:00:00.000Z",
          "2027-01-01T10:00:00.000Z"
        ),
      ],
    });

    const result = getEvents(start, end, true);
    expect(result).toHaveLength(1);
    expect(calendar?.getEvents).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.remove).toHaveBeenCalledTimes(1);
    expect(cache.remove).toHaveBeenCalledWith(key);
    expect(store.has(key)).toBe(false);
  });

  it("throws when no default calendar is available", () => {
    const { start, end } = installGlobals({ noCalendar: true });
    expect(() => getEvents(start, end, true)).toThrow(/No default calendar/);
  });
});
