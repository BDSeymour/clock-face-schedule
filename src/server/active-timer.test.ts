import { describe, expect, it, vi } from "vitest";
import {
  ACTIVE_TIMER_PROPERTY,
  activeTimerWire,
  clearActiveTimer,
  readActiveTimer,
  saveActiveTimer,
} from "./active-timer";
import { type PropertyBag, resetPreferences } from "./preferences";

function memoryBag(initial: Record<string, string> = {}): PropertyBag & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getProperties: () => ({ ...data }),
    setProperties: (props) => {
      Object.assign(data, props);
    },
    deleteProperty: (key) => {
      delete data[key];
    },
  };
}

describe("server active timer store (#276)", () => {
  it("saves validated re-encoded wires under timer.active, reads them back, and clears cleanly", () => {
    const user = memoryBag();
    const acquire = () => user;

    const saved = saveActiveTimer("st=running;d=300;b=15000;s=1798500000000;c=EAB308;extra=ignored", acquire);
    expect(saved).toBe("st=running;d=300;b=15000;s=1798500000000;c=eab308");
    expect(user.data[ACTIVE_TIMER_PROPERTY]).toBe(saved);
    expect(activeTimerWire(acquire)).toBe(saved);
    expect(readActiveTimer(acquire)).toEqual({
      status: "running",
      durationSeconds: 300,
      bankedMs: 15_000,
      startedAtMs: 1_798_500_000_000,
      accentColor: "#eab308",
    });

    // Clearing removes the key.
    expect(clearActiveTimer(acquire)).toBe("");
    expect(user.data[ACTIVE_TIMER_PROPERTY]).toBeUndefined();
    expect(activeTimerWire(acquire)).toBe("");
  });

  it("clears stored property when saveActiveTimer receives empty or invalid wire", () => {
    const user = memoryBag({
      [ACTIVE_TIMER_PROPERTY]: "st=paused;d=120;b=10000",
    });
    expect(saveActiveTimer("bogus", () => user)).toBe("");
    expect(user.data[ACTIVE_TIMER_PROPERTY]).toBeUndefined();
  });

  it("never throws from readActiveTimer / activeTimerWire when PropertiesService fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = () => {
      throw new Error("quota exceeded");
    };
    expect(readActiveTimer(broken)).toBeNull();
    expect(activeTimerWire(broken)).toBe("");
  });

  it("is untouched by resetPreferences() because it lives outside the pref.* namespace", () => {
    const user = memoryBag({
      "pref.dialScale": "1h",
      [ACTIVE_TIMER_PROPERTY]: "st=running;d=300;b=0;s=1798500000000",
    });
    const script = memoryBag();

    resetPreferences("dialScale;timerDurationSeconds", () => ({ user, script }));

    expect(user.data["pref.dialScale"]).toBeUndefined();
    expect(user.data[ACTIVE_TIMER_PROPERTY]).toBe("st=running;d=300;b=0;s=1798500000000");
  });
});
