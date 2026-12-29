import { beforeEach, describe, expect, it, vi } from "vitest";
import { contrastRatio, pauseTimer, startTimer, tick } from "../../shared/clock";
import { resolveTimerAccent, timerFace } from "./timer-face";

function callbacks() {
  return {
    onPause: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onClear: vi.fn(),
    onDismiss: vi.fn(),
  };
}

describe("timerFace", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("renders equal-area bands with full annulus rings, sweeping active band, outer ticks, and center readout", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const state = startTimer(5 * 60, t0);
    const tMid = new Date("2026-08-17T10:00:30.000Z"); // 4:30 remaining -> 4 full + 1 half band

    const handle = timerFace({
      state,
      now: tMid,
      style: "bands",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    document.body.append(handle.element);

    const svgEl = handle.element.querySelector('[data-testid="timer-face-svg"]');
    expect(svgEl?.getAttribute("viewBox")).toBe("0 0 600 600");
    expect(svgEl?.getAttribute("role")).toBe("img");
    expect(svgEl?.getAttribute("aria-label")).toContain("04:30");

    // 5 track rings + 5 filled rings (4 full annulus + 1 180° arc).
    expect(handle.element.querySelectorAll('[data-testid^="timer-band-track-"]')).toHaveLength(5);
    const fills = handle.element.querySelectorAll('[data-testid^="timer-band-fill-"]');
    expect(fills).toHaveLength(5);
    expect(fills[0].getAttribute("fill-rule")).toBe("evenodd");
    expect(fills[0].getAttribute("fill")).toBe("#38bdf8");
    // Outermost active band sweeps clockwise from 12 o'clock (0° -> 180°) with single sector path.
    expect(fills[4].getAttribute("fill-rule")).toBeNull();
    expect(fills[4].getAttribute("d")).toContain("A ");

    // Outer 12/3/6/9 ticks.
    for (const angle of [0, 90, 180, 270]) {
      expect(handle.element.querySelector(`[data-testid="timer-outer-tick-${angle}"]`)).not.toBeNull();
    }

    // Center badge + digital readout; no band scale caption for 1 min/band.
    expect(handle.element.querySelector('[data-testid="timer-center-badge"]')?.tagName).toBe("circle");
    expect(handle.element.querySelector('[data-testid="timer-face-readout"]')?.textContent).toBe("04:30");
    expect(
      handle.element.querySelector('[data-testid="timer-band-scale"]')?.hasAttribute("hidden")
    ).toBe(true);
  });

  it("shows scaled band caption when duration > 9m and wider center badge pill for >= 1h", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const state = startTimer(90 * 60, t0);

    const handle = timerFace({
      state,
      now: t0,
      style: "bands",
      direction: "empties",
      showDigital: false, // auto-enabled by effectiveTimerShowDigital (> 60s/band)
      ...callbacks(),
    });
    document.body.append(handle.element);

    expect(handle.element.querySelector('[data-testid="timer-center-badge"]')?.tagName).toBe("rect");
    expect(handle.element.querySelector('[data-testid="timer-face-readout"]')?.textContent).toBe("1:30:00");

    const caption = handle.element.querySelector('[data-testid="timer-band-scale"]');
    expect(caption?.hasAttribute("hidden")).toBe(false);
    expect(caption?.textContent).toBe("10 min / band");
  });

  it("renders solid pie mode across full circle, partial sweep, and empty states", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const state = startTimer(120, t0);
    const cbs = callbacks();

    const handle = timerFace({
      state,
      now: t0,
      style: "pie",
      direction: "empties",
      showDigital: true,
      ...cbs,
    });
    document.body.append(handle.element);

    // Full circle at t=0 -> <circle> sector.
    const fullSector = handle.element.querySelector('[data-testid="timer-pie-sector"]');
    expect(fullSector?.tagName).toBe("circle");
    expect(fullSector?.getAttribute("fill")).toBe("#38bdf8");

    // Partial sweep at t=30s -> <path> sector.
    handle.update({
      state,
      now: new Date("2026-08-17T10:00:30.000Z"),
      style: "pie",
      direction: "empties",
      showDigital: true,
    });
    const partialSector = handle.element.querySelector('[data-testid="timer-pie-sector"]');
    expect(partialSector?.tagName).toBe("path");
    expect(partialSector?.getAttribute("d")).toContain("M 300 300");

    // Empty sweep in 'fills' at t=0 -> zero sector path.
    handle.update({
      state,
      now: t0,
      style: "pie",
      direction: "fills",
      showDigital: true,
    });
    expect(handle.element.querySelector('[data-testid="timer-pie-sector"]')).toBeNull();
    expect(handle.element.querySelector('[data-testid="timer-pie-bg"]')).not.toBeNull();
  });

  it("shows PAUSED subtitle and switches controls across running, paused, and calm-blue expired states", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const running = startTimer(120, t0);
    const cbs = callbacks();

    const handle = timerFace({
      state: running,
      now: t0,
      style: "bands",
      direction: "empties",
      showDigital: false, // suppressed above 60s when preference is false
      ...cbs,
    });
    document.body.append(handle.element);

    // Digital readout hidden when > 60s and showDigital=false.
    expect(handle.element.querySelector('[data-testid="timer-face-readout"]')).toBeNull();

    // Running controls: Pause, Restart, Clear.
    const pauseBtn = handle.element.querySelector('[data-testid="timer-btn-pause"]') as HTMLButtonElement;
    const restartBtn = handle.element.querySelector('[data-testid="timer-btn-restart"]') as HTMLButtonElement;
    const clearBtn = handle.element.querySelector('[data-testid="timer-btn-clear"]') as HTMLButtonElement;
    expect(pauseBtn).not.toBeNull();
    expect(restartBtn).not.toBeNull();
    expect(clearBtn).not.toBeNull();
    pauseBtn.click();
    restartBtn.click();
    clearBtn.click();
    expect(cbs.onPause).toHaveBeenCalledTimes(1);
    expect(cbs.onRestart).toHaveBeenCalledTimes(1);
    expect(cbs.onClear).toHaveBeenCalledTimes(1);

    // Paused state: PAUSED subtitle + Resume, Restart, Clear.
    const paused = pauseTimer(running, new Date("2026-08-17T10:00:15.000Z"));
    handle.update({
      state: paused,
      now: new Date("2026-08-17T10:00:15.000Z"),
      style: "bands",
      direction: "empties",
      showDigital: true,
    });
    expect(handle.element.querySelector('[data-testid="timer-face-status"]')?.textContent).toBe("PAUSED");
    const resumeBtn = handle.element.querySelector('[data-testid="timer-btn-resume"]') as HTMLButtonElement;
    expect(resumeBtn).not.toBeNull();
    expect(handle.element.querySelector('[data-testid="timer-btn-pause"]')).toBeNull();
    resumeBtn.click();
    expect(cbs.onResume).toHaveBeenCalledTimes(1);

    // Expired state: calm blue pulsing ring (never red), 00:00, TIME'S UP, Dismiss + Restart.
    const expired = tick(running, new Date("2026-08-17T10:02:00.000Z"));
    handle.update({
      state: expired,
      now: new Date("2026-08-17T10:02:00.000Z"),
      style: "bands",
      direction: "empties",
      showDigital: false, // auto-enabled at <= 60s
    });

    const ring = handle.element.querySelector('[data-testid="timer-expired-ring"]');
    expect(ring).not.toBeNull();
    expect(ring?.classList.contains("timer-expired-ring")).toBe(true);
    expect(ring?.getAttribute("stroke")).toBe("#38bdf8");
    expect(handle.element.querySelector('[data-testid="timer-face-readout"]')?.textContent).toBe("00:00");
    expect(handle.element.querySelector('[data-testid="timer-face-expired"]')?.textContent).toBe("TIME'S UP");

    const dismissBtn = handle.element.querySelector('[data-testid="timer-btn-dismiss"]') as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();
    expect(handle.element.querySelector('[data-testid="timer-btn-pause"]')).toBeNull();
    expect(handle.element.querySelector('[data-testid="timer-btn-clear"]')).toBeNull();
    dismissBtn.click();
    expect(cbs.onDismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps SVG markup strictly kebab-case without innerHTML", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const state = startTimer(180, t0);
    const handle = timerFace({
      state,
      now: new Date("2026-08-17T10:00:20.000Z"),
      style: "bands",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });

    const html = handle.element.innerHTML;
    expect(html).not.toContain("strokeWidth");
    expect(html).not.toContain("strokeOpacity");
    expect(html).not.toContain("fillRule");
    expect(html).not.toContain("textAnchor");
    expect(html).not.toContain("dominantBaseline");
  });

  it("derives contrast-safe timer accents (>= 4.5:1) for every palette color and applies them to bands, pie, and expired ring (#274)", () => {
    const palette = [
      "#EF4444", // red
      "#F97316", // orange
      "#EAB308", // yellow
      "#22C55E", // green
      "#3B82F6", // blue
      "#A855F7", // purple
      "#1F2937", // black
      "#F3F4F6", // white
      "#92400E", // brown
    ];

    for (const raw of palette) {
      const resolved = resolveTimerAccent(raw);
      expect(contrastRatio(resolved.accent, "#16181d")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(resolved.accent, "#0c0e12")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(resolved.foreground, resolved.accent)).toBeGreaterThanOrEqual(4.5);
    }

    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const state = startTimer(120, t0);
    const yellow = resolveTimerAccent("#EAB308");

    const bandsHandle = timerFace({
      state,
      now: t0,
      style: "bands",
      direction: "empties",
      showDigital: true,
      accentColor: "#EAB308",
      ...callbacks(),
    });
    expect(
      bandsHandle.element.querySelector('[data-testid="timer-band-fill-0"]')?.getAttribute("fill")
    ).toBe(yellow.accent);
    expect(bandsHandle.element.style.getPropertyValue("--timer-accent")).toBe(yellow.accent);
    expect(bandsHandle.element.style.getPropertyValue("--timer-accent-fg")).toBe(yellow.foreground);

    const expired = tick(state, new Date("2026-08-17T10:02:00.000Z"));
    bandsHandle.update({
      state: expired,
      now: new Date("2026-08-17T10:02:00.000Z"),
      style: "pie",
      direction: "empties",
      showDigital: true,
      accentColor: "#1F2937",
    });
    const darkResolved = resolveTimerAccent("#1F2937");
    expect(
      bandsHandle.element.querySelector('[data-testid="timer-expired-ring"]')?.getAttribute("stroke")
    ).toBe(darkResolved.accent);
    expect(darkResolved.accent).not.toBe("#1F2937");
  });

  it("empties clockwise ([90°, 360°] at 25% elapsed) and fills clockwise ([0°, 90°]) in both bands and pie (#270)", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");
    const t25 = new Date("2026-08-17T10:00:15.000Z"); // 25% elapsed of 60s -> 75% remaining (270° filled)
    const state = startTimer(60, t0);

    // Bands Empties: starts at 90° (3 o'clock: x = 300 + 240 = 540, y = 300), sweeps 270° (largeArc=1) to 360° (300, 60).
    const bandsEmpty = timerFace({
      state,
      now: t25,
      style: "bands",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    const bandEmptyD = bandsEmpty.element
      .querySelector('[data-testid="timer-band-fill-0"]')
      ?.getAttribute("d") ?? "";
    expect(bandEmptyD).toMatch(/^M 540 300 A 240 240 0 1 1 300 60 /);

    // Bands Fills: starts at 0° (12 o'clock: 300, 60), sweeps 90° (largeArc=0) to 90° (540, 300).
    const bandsFill = timerFace({
      state,
      now: t25,
      style: "bands",
      direction: "fills",
      showDigital: true,
      ...callbacks(),
    });
    const bandFillD = bandsFill.element
      .querySelector('[data-testid="timer-band-fill-0"]')
      ?.getAttribute("d") ?? "";
    expect(bandFillD).toMatch(/^M 300 60 A 240 240 0 0 1 540 300 /);

    // Pie Empties: M 300 300 L 540 300 A 240 240 0 1 1 300 60 Z.
    const pieEmpty = timerFace({
      state,
      now: t25,
      style: "pie",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    const pieEmptyD = pieEmpty.element
      .querySelector('[data-testid="timer-pie-sector"]')
      ?.getAttribute("d") ?? "";
    expect(pieEmptyD).toBe("M 300 300 L 540 300 A 240 240 0 1 1 300 60 Z");

    // Pie Fills: M 300 300 L 300 60 A 240 240 0 0 1 540 300 Z.
    const pieFill = timerFace({
      state,
      now: t25,
      style: "pie",
      direction: "fills",
      showDigital: true,
      ...callbacks(),
    });
    const pieFillD = pieFill.element
      .querySelector('[data-testid="timer-pie-sector"]')
      ?.getAttribute("d") ?? "";
    expect(pieFillD).toBe("M 300 300 L 300 60 A 240 240 0 0 1 540 300 Z");
  });

  it("subdivides sub-minute and remainder timers cleanly and adapts pie ticks (Option C + P2, #272)", () => {
    const t0 = new Date("2026-08-17T10:00:00.000Z");

    // 26s sub-minute bands: 1 full annulus ring at t=0, caption "26 sec".
    const subBands = timerFace({
      state: startTimer(26, t0),
      now: t0,
      style: "bands",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    expect(subBands.element.querySelectorAll('[data-testid^="timer-band-track-"]')).toHaveLength(1);
    expect(
      subBands.element.querySelector('[data-testid="timer-band-fill-0"]')?.getAttribute("fill-rule")
    ).toBe("evenodd");
    expect(subBands.element.querySelector('[data-testid="timer-band-scale"]')?.textContent).toBe("26 sec");

    // 26s sub-minute pie: 26 ticks (1 per second), 0° quarter emphasized.
    const subPie = timerFace({
      state: startTimer(26, t0),
      now: t0,
      style: "pie",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    expect(subPie.element.querySelectorAll("line")).toHaveLength(26);
    expect(subPie.element.querySelector('[data-testid="timer-outer-tick-0"]')).not.toBeNull();

    // 12m (720s) bands: 3 full rings [300, 300, 120] and caption "5 min inner bands · outer 2 min".
    const twelveMinBands = timerFace({
      state: startTimer(720, t0),
      now: t0,
      style: "bands",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    expect(twelveMinBands.element.querySelectorAll('[data-testid^="timer-band-track-"]')).toHaveLength(3);
    for (let i = 0; i < 3; i += 1) {
      expect(
        twelveMinBands.element
          .querySelector(`[data-testid="timer-band-fill-${i}"]`)
          ?.getAttribute("fill-rule")
      ).toBe("evenodd");
    }
    expect(
      twelveMinBands.element.querySelector('[data-testid="timer-band-scale"]')?.textContent
    ).toBe("5 min inner bands · outer 2 min");

    // > 60s pie: exactly 12 clean ticks (4 quarters + 8 majors).
    const longPie = timerFace({
      state: startTimer(300, t0),
      now: t0,
      style: "pie",
      direction: "empties",
      showDigital: true,
      ...callbacks(),
    });
    expect(longPie.element.querySelectorAll("line")).toHaveLength(12);
    for (const angle of [0, 90, 180, 270]) {
      expect(longPie.element.querySelector(`[data-testid="timer-outer-tick-${angle}"]`)).not.toBeNull();
    }
  });
});
