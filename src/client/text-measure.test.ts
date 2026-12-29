import { describe, expect, it, vi } from "vitest";
import { proportionalTextWidth } from "../shared/clock";
import { type CanvasTextMeasurerContext, createCanvasTextMeasurer } from "./text-measure";

describe("createCanvasTextMeasurer (#230)", () => {
  it("measures at canonical 100px, scales linearly to fontSize, and caches per (weight, text)", () => {
    const fontsSet: string[] = [];
    const measureText = vi.fn((text: string) => ({ width: text.length * 48 }));
    let currentFont = "";
    const fakeCtx: CanvasTextMeasurerContext = {
      get font() {
        return currentFont;
      },
      set font(value: string) {
        currentFont = value;
        fontsSet.push(value);
      },
      measureText,
    };

    const measure = createCanvasTextMeasurer("system-ui, sans-serif", () => fakeCtx);

    expect(measure("Lunch", 20)).toBeCloseTo((5 * 48 * 20) / 100, 6);
    // Different fontSize reuses the exact cached em width without re-measuring.
    expect(measure("Lunch", 14)).toBeCloseTo((5 * 48 * 14) / 100, 6);
    expect(measureText).toHaveBeenCalledTimes(1);
    expect(fontsSet).toEqual(["100px system-ui, sans-serif"]);

    // Semibold 600 superscript uses a distinct cache key and updates ctx.font once.
    expect(measure("A", 12, 600)).toBeCloseTo((48 * 12) / 100, 6);
    expect(measure("A", 10, 600)).toBeCloseTo((48 * 10) / 100, 6);
    expect(measureText).toHaveBeenCalledTimes(2);
    expect(fontsSet).toEqual(["100px system-ui, sans-serif", "600 100px system-ui, sans-serif"]);
  });

  it("falls back cleanly to proportionalTextWidth when Canvas 2D is unavailable or returns non-positive width", () => {
    const noCtx = createCanvasTextMeasurer("system-ui", () => null);
    expect(noCtx("Tidy Up and Line Up", 21.2576)).toBeCloseTo(
      proportionalTextWidth("Tidy Up and Line Up", 21.2576),
      6
    );
    expect(noCtx("A", 12, 600)).toBeCloseTo(proportionalTextWidth("A", 12, 600), 6);

    const zeroCtx: CanvasTextMeasurerContext = {
      font: "",
      measureText: () => ({ width: 0 }),
    };
    const zeroMeasure = createCanvasTextMeasurer("system-ui", () => zeroCtx);
    expect(zeroMeasure("Lunch", 20)).toBeCloseTo(proportionalTextWidth("Lunch", 20), 6);
  });

  it("returns 0 for empty strings or non-positive font sizes without touching canvas", () => {
    const getContext = vi.fn(() => null);
    const measure = createCanvasTextMeasurer("system-ui", getContext);

    expect(measure("", 20)).toBe(0);
    expect(measure("Lunch", 0)).toBe(0);
    expect(measure("Lunch", -10)).toBe(0);
    expect(getContext).not.toHaveBeenCalled();
  });
});
