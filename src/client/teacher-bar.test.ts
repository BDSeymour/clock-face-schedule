/**
 * The teacher's controls, and the two properties that make the scale switch legitimate at all.
 *
 * ADR 0008 permits a live control that changes what the arcs already on screen *mean* only because
 * the switch is persistent and shows its own position — so "which position is it showing" is not a
 * cosmetic detail here, it is the whole defence. Both halves are asserted: the switch reports the
 * scale it was opened on, and it reports the new one before the dial has caught up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgendaMode, DialScaleId } from "../shared/clock";
import { teacherBar } from "./teacher-bar";

function build(scale: DialScaleId = "12h", agendaMode: AgendaMode = "scrolling") {
  const onScaleChange = vi.fn();
  const onAgendaModeChange = vi.fn();
  const bar = teacherBar({ scale, onScaleChange, agendaMode, onAgendaModeChange });
  // Appended, because a radio group's one-checked invariant is enforced across a document tree and
  // an orphaned pair would let both inputs be checked at once.
  document.body.append(bar.element);

  const group = bar.element.querySelector(".scale-switch");
  if (!(group instanceof HTMLElement)) throw new Error("no scale switch in the bar");

  const agendaGroup = bar.element.querySelector(".agenda-mode-switch");
  if (!(agendaGroup instanceof HTMLElement)) throw new Error("no agenda mode switch in the bar");

  const inputs = [...group.querySelectorAll("input")];
  const agendaInputs = [...agendaGroup.querySelectorAll("input")];
  return {
    bar,
    group,
    inputs,
    onScaleChange,
    agendaGroup,
    agendaInputs,
    onAgendaModeChange,
  };
}

function press(input: HTMLInputElement): void {
  input.checked = true;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("the scale switch", () => {
  // Radio names are scoped to the document, not to the element: a bar left over from the previous
  // case would join this one's group and hold a checked input that no assertion here built.
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("offers both scales and lights the one the dial opened on", () => {
    const { group, inputs } = build("1h");

    expect(inputs.map((input) => input.value)).toEqual(["12h", "1h"]);
    expect(inputs.filter((input) => input.checked).map((input) => input.value)).toEqual(["1h"]);
    // What the stylesheet slides the thumb off, and therefore what a viewer across the room reads.
    expect(group.dataset["scale"]).toBe("1h");
  });

  it("names both states in words rather than showing one as the absence of the other", () => {
    // The switch is a two-segment control precisely because "12 hours" turned off does not say
    // "1 hour". An on/off switch here would leave the unlit state unnamed.
    const { group } = build();
    const labels = [...group.querySelectorAll(".segmented-option-text")].map((node) => node.textContent);

    expect(labels).toEqual(["12 hours", "1 hour"]);
  });

  it("moves its own position before the caller has drawn anything", () => {
    const { group, inputs, onScaleChange } = build("12h");

    press(inputs[1]);

    // The order is the point: the dial's redraw is deferred behind a fade, and the switch must not
    // wait for it. Someone standing at a board with a class waiting has to see the press land.
    expect(group.dataset["scale"]).toBe("1h");
    expect(onScaleChange).toHaveBeenCalledExactlyOnceWith("1h");
  });

  it("stays quiet for the input being cleared, so one press is one change", () => {
    const { inputs, onScaleChange } = build("12h");

    press(inputs[1]);
    // Native radios clear the other member without firing `change` on it; this fires one anyway, to
    // hold the guard that would otherwise let a caller be handed the scale it is already drawing.
    inputs[0].dispatchEvent(new Event("change", { bubbles: true }));

    expect(onScaleChange).toHaveBeenCalledExactlyOnceWith("1h");
  });

  it("is one native radio group, so arrow keys and roving focus come free", () => {
    const { inputs } = build();

    expect(inputs.map((input) => input.type)).toEqual(["radio", "radio"]);
    expect(new Set(inputs.map((input) => input.name)).size).toBe(1);
  });

  it("announces itself as a toolbar carrying two controls", () => {
    const { bar, group, agendaGroup } = build();

    expect(group.getAttribute("role")).toBe("radiogroup");
    expect(group.getAttribute("aria-label")).toBe("Dial scale");
    expect(agendaGroup.getAttribute("role")).toBe("radiogroup");
    expect(agendaGroup.getAttribute("aria-label")).toBe("Schedule scope");
    expect(bar.element.getAttribute("aria-label")).toBe("Display controls");
    expect(bar.element.getAttribute("role")).toBe("toolbar");
    expect(bar.element.tagName).toBe("DIV");
  });
});

describe("the agenda mode switch", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("offers Upcoming and Full day and lights the initial mode", () => {
    const { agendaGroup, agendaInputs } = build("12h", "day");

    expect(agendaInputs.map((input) => input.value)).toEqual(["scrolling", "day"]);
    expect(agendaInputs.filter((input) => input.checked).map((input) => input.value)).toEqual(["day"]);
    expect(agendaGroup.dataset["agendaMode"]).toBe("day");
    expect([...agendaGroup.querySelectorAll(".segmented-option-text")].map((n) => n.textContent)).toEqual([
      "Upcoming",
      "Full day",
    ]);
  });

  it("updates dataset and invokes onAgendaModeChange on selection without firing on clear", () => {
    const { agendaGroup, agendaInputs, onAgendaModeChange } = build("12h", "scrolling");

    press(agendaInputs[1]);
    agendaInputs[0].dispatchEvent(new Event("change", { bubbles: true }));

    expect(agendaGroup.dataset["agendaMode"]).toBe("day");
    expect(onAgendaModeChange).toHaveBeenCalledExactlyOnceWith("day");
  });

  it("uses a native radio group independent of the dial scale radio group", () => {
    const { inputs, agendaInputs } = build();

    expect(agendaInputs.map((input) => input.type)).toEqual(["radio", "radio"]);
    expect(new Set(agendaInputs.map((input) => input.name)).size).toBe(1);
    expect(agendaInputs[0].name).not.toBe(inputs[0].name);
  });
});

describe("the timer button / bidirectional view-toggle pill (#47, #48)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("omits the timer button when onTimerClick is omitted (backwards compatibility)", () => {
    const { bar } = build();

    expect(bar.element.querySelector('[data-testid="timer-bar-button"]')).toBeNull();
    // Safe no-ops when timer control is not mounted.
    bar.setTimerPopoverOpen(true);
    bar.setTimerState({ active: true, remainingText: "05:00", view: "timer" });
  });

  it("renders the idle touch button with dialog semantics and tracks popover open state", () => {
    const onTimerClick = vi.fn();
    const bar = teacherBar({
      scale: "12h",
      onScaleChange: vi.fn(),
      onTimerClick
    });
    document.body.append(bar.element);

    const btn = bar.element.querySelector('[data-testid="timer-bar-button"]');
    if (!(btn instanceof HTMLButtonElement)) throw new Error("missing timer bar button");

    expect(btn.classList.contains("timer-bar-button")).toBe(true);
    expect(btn.textContent).toBe("⏱ Timer");
    expect(btn.dataset["timerState"]).toBe("idle");
    expect(btn.dataset["timerView"]).toBeUndefined();
    expect(btn.getAttribute("aria-haspopup")).toBe("dialog");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.hasAttribute("aria-pressed")).toBe(false);

    bar.setTimerPopoverOpen(true);
    expect(btn.getAttribute("aria-expanded")).toBe("true");

    bar.setTimerPopoverOpen(false);
    expect(btn.getAttribute("aria-expanded")).toBe("false");

    btn.click();
    expect(onTimerClick).toHaveBeenCalledTimes(1);
  });

  it("transitions to a live Skylight bidirectional view-toggle pill when active and back to idle", () => {
    const onTimerClick = vi.fn();
    const bar = teacherBar({
      scale: "12h",
      onScaleChange: vi.fn(),
      onTimerClick
    });
    document.body.append(bar.element);

    const btn = bar.element.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;

    bar.setTimerState({ active: true, remainingText: "04:32", view: "clock" });
    expect(btn.textContent).toBe("⏱ 04:32");
    expect(btn.dataset["timerState"]).toBe("running");
    expect(btn.dataset["timerView"]).toBe("clock");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("Show timer view (04:32 remaining)");
    expect(btn.hasAttribute("aria-haspopup")).toBe(false);
    expect(btn.hasAttribute("aria-expanded")).toBe(false);

    bar.setTimerState({ active: true, remainingText: "04:32", view: "timer" });
    expect(btn.dataset["timerState"]).toBe("running");
    expect(btn.dataset["timerView"]).toBe("timer");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("Return to clock schedule (04:32 remaining)");

    bar.setTimerState({ active: true, remainingText: ":49", view: "clock", paused: true });
    expect(btn.textContent).toBe("⏱ :49");
    expect(btn.dataset["timerState"]).toBe("paused");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("Show timer view (:49 remaining, paused)");

    bar.setTimerState({ active: true, remainingText: "00:00", view: "clock", expired: true });
    expect(btn.textContent).toBe("Dismiss");
    expect(btn.dataset["timerState"]).toBe("expired");
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(btn.getAttribute("aria-label")).toBe("Dismiss expired timer");

    bar.setTimerState({ active: true, remainingText: "00:00", view: "timer", expired: true });
    expect(btn.textContent).toBe("Dismiss");
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(btn.getAttribute("aria-label")).toBe("Dismiss expired timer");

    btn.click();
    expect(onTimerClick).toHaveBeenCalledTimes(1);

    bar.setTimerState({ active: false });
    expect(btn.textContent).toBe("⏱ Timer");
    expect(btn.dataset["timerState"]).toBe("idle");
    expect(btn.dataset["timerView"]).toBeUndefined();
    expect(btn.getAttribute("aria-haspopup")).toBe("dialog");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(btn.hasAttribute("aria-label")).toBe(false);
  });

  it("applies event timer accent CSS variables when active and clears them when idle (#274)", () => {
    const bar = teacherBar({
      scale: "12h",
      onScaleChange: vi.fn(),
      onTimerClick: vi.fn(),
    });
    document.body.append(bar.element);
    const btn = bar.element.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;

    bar.setTimerState({
      active: true,
      remainingText: "05:00",
      view: "timer",
      accentColor: "#eab308",
      accentLight: "#fde047",
      accentForeground: "#0c0e12",
    });
    expect(btn.style.getPropertyValue("--timer-accent")).toBe("#eab308");
    expect(btn.style.getPropertyValue("--timer-accent-light")).toBe("#fde047");
    expect(btn.style.getPropertyValue("--timer-accent-fg")).toBe("#0c0e12");

    bar.setTimerState({ active: true, remainingText: "05:00", view: "timer" });
    expect(btn.style.getPropertyValue("--timer-accent")).toBe("");
    expect(btn.style.getPropertyValue("--timer-accent-fg")).toBe("");

    bar.setTimerState({
      active: true,
      remainingText: "05:00",
      view: "timer",
      accentColor: "#eab308",
      accentForeground: "#0c0e12",
    });
    bar.setTimerState({ active: false });
    expect(btn.style.getPropertyValue("--timer-accent")).toBe("");
    expect(btn.style.getPropertyValue("--timer-accent-fg")).toBe("");
  });
});

describe("the left-side hamburger menu button and setScale (#275)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("omits the menu button when onMenuClick is omitted (backwards compatibility)", () => {
    const { bar } = build();

    expect(bar.element.querySelector('[data-testid="menu-bar-button"]')).toBeNull();
    // Safe no-op when menu button is absent.
    bar.setMenuOpen(true);
  });

  it("renders a crisp SVG hamburger trigger with dialog semantics and tracks aria-expanded", () => {
    const onMenuClick = vi.fn();
    const bar = teacherBar({
      scale: "12h",
      onScaleChange: vi.fn(),
      onMenuClick,
    });
    document.body.append(bar.element);

    const menuBtn = bar.element.querySelector('[data-testid="menu-bar-button"]');
    if (!(menuBtn instanceof HTMLButtonElement)) throw new Error("missing menu button");

    expect(bar.element.firstElementChild).toBe(menuBtn);
    expect(menuBtn.getAttribute("aria-label")).toBe("Open menu");
    expect(menuBtn.getAttribute("aria-haspopup")).toBe("dialog");
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");

    const svgEl = menuBtn.querySelector("svg");
    expect(svgEl?.getAttribute("stroke")).toBe("currentColor");
    expect(svgEl?.getAttribute("stroke-width")).toBeTruthy();
    expect(svgEl?.getAttribute("stroke-linecap")).toBe("round");
    expect(svgEl?.hasAttribute("strokeWidth")).toBe(false);
    expect(svgEl?.querySelectorAll("line")).toHaveLength(3);

    bar.setMenuOpen(true);
    expect(menuBtn.getAttribute("aria-expanded")).toBe("true");
    bar.setMenuOpen(false);
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");

    menuBtn.click();
    expect(onMenuClick).toHaveBeenCalledTimes(1);
  });

  it("syncs scale switch state via setScale without invoking onScaleChange", () => {
    const { bar, group, inputs, onScaleChange } = build("1h");

    bar.setScale("12h");

    expect(group.dataset["scale"]).toBe("12h");
    expect(inputs.filter((input) => input.checked).map((input) => input.value)).toEqual(["12h"]);
    expect(onScaleChange).not.toHaveBeenCalled();
  });
});

describe("the top-bar preview pill (#277)", () => {
  beforeEach(() => {
    document.body.textContent = "";
  });

  it("omits the preview pill until setPreviewLabel is called with text, places it beside the menu button, and exits on click", () => {
    const onExitPreview = vi.fn();
    const bar = teacherBar({
      scale: "12h",
      onScaleChange: vi.fn(),
      onMenuClick: vi.fn(),
      onExitPreview,
    });
    document.body.append(bar.element);

    expect(bar.element.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();
    expect(bar.element.hasAttribute("data-preview-active")).toBe(false);

    bar.setPreviewLabel("Preview: Thu, Jan 4 · 9:15 AM");

    const menuBtn = bar.element.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement;
    const pill = bar.element.querySelector('[data-testid="preview-bar-pill"]') as HTMLButtonElement;
    expect(pill).not.toBeNull();
    expect(bar.element.firstElementChild).toBe(menuBtn);
    expect(menuBtn.nextElementSibling).toBe(pill);
    expect(bar.element.dataset["previewActive"]).toBe("true");
    expect(pill.hasAttribute("hidden")).toBe(false);
    expect(pill.querySelector(".preview-bar-pill-label")?.textContent).toBe(
      "Preview: Thu, Jan 4 · 9:15 AM"
    );
    expect(pill.querySelector(".preview-bar-pill-chip")?.textContent).toBe("Return to live");
    expect(pill.getAttribute("aria-label")).toBe(
      "Preview: Thu, Jan 4 · 9:15 AM — return to live time"
    );

    // Re-formatting label (e.g. toggling 12h <-> 24h) updates in place.
    bar.setPreviewLabel("Preview: Thu, Jan 4 · 09:15");
    expect(pill.querySelector(".preview-bar-pill-label")?.textContent).toBe(
      "Preview: Thu, Jan 4 · 09:15"
    );

    pill.click();
    expect(onExitPreview).toHaveBeenCalledTimes(1);

    // Clearing hides pill and removes data-preview-active.
    bar.setPreviewLabel(null);
    expect(pill.hasAttribute("hidden")).toBe(true);
    expect(bar.element.hasAttribute("data-preview-active")).toBe(false);
  });
});
