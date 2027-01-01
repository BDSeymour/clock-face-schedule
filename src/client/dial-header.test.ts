import { beforeEach, describe, expect, it, vi } from "vitest";
import { dialHeader } from "./dial-header";

const TUE = new Date(2026, 8, 15, 9, 15, 0);
const WED = new Date(2026, 8, 16, 0, 0, 0);

describe("dialHeader (#283, #298 DT1-A)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("shows today's localized date when live and showDate is true, updating on locale and midnight changes", () => {
    const onExitPreview = vi.fn();
    const header = dialHeader({
      initial: {
        date: TUE,
        showDate: true,
        previewActive: false,
        locale: "en",
        timeFormat: "12h",
      },
      onExitPreview,
    });
    document.body.append(header.element);

    const dateEl = header.element.querySelector('[data-testid="live-date-readout"]') as HTMLElement;
    const pillEl = header.element.querySelector(
      '[data-testid="preview-bar-pill"]'
    ) as HTMLButtonElement;

    expect(header.element.hasAttribute("hidden")).toBe(false);
    expect(header.element.dataset["mode"]).toBe("live");
    expect(dateEl.hasAttribute("hidden")).toBe(false);
    expect(dateEl.textContent).toBe("Tuesday, September 15");
    expect(pillEl.hasAttribute("hidden")).toBe(true);

    // Live locale change to Spanish and Simplified Chinese.
    header.update({
      date: TUE,
      showDate: true,
      previewActive: false,
      locale: "es",
      timeFormat: "12h",
    });
    expect(dateEl.textContent).toBe("martes, 15 de septiembre");

    header.update({
      date: TUE,
      showDate: true,
      previewActive: false,
      locale: "zhHans",
      timeFormat: "12h",
    });
    expect(dateEl.textContent).toBe("9月15日 星期二");

    // Midnight rollover updates weekday & day immediately.
    header.update({
      date: WED,
      showDate: true,
      previewActive: false,
      locale: "zhHans",
      timeFormat: "12h",
    });
    expect(dateEl.textContent).toBe("9月16日 星期三");

    header.destroy();
    expect(header.element.isConnected).toBe(false);
  });

  it("hides completely when live and showDate is false, and still displays the F4 pill when preview is active", () => {
    const onExitPreview = vi.fn();
    const header = dialHeader({
      initial: {
        date: TUE,
        showDate: false,
        previewActive: false,
        locale: "en",
        timeFormat: "12h",
      },
      onExitPreview,
    });
    document.body.append(header.element);

    const dateEl = header.element.querySelector('[data-testid="live-date-readout"]') as HTMLElement;
    const pillEl = header.element.querySelector(
      '[data-testid="preview-bar-pill"]'
    ) as HTMLButtonElement;

    expect(header.element.hasAttribute("hidden")).toBe(true);
    expect(header.element.hasAttribute("data-mode")).toBe(false);

    // Preview mode overrides showDate: false and displays localized F4 pill.
    header.update({
      date: TUE,
      showDate: false,
      previewActive: true,
      locale: "es",
      timeFormat: "12h",
    });
    expect(header.element.hasAttribute("hidden")).toBe(false);
    expect(header.element.dataset["mode"]).toBe("preview");
    expect(dateEl.hasAttribute("hidden")).toBe(true);
    expect(pillEl.hasAttribute("hidden")).toBe(false);
    expect(pillEl.querySelector(".preview-bar-pill-label")?.textContent).toBe(
      "Preview: mar, 15 de sept · 9:15 a. m."
    );
    expect(pillEl.querySelector(".preview-bar-pill-chip")?.textContent).toBe("Return to live");

    // Toggling 24h updates pill in place.
    header.update({
      date: TUE,
      showDate: false,
      previewActive: true,
      locale: "es",
      timeFormat: "24h",
    });
    expect(pillEl.querySelector(".preview-bar-pill-label")?.textContent).toBe(
      "Preview: mar, 15 de sept · 09:15"
    );

    pillEl.click();
    expect(onExitPreview).toHaveBeenCalledTimes(1);

    // Returning to live with showDate: false hides the slot again.
    header.update({
      date: TUE,
      showDate: false,
      previewActive: false,
      locale: "es",
      timeFormat: "24h",
    });
    expect(header.element.hasAttribute("hidden")).toBe(true);
    header.destroy();
  });
});
