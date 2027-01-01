import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatDatetimeLocalValue,
  formatPreviewPillLabel,
  parseDatetimeLocalValue,
  previewControls,
} from "./preview-controls";

describe("preview-controls helpers (#277)", () => {
  it("round-trips local dates through datetime-local strings for past and future dates", () => {
    const past = new Date(2020, 0, 4, 9, 15, 0, 0);
    const future = new Date(2032, 10, 29, 23, 5, 0, 0);

    expect(formatDatetimeLocalValue(past)).toBe("2020-01-04T09:15");
    expect(parseDatetimeLocalValue("2020-01-04T09:15")).toEqual(past);
    expect(formatDatetimeLocalValue(future)).toBe("2032-11-29T23:05");
    expect(parseDatetimeLocalValue("2032-11-29T23:05")).toEqual(future);
    expect(parseDatetimeLocalValue("2026-06-10T14:30:45")).toEqual(
      new Date(2026, 5, 10, 14, 30, 45, 0)
    );
  });

  it("rejects empty or invalid datetime-local strings", () => {
    expect(parseDatetimeLocalValue("")).toBeNull();
    expect(parseDatetimeLocalValue("not-a-date")).toBeNull();
    expect(parseDatetimeLocalValue("2026-02-31T09:00")).toBeNull();
    expect(parseDatetimeLocalValue("2026-13-01T09:00")).toBeNull();
  });

  it("formats preview pill labels in en, es, and zhHans for 12h and 24h time formats", () => {
    const morning = new Date(2024, 0, 4, 9, 15, 0, 0);
    const evening = new Date(2024, 0, 4, 21, 5, 0, 0);
    const midnight = new Date(2024, 0, 4, 0, 0, 0, 0);
    const tuesday = new Date(2026, 8, 15, 9, 15, 0, 0);

    expect(formatPreviewPillLabel(morning, "12h")).toBe("Preview: Thu, Jan 4 · 9:15 AM");
    expect(formatPreviewPillLabel(morning, "24h")).toBe("Preview: Thu, Jan 4 · 09:15");
    expect(formatPreviewPillLabel(evening, "12h")).toBe("Preview: Thu, Jan 4 · 9:05 PM");
    expect(formatPreviewPillLabel(evening, "24h")).toBe("Preview: Thu, Jan 4 · 21:05");
    expect(formatPreviewPillLabel(midnight, "12h")).toBe("Preview: Thu, Jan 4 · 12:00 AM");
    expect(formatPreviewPillLabel(midnight, "24h")).toBe("Preview: Thu, Jan 4 · 00:00");

    expect(formatPreviewPillLabel(tuesday, "12h", "es")).toBe(
      "Preview: mar, 15 de sept · 9:15 a. m."
    );
    expect(formatPreviewPillLabel(tuesday, "24h", "es")).toBe(
      "Preview: mar, 15 de sept · 09:15"
    );
    expect(formatPreviewPillLabel(tuesday, "12h", "zhHans")).toBe(
      "Preview: 9月15日 星期二 · 上午9:15"
    );
    expect(formatPreviewPillLabel(tuesday, "24h", "zhHans")).toBe(
      "Preview: 9月15日 星期二 · 09:15"
    );
  });
});

describe("previewControls (#277)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("builds a pure DOM picker accepting past and future dates with Return to live disabled when idle", () => {
    const onApply = vi.fn();
    const onExit = vi.fn();
    const onInteract = vi.fn();
    const controls = previewControls({ onApply, onExit, onInteract });
    document.body.append(controls.element);

    const input = controls.element.querySelector(
      '[data-testid="preview-datetime-input"]'
    ) as HTMLInputElement;
    const label = controls.element.querySelector("label") as HTMLLabelElement;
    const applyBtn = controls.element.querySelector(
      '[data-testid="preview-apply-button"]'
    ) as HTMLButtonElement;
    const exitBtn = controls.element.querySelector(
      '[data-testid="preview-exit-button"]'
    ) as HTMLButtonElement;

    expect(label.textContent).toBe("Preview schedule at");
    expect(label.htmlFor).toBe(input.id);
    expect(input.type).toBe("datetime-local");
    expect(input.hasAttribute("min")).toBe(false);
    expect(input.hasAttribute("max")).toBe(false);
    expect(applyBtn.textContent).toBe("Preview time");
    expect(exitBtn.textContent).toBe("Return to live");
    expect(exitBtn.disabled).toBe(true);
    expect(controls.isActive()).toBe(false);

    // Invalid empty input does not call onApply.
    applyBtn.click();
    expect(onApply).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);

    // Past date applies cleanly.
    input.value = "2020-01-04T09:15";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onInteract).toHaveBeenCalled();
    applyBtn.click();
    expect(onApply).toHaveBeenLastCalledWith(new Date(2020, 0, 4, 9, 15, 0, 0));

    // Future date applies via Enter key.
    input.value = "2030-09-12T16:45";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onApply).toHaveBeenLastCalledWith(new Date(2030, 8, 12, 16, 45, 0, 0));

    // Disabled exit button does not call onExit.
    exitBtn.click();
    expect(onExit).not.toHaveBeenCalled();

    // Syncing active preview enables Return to live and populates input.
    const activeAt = new Date(2026, 3, 22, 11, 30, 0, 0);
    controls.setPreviewDate(activeAt);
    expect(controls.isActive()).toBe(true);
    expect(controls.element.dataset["previewActive"]).toBe("true");
    expect(exitBtn.disabled).toBe(false);
    expect(input.value).toBe("2026-04-22T11:30");

    exitBtn.click();
    expect(onExit).toHaveBeenCalledTimes(1);

    // Prefill updates input without activating preview mode.
    controls.setPreviewDate(null);
    expect(controls.isActive()).toBe(false);
    expect(exitBtn.disabled).toBe(true);
    controls.prefill(new Date(2026, 6, 1, 8, 0, 0, 0));
    expect(input.value).toBe("2026-07-01T08:00");
    expect(controls.isActive()).toBe(false);

    controls.destroy();
    expect(controls.element.isConnected).toBe(false);
  });

  it("shows a live target-locale echo beneath datetime-local updating on input, setLocale, and setTimeFormat (DT3-A)", () => {
    const controls = previewControls({
      initialDate: new Date(2026, 8, 15, 9, 15, 0, 0),
      timeFormat: "12h",
      locale: "en",
      onApply: vi.fn(),
      onExit: vi.fn(),
    });
    document.body.append(controls.element);

    const input = controls.element.querySelector(
      '[data-testid="preview-datetime-input"]'
    ) as HTMLInputElement;
    const echo = controls.element.querySelector(
      '[data-testid="preview-locale-echo"]'
    ) as HTMLElement;

    expect(input.nextElementSibling).toBe(echo);
    expect(echo.hasAttribute("hidden")).toBe(false);
    expect(echo.textContent).toBe("Tuesday, September 15, 2026 · 9:15 AM");

    controls.setLocale("es");
    expect(echo.textContent).toBe("martes, 15 de septiembre de 2026 · 9:15 a. m.");

    controls.setLocale("zhHans");
    expect(echo.textContent).toBe("2026年9月15日 星期二 · 上午9:15");

    controls.setTimeFormat("24h");
    expect(echo.textContent).toBe("2026年9月15日 星期二 · 09:15");

    // Input change updates echo live.
    input.value = "2026-09-16T14:30";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(echo.textContent).toBe("2026年9月16日 星期三 · 14:30");

    // Invalid/empty input hides the echo cleanly.
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(echo.hasAttribute("hidden")).toBe(true);

    controls.destroy();
  });
});
