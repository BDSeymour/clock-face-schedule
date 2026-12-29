import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TIMER_MAX_DURATION_SECONDS,
  TIMER_MIN_DURATION_SECONDS,
  type TimerPopoverSettings,
  timerClearConfirmDialog,
  timerSetupPopover
} from "./timer-popover";

function defaultSettings(overrides: Partial<TimerPopoverSettings> = {}): TimerPopoverSettings {
  return {
    durationSeconds: 300,
    style: "bands",
    direction: "empties",
    showDigital: true,
    muted: false,
    ...overrides
  };
}

describe("timerSetupPopover", () => {
  const handles: { destroy(): void }[] = [];

  beforeEach(() => {
    document.body.textContent = "";
  });

  afterEach(() => {
    for (const handle of handles.splice(0)) {
      handle.destroy();
    }
  });

  it("renders dialog semantics, presets, readout, and initial option states", () => {
    const handle = timerSetupPopover({
      initial: defaultSettings(),
      onStart: vi.fn(),
      onClose: vi.fn()
    });
    handles.push(handle);
    document.body.append(handle.element);

    expect(handle.element.getAttribute("role")).toBe("dialog");
    expect(handle.element.getAttribute("aria-label")).toBe("Set timer");
    expect(handle.element.dataset["testid"]).toBe("timer-setup-popover");

    const presets = [...handle.element.querySelectorAll("[data-preset-minutes]")].map(
      (el) => (el as HTMLElement).dataset["presetMinutes"]
    );
    expect(presets).toEqual(["1", "2", "5", "10", "20"]);

    const readout = handle.element.querySelector('[data-testid="timer-popover-duration"]');
    expect(readout?.textContent).toBe("05:00");

    expect(
      handle.element.querySelector('[data-testid="timer-style-bands"]')?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      handle.element.querySelector('[data-testid="timer-style-pie"]')?.getAttribute("aria-pressed")
    ).toBe("false");
    expect(
      handle.element
        .querySelector('[data-testid="timer-direction-empties"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      handle.element
        .querySelector('[data-testid="timer-direction-fills"]')
        ?.getAttribute("aria-pressed")
    ).toBe("false");

    const digital = handle.element.querySelector(
      '[data-testid="timer-toggle-digital"]'
    ) as HTMLInputElement;
    const muted = handle.element.querySelector(
      '[data-testid="timer-toggle-muted"]'
    ) as HTMLInputElement;
    expect(digital.checked).toBe(true);
    expect(muted.checked).toBe(false);
  });

  it("preserves sub-minute initial durations and steps cleanly across [1, 43200] (#272)", () => {
    const onStart = vi.fn();
    const handle = timerSetupPopover({
      initial: defaultSettings({ durationSeconds: 26 }),
      onStart,
      onClose: vi.fn()
    });
    handles.push(handle);
    document.body.append(handle.element);

    const readout = handle.element.querySelector(
      '[data-testid="timer-popover-duration"]'
    ) as HTMLElement;
    const minus1m = handle.element.querySelector(
      '[data-testid="timer-step-minus-1m"]'
    ) as HTMLButtonElement;
    const minus15s = handle.element.querySelector(
      '[data-testid="timer-step-minus-15s"]'
    ) as HTMLButtonElement;
    const plus15s = handle.element.querySelector(
      '[data-testid="timer-step-plus-15s"]'
    ) as HTMLButtonElement;
    const plus1m = handle.element.querySelector(
      '[data-testid="timer-step-plus-1m"]'
    ) as HTMLButtonElement;

    // Sub-minute initial value (e.g. from Event Details) is preserved verbatim.
    expect(readout.textContent).toBe("00:26");
    expect(minus1m.getAttribute("aria-disabled")).toBe("false");

    // -15s stops cleanly on 00:15 before stepping down to the 00:01 floor.
    minus15s.click();
    expect(readout.textContent).toBe("00:15");
    minus15s.click();
    expect(readout.textContent).toBe("00:01");
    expect(minus1m.getAttribute("aria-disabled")).toBe("true");
    expect(minus15s.getAttribute("aria-disabled")).toBe("true");

    // Stepping below floor stays at 1s.
    minus15s.click();
    minus1m.click();
    expect(readout.textContent).toBe("00:01");

    // Step up by 15s and 1m -> 01:16 (76s), then preset 1 min and step down via 15s increments.
    plus15s.click();
    plus1m.click();
    expect(readout.textContent).toBe("01:16");
    expect(minus1m.getAttribute("aria-disabled")).toBe("false");

    const preset1 = handle.element.querySelector('[data-preset-minutes="1"]') as HTMLButtonElement;
    preset1.click();
    expect(readout.textContent).toBe("01:00");
    minus15s.click();
    expect(readout.textContent).toBe("00:45");
    minus15s.click();
    expect(readout.textContent).toBe("00:30");
    minus15s.click();
    expect(readout.textContent).toBe("00:15");

    // Preset 20 min sets 20:00.
    const preset20 = handle.element.querySelector('[data-preset-minutes="20"]') as HTMLButtonElement;
    preset20.click();
    expect(readout.textContent).toBe("20:00");
    expect(preset20.getAttribute("aria-pressed")).toBe("true");

    // Start submits updated duration.
    (handle.element.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ durationSeconds: 1200 })
    );

    // Zero or invalid initial value clamps to 00:01.
    const minHandle = timerSetupPopover({
      initial: defaultSettings({ durationSeconds: 0 }),
      onStart,
      onClose: vi.fn()
    });
    handles.push(minHandle);
    document.body.append(minHandle.element);
    expect(
      minHandle.element.querySelector('[data-testid="timer-popover-duration"]')?.textContent
    ).toBe("00:01");

    // Ceiling clamp at 12 hours (43200s -> 720:00).
    const maxHandle = timerSetupPopover({
      initial: defaultSettings({ durationSeconds: TIMER_MAX_DURATION_SECONDS - 15 }),
      onStart,
      onClose: vi.fn()
    });
    handles.push(maxHandle);
    document.body.append(maxHandle.element);
    const maxPlus1m = maxHandle.element.querySelector(
      '[data-testid="timer-step-plus-1m"]'
    ) as HTMLButtonElement;
    const maxReadout = maxHandle.element.querySelector(
      '[data-testid="timer-popover-duration"]'
    ) as HTMLElement;
    maxPlus1m.click();
    expect(maxReadout.textContent).toBe("720:00");
    expect(maxPlus1m.getAttribute("aria-disabled")).toBe("true");
    expect(TIMER_MIN_DURATION_SECONDS).toBe(1);
    expect(TIMER_MAX_DURATION_SECONDS).toBe(43_200);
  });

  it("toggles style, direction, digital readout, and mute, and calls onStart synchronously inside click", () => {
    const events: string[] = [];
    const onStart = vi.fn((settings: TimerPopoverSettings) => {
      events.push(`onStart:${settings.style}:${settings.direction}:${settings.showDigital}:${settings.muted}`);
    });

    const handle = timerSetupPopover({
      initial: defaultSettings(),
      onStart,
      onClose: vi.fn()
    });
    handles.push(handle);
    document.body.append(handle.element);

    (handle.element.querySelector('[data-testid="timer-style-pie"]') as HTMLButtonElement).click();
    (handle.element.querySelector('[data-testid="timer-direction-fills"]') as HTMLButtonElement).click();
    (handle.element.querySelector('[data-testid="timer-toggle-digital"]') as HTMLInputElement).click();
    (handle.element.querySelector('[data-testid="timer-toggle-muted"]') as HTMLInputElement).click();

    const startBtn = handle.element.querySelector(
      '[data-testid="timer-popover-start"]'
    ) as HTMLButtonElement;

    events.push("before-click");
    startBtn.click();
    events.push("after-click");

    expect(events).toEqual([
      "before-click",
      "onStart:pie:fills:false:true",
      "after-click"
    ]);
    expect(onStart).toHaveBeenCalledExactlyOnceWith({
      durationSeconds: 300,
      style: "pie",
      direction: "fills",
      showDigital: false,
      muted: true
    });
  });

  it("closes on Cancel and Escape, and stops listening after destroy()", () => {
    const onClose = vi.fn();
    const handle = timerSetupPopover({
      initial: defaultSettings(),
      onStart: vi.fn(),
      onClose
    });
    handles.push(handle);
    document.body.append(handle.element);

    (handle.element.querySelector('[data-testid="timer-popover-cancel"]') as HTMLButtonElement).click();
    expect(onClose).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    handle.destroy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("timerClearConfirmDialog", () => {
  const handles: { destroy(): void }[] = [];

  beforeEach(() => {
    document.body.textContent = "";
  });

  afterEach(() => {
    for (const handle of handles.splice(0)) {
      handle.destroy();
    }
  });

  it("renders alertdialog semantics with Clear Timer and Keep Running buttons", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const handle = timerClearConfirmDialog({ onConfirm, onCancel });
    handles.push(handle);
    document.body.append(handle.element);

    expect(handle.element.getAttribute("role")).toBe("alertdialog");
    expect(handle.element.getAttribute("aria-modal")).toBe("true");
    expect(handle.element.dataset["testid"]).toBe("timer-clear-dialog");
    expect(handle.element.querySelector("h2")?.textContent).toBe("Stop and Clear Timer?");

    (handle.element.querySelector('[data-testid="timer-clear-cancel"]') as HTMLButtonElement).click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    (handle.element.querySelector('[data-testid="timer-clear-confirm"]') as HTMLButtonElement).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("invokes onCancel on Escape and cleans up listener on destroy()", () => {
    const onCancel = vi.fn();
    const handle = timerClearConfirmDialog({ onConfirm: vi.fn(), onCancel });
    handles.push(handle);
    document.body.append(handle.element);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    handle.destroy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
