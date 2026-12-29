import { describe, expect, it } from "vitest";
import {
  type PersistedActiveTimer,
  decodeActiveTimer,
  encodeActiveTimer,
} from "./active-timer";

describe("active-timer wire format (#276)", () => {
  it("round-trips running and paused timer payloads over strictly HTML-safe characters", () => {
    const running: PersistedActiveTimer = {
      status: "running",
      durationSeconds: 300,
      bankedMs: 12_500,
      startedAtMs: 1_798_500_000_000,
      accentColor: "#EAB308",
    };
    const runningWire = encodeActiveTimer(running);
    expect(runningWire).toMatch(/^[A-Za-z0-9;=]*$/);
    expect(runningWire).toBe("st=running;d=300;b=12500;s=1798500000000;c=eab308");
    expect(decodeActiveTimer(runningWire)).toEqual({
      ...running,
      accentColor: "#eab308",
    });

    const paused: PersistedActiveTimer = {
      status: "paused",
      durationSeconds: 26,
      bankedMs: 8_000,
      startedAtMs: null,
    };
    const pausedWire = encodeActiveTimer(paused);
    expect(pausedWire).toMatch(/^[A-Za-z0-9;=]*$/);
    expect(pausedWire).toBe("st=paused;d=26;b=8000");
    expect(decodeActiveTimer(pausedWire)).toEqual(paused);
  });

  it.each([
    ["empty", ""],
    ["null", null],
    ["undefined", undefined],
    ["unknown status", "st=finished;d=300;b=0;s=1798500000000"],
    ["zero duration", "st=running;d=0;b=0;s=1798500000000"],
    ["duration above 12h", "st=running;d=43201;b=0;s=1798500000000"],
    ["negative banked", "st=paused;d=60;b=-500"],
    ["banked past duration", "st=paused;d=60;b=60001"],
    ["running without start timestamp", "st=running;d=60;b=0"],
    ["running with zero start timestamp", "st=running;d=60;b=0;s=0"],
    ["malformed accent color", "st=paused;d=60;b=0;c=red"],
    ["HTML injection in color", 'st=paused;d=60;b=0;c="><script>'],
  ])("fails closed to null on %s", (_label, wire) => {
    expect(decodeActiveTimer(wire)).toBeNull();
  });

  it("encodes invalid payloads as empty string", () => {
    expect(encodeActiveTimer(null)).toBe("");
    expect(
      encodeActiveTimer({
        status: "running",
        durationSeconds: 0,
        bankedMs: 0,
        startedAtMs: 1_798_500_000_000,
      })
    ).toBe("");
    expect(
      encodeActiveTimer({
        status: "running",
        durationSeconds: 60,
        bankedMs: 0,
        startedAtMs: null,
      })
    ).toBe("");
  });
});
