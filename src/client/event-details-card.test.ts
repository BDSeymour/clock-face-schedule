import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClockEventInput } from "../shared/clock";
import { eventDetailsCard } from "./event-details-card";
import { arcOutlineColor } from "./render/event-arc";

function makeEvent(overrides: Partial<ClockEventInput> = {}): ClockEventInput {
  return {
    id: "evt-1",
    title: "🟡 👩‍🏫 Parent Teacher Conference Planning Committee",
    startDate: new Date(2026, 11, 28, 11, 30, 0).toISOString(),
    endDate: new Date(2026, 11, 28, 12, 15, 0).toISOString(),
    isAllDay: false,
    fallbackColor: "#3b82f6",
    ...overrides,
  };
}

describe("eventDetailsCard (#231)", () => {
  afterEach(() => {
    document.body.textContent = "";
  });

  it("renders the full untruncated title, emoji, vivid accent colour, and 12h/24h time ranges", () => {
    const onClose = vi.fn();
    const onStart = vi.fn();
    const card12 = eventDetailsCard({
      event: makeEvent(),
      now: new Date(2026, 11, 28, 10, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: onStart,
      onClose,
    });
    document.body.append(card12.element);

    expect(card12.element.querySelector('[data-testid="event-details-title"]')?.textContent).toBe(
      "Parent Teacher Conference Planning Committee"
    );
    expect(card12.element.querySelector('[data-testid="event-details-emoji"]')?.textContent).toBe(
      "👩‍🏫"
    );
    expect(
      (card12.element.querySelector('[data-testid="event-details-accent"]') as HTMLElement).style
        .backgroundColor
    ).not.toBe("");
    expect(arcOutlineColor("#EAB308")).toBeTruthy();
    const time12 = card12.element.querySelector('[data-testid="event-details-time"]');
    expect(time12?.textContent).toBe("11:30A–12:15P");
    expect(time12?.querySelectorAll("sup")).toHaveLength(2);
    expect(card12.element.querySelector('[data-testid="event-details-status"]')?.textContent).toBe(
      "Upcoming"
    );
    expect(
      card12.element.querySelector('[data-testid="event-details-duration"]')?.textContent
    ).toBe("45 min");
    expect(
      card12.element.querySelector(".event-details-actions")?.hasAttribute("hidden")
    ).toBe(true);
    card12.destroy();
    card12.element.remove();

    const card24 = eventDetailsCard({
      event: makeEvent(),
      now: new Date(2026, 11, 28, 12, 30, 0),
      timeFormat: "24h",
      onStartTimerUntilEnd: onStart,
      onClose,
    });
    expect(card24.element.querySelector('[data-testid="event-details-time"]')?.textContent).toBe(
      "11:30–12:15"
    );
    expect(card24.element.querySelector('[data-testid="event-details-status"]')?.textContent).toBe(
      "Ended"
    );
    expect(
      card24.element.querySelector(".event-details-actions")?.hasAttribute("hidden")
    ).toBe(true);
    card24.destroy();
  });

  it("shows 'Start Timer Until Event Ends' only while active and updates live on tick until event ends", () => {
    const onStart = vi.fn();
    const onClose = vi.fn();
    const card = eventDetailsCard({
      event: makeEvent(),
      now: new Date(2026, 11, 28, 12, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: onStart,
      onClose,
    });
    document.body.append(card.element);

    const actions = card.element.querySelector(".event-details-actions") as HTMLElement;
    const startBtn = card.element.querySelector(
      '[data-testid="event-details-start-timer"]'
    ) as HTMLButtonElement;
    const countdown = card.element.querySelector('[data-testid="event-details-timer-countdown"]');

    expect(actions.hasAttribute("hidden")).toBe(false);
    expect(card.element.querySelector('[data-testid="event-details-status"]')?.textContent).toBe(
      "In progress"
    );
    expect(countdown?.textContent).toBe("15:00");

    startBtn.click();
    expect(onStart).toHaveBeenCalledWith(900);

    // Advance 90 seconds -> live countdown updates to 13:30.
    card.update(new Date(2026, 11, 28, 12, 1, 30));
    expect(countdown?.textContent).toBe("13:30");

    // Advance past endDate -> transitions to Ended and hides timer shortcut.
    card.update(new Date(2026, 11, 28, 12, 15, 0));
    expect(card.element.querySelector('[data-testid="event-details-status"]')?.textContent).toBe(
      "Ended"
    );
    expect(actions.hasAttribute("hidden")).toBe(true);
    card.destroy();
  });

  it("renders all-day events cleanly without a timer shortcut", () => {
    const card = eventDetailsCard({
      event: makeEvent({ id: "ad-1", title: "🟣 🏫 Spirit Day", isAllDay: true }),
      now: new Date(2026, 11, 28, 12, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: vi.fn(),
      onClose: vi.fn(),
    });
    expect(card.element.querySelector('[data-testid="event-details-title"]')?.textContent).toBe(
      "Spirit Day"
    );
    expect(card.element.querySelector('[data-testid="event-details-time"]')?.textContent).toBe(
      "All day"
    );
    expect(card.element.querySelector(".event-details-actions")?.hasAttribute("hidden")).toBe(true);
    card.destroy();
  });

  it("does not duplicate the emoji on emoji-only event titles", () => {
    const card = eventDetailsCard({
      event: makeEvent({ id: "soccer", title: "🟤 ⚽" }),
      now: new Date(2026, 11, 28, 10, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: vi.fn(),
      onClose: vi.fn(),
    });

    expect(card.element.querySelector('[data-testid="event-details-emoji"]')).toBeNull();
    expect(card.element.querySelector('[data-testid="event-details-title"]')?.textContent).toBe(
      "⚽"
    );
    card.destroy();
  });

  it("dismisses via close button, backdrop click, and Escape (only when topmost)", () => {
    let topmost = false;
    const onClose = vi.fn();
    const card = eventDetailsCard({
      event: makeEvent(),
      now: new Date(2026, 11, 28, 12, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: vi.fn(),
      onClose,
      isTopmost: () => topmost,
    });
    document.body.append(card.element);

    // Suppressed while a nested confirm dialog is above this card.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).not.toHaveBeenCalled();

    topmost = true;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking inside the dialog does NOT close; clicking the backdrop DOES.
    (card.element.querySelector('[data-testid="event-details-dialog"]') as HTMLElement).click();
    expect(onClose).toHaveBeenCalledTimes(1);
    card.element.click();
    expect(onClose).toHaveBeenCalledTimes(2);

    (card.element.querySelector('[data-testid="event-details-close"]') as HTMLButtonElement).click();
    expect(onClose).toHaveBeenCalledTimes(3);

    card.destroy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("renders a split combo button with primary start and dropdown timer options toggle (#273)", () => {
    const onStart = vi.fn();
    const onOpenOptions = vi.fn();
    const card = eventDetailsCard({
      event: makeEvent(),
      now: new Date(2026, 11, 28, 12, 0, 0),
      timeFormat: "12h",
      onStartTimerUntilEnd: onStart,
      onOpenTimerOptions: onOpenOptions,
      onClose: vi.fn(),
    });
    document.body.append(card.element);

    const optionsBtn = card.element.querySelector(
      '[data-testid="event-details-timer-options"]'
    ) as HTMLButtonElement;
    expect(optionsBtn).not.toBeNull();
    expect(optionsBtn.getAttribute("aria-label")).toBe("Timer options for this event");
    expect(optionsBtn.getAttribute("aria-haspopup")).toBe("dialog");
    expect(optionsBtn.getAttribute("aria-expanded")).toBe("false");

    optionsBtn.click();
    expect(onOpenOptions).toHaveBeenCalledExactlyOnceWith(900);
    expect(onStart).not.toHaveBeenCalled();

    card.setTimerOptionsExpanded(true);
    expect(optionsBtn.getAttribute("aria-expanded")).toBe("true");
    card.setTimerOptionsExpanded(false);
    expect(optionsBtn.getAttribute("aria-expanded")).toBe("false");

    card.destroy();
  });
});
