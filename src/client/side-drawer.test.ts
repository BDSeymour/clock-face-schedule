import { beforeEach, describe, expect, it, vi } from "vitest";
import { type SideDrawerPreferences, sideDrawer, syncCalendarControl } from "./side-drawer";

const DEFAULTS: SideDrawerPreferences = {
  showSeconds: true,
  showEventDurations: true,
  timeFormat: "12h",
  locale: "en",
  showDate: true,
  showAgendaPanel: true,
  showDigitalTimes: true,
  agendaSide: "auto",
};

function setup(initial: SideDrawerPreferences = DEFAULTS) {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.textContent = "Menu";
  document.body.append(trigger);

  const onChange = vi.fn();
  const onReset = vi.fn();
  const onClose = vi.fn();
  const drawer = sideDrawer({
    initial,
    onChange,
    onReset,
    onClose,
    returnFocusTo: () => trigger,
  });
  document.body.append(drawer.element);

  return { drawer, trigger, onChange, onReset, onClose };
}

describe("sideDrawer (#275)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("starts closed with dialog semantics and hides the live section while empty", () => {
    const { drawer } = setup();

    expect(drawer.isOpen()).toBe(false);
    expect(drawer.element.hasAttribute("hidden")).toBe(true);
    const panel = drawer.element.querySelector('[data-testid="side-drawer"]');
    expect(panel?.getAttribute("role")).toBe("dialog");
    expect(panel?.getAttribute("aria-modal")).toBe("true");
    const labelledBy = panel?.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(panel?.querySelector(`#${labelledBy}`)?.textContent).toBe("Menu");

    const liveSection = drawer.element.querySelector(
      '[data-testid="side-drawer-live-section"]'
    ) as HTMLElement;
    expect(liveSection.hasAttribute("hidden")).toBe(true);
    expect(drawer.liveSlot.dataset["testid"]).toBe("side-drawer-live-slot");

    drawer.destroy();
  });

  it("reveals the live section when live content is mounted or toggled explicitly", () => {
    const { drawer } = setup();
    const liveSection = drawer.element.querySelector(
      '[data-testid="side-drawer-live-section"]'
    ) as HTMLElement;

    const child = document.createElement("div");
    child.textContent = "Live preview";
    drawer.liveSlot.append(child);
    drawer.setHasLiveContent(true);
    expect(liveSection.hasAttribute("hidden")).toBe(false);

    drawer.setHasLiveContent(false);
    expect(liveSection.hasAttribute("hidden")).toBe(true);

    drawer.setHasLiveContent(undefined);
    expect(liveSection.hasAttribute("hidden")).toBe(false);

    child.remove();
    drawer.setHasLiveContent();
    expect(liveSection.hasAttribute("hidden")).toBe(true);

    drawer.destroy();
  });

  it("emits live changes for all 6 Display preferences and conditionally dims agenda-dependent rows", () => {
    const { drawer, onChange } = setup();
    drawer.open();

    const seconds = drawer.element.querySelector(
      '[data-testid="pref-show-seconds"]'
    ) as HTMLButtonElement;
    const durations = drawer.element.querySelector(
      '[data-testid="pref-show-event-durations"]'
    ) as HTMLButtonElement;
    const time24 = drawer.element.querySelector(
      '[data-testid="pref-time-format-24h"]'
    ) as HTMLInputElement;
    const localeZh = drawer.element.querySelector(
      '[data-testid="pref-locale-zhHans"]'
    ) as HTMLInputElement;
    const agendaPanel = drawer.element.querySelector(
      '[data-testid="pref-show-agenda-panel"]'
    ) as HTMLButtonElement;
    const digitalTimes = drawer.element.querySelector(
      '[data-testid="pref-show-digital-times"]'
    ) as HTMLButtonElement;
    const agendaSideGroup = drawer.element.querySelector(
      '[data-testid="pref-agenda-side"]'
    ) as HTMLElement;
    const agendaSideLeft = drawer.element.querySelector(
      '[data-testid="pref-agenda-side-left"]'
    ) as HTMLInputElement;

    seconds.click();
    expect(seconds.getAttribute("aria-checked")).toBe("false");
    expect(onChange).toHaveBeenLastCalledWith({ showSeconds: false });

    durations.click();
    expect(durations.getAttribute("aria-checked")).toBe("false");
    expect(onChange).toHaveBeenLastCalledWith({ showEventDurations: false });

    time24.click();
    expect(onChange).toHaveBeenLastCalledWith({ timeFormat: "24h" });

    // Language picker exposes native endonyms (Decision #10 S1-A) and emits locale patch.
    const localeLabels = Array.from(
      drawer.element.querySelectorAll('[data-testid="pref-locale"] .drawer-segmented-text')
    ).map((el) => el.textContent);
    expect(localeLabels).toEqual(["English", "Español", "中文 (简体)"]);
    localeZh.click();
    expect(onChange).toHaveBeenLastCalledWith({ locale: "zhHans" });

    const showDate = drawer.element.querySelector(
      '[data-testid="pref-show-date"]'
    ) as HTMLButtonElement;
    expect(showDate.getAttribute("aria-checked")).toBe("true");
    showDate.click();
    expect(showDate.getAttribute("aria-checked")).toBe("false");
    expect(onChange).toHaveBeenLastCalledWith({ showDate: false });

    agendaSideLeft.click();
    expect(onChange).toHaveBeenLastCalledWith({ agendaSide: "left" });

    // Turning off Agenda panel dims/disables clock times & agenda side, keeping Event durations enabled.
    agendaPanel.click();
    expect(onChange).toHaveBeenLastCalledWith({ showAgendaPanel: false });
    expect(digitalTimes.disabled).toBe(true);
    expect(digitalTimes.getAttribute("aria-disabled")).toBe("true");
    expect(agendaSideGroup.getAttribute("aria-disabled")).toBe("true");
    expect(agendaSideLeft.disabled).toBe(true);
    expect(durations.disabled).toBe(false);
    expect(
      digitalTimes.closest(".side-drawer-row")?.classList.contains("side-drawer-row--disabled")
    ).toBe(true);
    expect(
      agendaSideGroup.closest(".side-drawer-row")?.classList.contains("side-drawer-row--disabled")
    ).toBe(true);

    // Disabled controls do not emit changes.
    const callsBefore = onChange.mock.calls.length;
    digitalTimes.click();
    expect(onChange).toHaveBeenCalledTimes(callsBefore);

    // Re-enabling Agenda panel restores dependent controls.
    agendaPanel.click();
    expect(digitalTimes.disabled).toBe(false);
    expect(agendaSideGroup.getAttribute("aria-disabled")).toBe("false");
    expect(agendaSideLeft.disabled).toBe(false);

    digitalTimes.click();
    expect(onChange).toHaveBeenLastCalledWith({ showDigitalTimes: false });

    drawer.destroy();
  });

  it("requires 2-tap confirmation for Reset to defaults and cancels on Cancel, preference change, or close", () => {
    const { drawer, onReset } = setup();
    drawer.open();

    const resetBtn = drawer.element.querySelector(
      '[data-testid="pref-reset-button"]'
    ) as HTMLButtonElement;
    const confirmRow = drawer.element.querySelector(
      '[data-testid="pref-reset-confirm-row"]'
    ) as HTMLElement;
    const confirmBtn = drawer.element.querySelector(
      '[data-testid="pref-reset-confirm"]'
    ) as HTMLButtonElement;
    const cancelBtn = drawer.element.querySelector(
      '[data-testid="pref-reset-cancel"]'
    ) as HTMLButtonElement;
    const seconds = drawer.element.querySelector(
      '[data-testid="pref-show-seconds"]'
    ) as HTMLButtonElement;

    expect(confirmRow.hasAttribute("hidden")).toBe(true);

    // Tap 1 -> reveals inline confirmation, does not reset yet.
    resetBtn.click();
    expect(resetBtn.hasAttribute("hidden")).toBe(true);
    expect(confirmRow.hasAttribute("hidden")).toBe(false);
    expect(confirmRow.textContent).toContain("Reset all preferences?");
    expect(onReset).not.toHaveBeenCalled();

    // Cancel restores button.
    cancelBtn.click();
    expect(resetBtn.hasAttribute("hidden")).toBe(false);
    expect(confirmRow.hasAttribute("hidden")).toBe(true);

    // Changing any preference cancels pending confirmation.
    resetBtn.click();
    expect(confirmRow.hasAttribute("hidden")).toBe(false);
    seconds.click();
    expect(resetBtn.hasAttribute("hidden")).toBe(false);
    expect(confirmRow.hasAttribute("hidden")).toBe(true);

    // Closing drawer cancels pending confirmation.
    resetBtn.click();
    drawer.close({ restoreFocus: false });
    drawer.open();
    expect(resetBtn.hasAttribute("hidden")).toBe(false);
    expect(confirmRow.hasAttribute("hidden")).toBe(true);

    // Confirm triggers onReset and restores button.
    resetBtn.click();
    confirmBtn.click();
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(resetBtn.hasAttribute("hidden")).toBe(false);
    expect(confirmRow.hasAttribute("hidden")).toBe(true);

    drawer.destroy();
  });

  it("dismisses on close button, backdrop click, and Escape while restoring focus to trigger", () => {
    const { drawer, trigger, onClose } = setup();
    const closeBtn = drawer.element.querySelector(
      '[data-testid="side-drawer-close"]'
    ) as HTMLButtonElement;

    drawer.open();
    expect(document.activeElement).toBe(closeBtn);
    closeBtn.click();
    expect(drawer.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(onClose).toHaveBeenCalledTimes(1);

    drawer.open();
    drawer.element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(drawer.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(onClose).toHaveBeenCalledTimes(2);

    drawer.open();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(drawer.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(onClose).toHaveBeenCalledTimes(3);

    // Closing with restoreFocus: false does not steal focus back.
    const other = document.createElement("button");
    document.body.append(other);
    drawer.open();
    other.focus();
    drawer.close({ restoreFocus: false });
    expect(document.activeElement).toBe(other);

    // Destroy removes listeners & element.
    drawer.open();
    drawer.destroy();
    expect(drawer.element.isConnected).toBe(false);
    expect(drawer.isOpen()).toBe(false);
  });

  it("traps Tab and Shift+Tab focus within visible enabled controls while open", () => {
    const { drawer } = setup();
    drawer.open();

    const closeBtn = drawer.element.querySelector(
      '[data-testid="side-drawer-close"]'
    ) as HTMLButtonElement;
    const resetBtn = drawer.element.querySelector(
      '[data-testid="pref-reset-button"]'
    ) as HTMLButtonElement;
    const cancelBtn = drawer.element.querySelector(
      '[data-testid="pref-reset-cancel"]'
    ) as HTMLButtonElement;

    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first control wraps to last visible control (Reset to defaults).
    const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(resetBtn);

    // Tab from last visible control wraps back to Close button.
    const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    // When inline reset confirmation is open, Shift+Tab wraps to Cancel button.
    resetBtn.click();
    closeBtn.focus();
    const shiftTabConfirm = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTabConfirm);
    expect(shiftTabConfirm.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cancelBtn);

    drawer.destroy();
  });

  it("syncs all controls via setValues without emitting onChange", () => {
    const { drawer, onChange } = setup();
    drawer.setValues({
      showSeconds: false,
      showEventDurations: false,
      timeFormat: "24h",
      locale: "es",
      showDate: false,
      showAgendaPanel: false,
      showDigitalTimes: false,
      agendaSide: "right",
    });

    expect(
      (drawer.element.querySelector('[data-testid="pref-locale-es"]') as HTMLInputElement).checked
    ).toBe(true);
    expect(
      drawer.element.querySelector('[data-testid="pref-show-date"]')?.getAttribute("aria-checked")
    ).toBe("false");

    expect(
      drawer.element.querySelector('[data-testid="pref-show-seconds"]')?.getAttribute("aria-checked")
    ).toBe("false");
    expect(
      drawer.element
        .querySelector('[data-testid="pref-show-event-durations"]')
        ?.getAttribute("aria-checked")
    ).toBe("false");
    expect(
      (drawer.element.querySelector('[data-testid="pref-time-format-24h"]') as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(
      drawer.element
        .querySelector('[data-testid="pref-show-agenda-panel"]')
        ?.getAttribute("aria-checked")
    ).toBe("false");
    expect(
      (drawer.element.querySelector('[data-testid="pref-show-digital-times"]') as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (drawer.element.querySelector('[data-testid="pref-agenda-side-right"]') as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    drawer.destroy();
  });
});

describe("syncCalendarControl (#291)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("renders kebab-case SVG icon, transitions idle -> syncing -> idle/error, and respects timeFormat", () => {
    const onSync = vi.fn();
    const control = syncCalendarControl({
      timeFormat: "12h",
      initialLastSyncedAt: null,
      onSync,
    });
    document.body.append(control.element);

    const button = control.button;
    const label = control.element.querySelector('[data-testid="sync-calendar-label"]') as HTMLElement;
    const subtitle = control.element.querySelector(
      '[data-testid="sync-calendar-subtitle"]'
    ) as HTMLElement;
    const iconSvg = control.element.querySelector("svg") as SVGSVGElement;

    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(button.dataset["syncState"]).toBe("idle");
    expect(label.textContent).toBe("Sync calendar");
    expect(subtitle.textContent).toBe("Fetch latest events");
    expect(subtitle.getAttribute("aria-live")).toBe("polite");

    // Kebab-case SVG attributes (no JSX camelCase).
    expect(iconSvg.getAttribute("stroke")).toBe("currentColor");
    expect(iconSvg.getAttribute("stroke-width")).toBe("2.25");
    expect(iconSvg.getAttribute("stroke-linecap")).toBe("round");
    expect(iconSvg.getAttribute("stroke-linejoin")).toBe("round");
    expect(iconSvg.getAttribute("strokeWidth")).toBeNull();
    expect(iconSvg.getAttribute("strokeLinecap")).toBeNull();
    expect(iconSvg.getAttribute("strokeLinejoin")).toBeNull();

    // Clicking idle button fires onSync.
    button.click();
    expect(onSync).toHaveBeenCalledTimes(1);

    // Syncing state disables button and sets aria-busy="true".
    const firstSync = new Date(2027, 0, 1, 9, 5, 0, 0);
    control.setState("syncing", { lastSyncedAt: firstSync });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.dataset["syncState"]).toBe("syncing");
    expect(label.textContent).toBe("Syncing…");
    expect(subtitle.textContent).toBe("Last synced 9:05 AM");

    // Disabled button ignores clicks.
    button.click();
    expect(onSync).toHaveBeenCalledTimes(1);

    // Switching timeFormat updates subtitle in place.
    control.setTimeFormat("24h");
    expect(subtitle.textContent).toBe("Last synced 09:05");

    // Completion returns to idle with updated timestamp.
    const secondSync = new Date(2027, 0, 1, 14, 7, 0, 0);
    control.setState("idle", { lastSyncedAt: secondSync });
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(button.dataset["syncState"]).toBe("idle");
    expect(label.textContent).toBe("Sync calendar");
    expect(subtitle.textContent).toBe("Last synced 14:07");

    control.setTimeFormat("12h");
    expect(subtitle.textContent).toBe("Last synced 2:07 PM");

    control.setLocale("es");
    expect(subtitle.textContent).toBe("Last synced 2:07 p. m.");
    control.setLocale("zhHans");
    expect(subtitle.textContent).toBe("Last synced 下午2:07");
    control.setTimeFormat("24h");
    expect(subtitle.textContent).toBe("Last synced 14:07");

    // Error state keeps button enabled and shows retry subtitle.
    control.setState("error");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(button.dataset["syncState"]).toBe("error");
    expect(label.textContent).toBe("Sync calendar");
    expect(subtitle.textContent).toBe("Sync failed — tap to retry");

    // Retry click works.
    button.click();
    expect(onSync).toHaveBeenCalledTimes(2);

    control.destroy();
    expect(control.element.isConnected).toBe(false);
  });

  it("shows Live interaction and keeps the drawer open when mounted in liveSlot", () => {
    const { drawer } = setup();
    const onSync = vi.fn();
    const control = syncCalendarControl({ timeFormat: "12h", onSync });

    drawer.liveSlot.append(control.element);
    drawer.setHasLiveContent();
    drawer.open();

    const liveSection = drawer.element.querySelector(
      '[data-testid="side-drawer-live-section"]'
    ) as HTMLElement;
    expect(liveSection.hasAttribute("hidden")).toBe(false);

    control.button.focus();
    expect(document.activeElement).toBe(control.button);
    control.button.click();
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(drawer.isOpen()).toBe(true);

    // Tabbing from close button reaches sync button inside liveSlot.
    const closeBtn = drawer.element.querySelector(
      '[data-testid="side-drawer-close"]'
    ) as HTMLButtonElement;
    closeBtn.focus();
    const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true });
    document.dispatchEvent(shiftTab);
    expect(document.activeElement).not.toBe(closeBtn);

    control.destroy();
    drawer.destroy();
  });
});
