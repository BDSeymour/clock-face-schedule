/**
 * The teacher's controls, along the upper edge of the display.
 *
 * ADR 0008 places them: an adult standing at a wall-mounted touch board reaches the top of it
 * easily and a five-year-old does not, and the ADR is explicit that this is a first pass on a pilot
 * rather than an end state — height locks out a teacher in a wheelchair by the same property that
 * locks out the children.
 *
 * The bar is **always visible**, which the ADR settles and ADR 0009 pays for: the dial is bound by
 * the board's *height*, so vertical space the bar takes converts into horizontal room for the panel
 * and the labels rather than being lost. That is also what makes the scale switch legitimate at all
 * — a control that changes what the arcs already on screen *mean* carries the hazard that a person
 * glancing at the wall cannot know the mode was changed, and a persistent switch showing its own
 * position is the answer to it. A switch that is not on screen is not an indicator.
 *
 * HTML rather than SVG, which is why this sits outside `render/`: the bar is chrome around the
 * drawing, not part of it.
 */
import type { AgendaMode, DialScaleId } from "../shared/clock";
import { svg } from "./svg";

/**
 * The scales the switch offers, in the order it lays them out.
 *
 * 12 hours first because it is the default and the dial's inherited behaviour, so the thumb's
 * resting position is its left one. Named in plain words rather than as `12h` / `1h`: the parameter
 * spelling is for a URL, and this is read by a teacher.
 */
const SCALE_OPTIONS: readonly { id: DialScaleId; label: string }[] = [
  { id: "12h", label: "12 hours" },
  { id: "1h", label: "1 hour" }
];

const AGENDA_MODE_OPTIONS: readonly { id: AgendaMode; label: string }[] = [
  { id: "scrolling", label: "Upcoming" },
  { id: "day", label: "Full day" }
];

/** The radio group names. Shared by each pair, which is what makes each one control. */
const SCALE_INPUT_NAME = "dial-scale";
const AGENDA_MODE_INPUT_NAME = "agenda-mode";

export type TeacherBarTimerView = "clock" | "timer";

export type TeacherBarTimerState =
  | { active: false }
  | {
      active: true;
      remainingText: string;
      view: TeacherBarTimerView;
      expired?: boolean;
      paused?: boolean;
      accentColor?: string;
      accentLight?: string;
      accentForeground?: string;
    };

export interface TeacherBarParams {
  /** Which scale the dial opened on — the switch shows it rather than deciding it. */
  scale: DialScaleId;
  /**
   * Called with the scale a press selected, and never with the one already showing.
   *
   * The bar has changed its own appearance by the time this runs. That order is deliberate: the
   * dial's redraw is deferred behind a fade, and a control that waited for the picture would feel
   * broken to someone standing at the board.
   */
  onScaleChange(scale: DialScaleId): void;
  /** Which agenda display mode opened (`"scrolling"` default or `"day"`). Session-only, never persisted. */
  agendaMode?: AgendaMode;
  /** Called with the agenda mode a press selected, and never with the one already showing. */
  onAgendaModeChange?(mode: AgendaMode): void;
  /** Initial timer state shown by the top-bar timer button / view-toggle pill. */
  timerState?: TeacherBarTimerState;
  /**
   * Called when the timer button / view-toggle pill is pressed. When omitted, no timer button is
   * rendered so existing callers without timer wiring keep an unchanged toolbar DOM.
   */
  onTimerClick?(): void;
  /**
   * Called when the left-side hamburger menu trigger is pressed (#275). When omitted, no menu
   * button is rendered so existing callers without drawer wiring keep an unchanged toolbar DOM.
   */
  onMenuClick?(): void;
  /**
   * Called when the top-bar schedule preview pill (`data-testid="preview-bar-pill"`) is pressed
   * to return immediately to live time (#277).
   */
  onExitPreview?(): void;
}

export interface TeacherBarHandle {
  element: HTMLElement;
  setTimerState(state: TeacherBarTimerState): void;
  setTimerPopoverOpen(open: boolean): void;
  setMenuOpen(open: boolean): void;
  setScale(scale: DialScaleId): void;
  setPreviewLabel(label: string | null): void;
}

interface SegmentedSwitchConfig<T extends string> {
  groupClass: string;
  ariaLabel: string;
  datasetKey: string;
  inputName: string;
  options: readonly { id: T; label: string }[];
  initialValue: T;
  onChange(value: T): void;
}

function buildSegmentedSwitch<T extends string>({
  groupClass,
  ariaLabel,
  datasetKey,
  inputName,
  options,
  initialValue,
  onChange
}: SegmentedSwitchConfig<T>): HTMLElement {
  const group = document.createElement("div");
  group.className = `segmented-switch ${groupClass}`;
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", ariaLabel);
  group.dataset[datasetKey] = initialValue;

  const thumb = document.createElement("span");
  thumb.className = "segmented-switch-thumb";
  thumb.setAttribute("aria-hidden", "true");
  group.append(thumb);

  for (const option of options) {
    const label = document.createElement("label");
    label.className = "segmented-option";

    // Native radios, not buttons with `role="radio"`: arrow keys, roving focus and the one-checked
    // invariant all come free.
    const input = document.createElement("input");
    input.type = "radio";
    input.name = inputName;
    input.value = option.id;
    input.checked = option.id === initialValue;

    const text = document.createElement("span");
    text.className = "segmented-option-text";
    text.textContent = option.label;

    input.addEventListener("change", () => {
      if (!input.checked) return;
      group.dataset[datasetKey] = option.id;
      onChange(option.id);
    });

    label.append(input, text);
    group.append(label);
  }

  return group;
}

function activeTimerAriaLabel(
  state: Extract<TeacherBarTimerState, { active: true }>
): string {
  if (state.expired) {
    return "Dismiss expired timer";
  }
  const suffix = state.paused
    ? `${state.remainingText} remaining, paused`
    : `${state.remainingText} remaining`;
  return state.view === "timer"
    ? `Return to clock schedule (${suffix})`
    : `Show timer view (${suffix})`;
}

export function teacherBar({
  scale,
  onScaleChange,
  agendaMode = "scrolling",
  onAgendaModeChange,
  timerState = { active: false },
  onTimerClick,
  onMenuClick,
  onExitPreview
}: TeacherBarParams): TeacherBarHandle {
  // `role="toolbar"` now that ADR 0008's bar carries multiple controls rather than a single
  // radiogroup.
  const element = document.createElement("div");
  element.className = "bar-controls";
  element.setAttribute("role", "toolbar");
  element.setAttribute("aria-label", "Display controls");

  let menuButton: HTMLButtonElement | null = null;
  if (onMenuClick) {
    menuButton = document.createElement("button");
    menuButton.type = "button";
    menuButton.className = "menu-bar-button";
    menuButton.dataset["testid"] = "menu-bar-button";
    menuButton.setAttribute("aria-label", "Open menu");
    menuButton.setAttribute("aria-haspopup", "dialog");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.append(
      svg(
        "svg",
        {
          width: 24,
          height: 24,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": 2.25,
          "stroke-linecap": "round",
          "aria-hidden": "true"
        },
        [
          svg("line", { x1: 4, y1: 6, x2: 20, y2: 6 }),
          svg("line", { x1: 4, y1: 12, x2: 20, y2: 12 }),
          svg("line", { x1: 4, y1: 18, x2: 20, y2: 18 })
        ]
      )
    );
    menuButton.addEventListener("click", () => {
      onMenuClick();
    });
    element.append(menuButton);
  }

  const agendaGroup = buildSegmentedSwitch({
    groupClass: "agenda-mode-switch",
    ariaLabel: "Schedule scope",
    datasetKey: "agendaMode",
    inputName: AGENDA_MODE_INPUT_NAME,
    options: AGENDA_MODE_OPTIONS,
    initialValue: agendaMode,
    onChange: (next) => onAgendaModeChange?.(next)
  });

  const scaleGroup = buildSegmentedSwitch({
    groupClass: "scale-switch",
    ariaLabel: "Dial scale",
    datasetKey: "scale",
    inputName: SCALE_INPUT_NAME,
    options: SCALE_OPTIONS,
    initialValue: scale,
    onChange: onScaleChange
  });

  element.append(agendaGroup, scaleGroup);

  let currentTimerState: TeacherBarTimerState = timerState;
  let popoverOpen = false;
  let timerButton: HTMLButtonElement | null = null;

  function renderTimerButton(state: TeacherBarTimerState): void {
    if (!timerButton) return;

    if (!state.active) {
      timerButton.textContent = "⏱ Timer";
      timerButton.dataset["timerState"] = "idle";
      timerButton.removeAttribute("data-timer-view");
      timerButton.removeAttribute("aria-pressed");
      timerButton.removeAttribute("aria-label");
      timerButton.setAttribute("aria-haspopup", "dialog");
      timerButton.setAttribute("aria-expanded", String(popoverOpen));
      timerButton.style.removeProperty("--timer-accent");
      timerButton.style.removeProperty("--timer-accent-light");
      timerButton.style.removeProperty("--timer-accent-fg");
      return;
    }

    if (state.accentColor) {
      timerButton.style.setProperty("--timer-accent", state.accentColor);
      if (state.accentLight) {
        timerButton.style.setProperty("--timer-accent-light", state.accentLight);
      } else {
        timerButton.style.removeProperty("--timer-accent-light");
      }
      if (state.accentForeground) {
        timerButton.style.setProperty("--timer-accent-fg", state.accentForeground);
      } else {
        timerButton.style.removeProperty("--timer-accent-fg");
      }
    } else {
      timerButton.style.removeProperty("--timer-accent");
      timerButton.style.removeProperty("--timer-accent-light");
      timerButton.style.removeProperty("--timer-accent-fg");
    }

    if (state.expired) {
      timerButton.textContent = "Dismiss";
      timerButton.dataset["timerState"] = "expired";
      timerButton.dataset["timerView"] = state.view;
      timerButton.removeAttribute("aria-pressed");
      timerButton.setAttribute("aria-label", activeTimerAriaLabel(state));
      timerButton.removeAttribute("aria-haspopup");
      timerButton.removeAttribute("aria-expanded");
      return;
    }

    const visualState = state.paused ? "paused" : "running";
    timerButton.textContent = `⏱ ${state.remainingText}`;
    timerButton.dataset["timerState"] = visualState;
    timerButton.dataset["timerView"] = state.view;
    timerButton.setAttribute("aria-pressed", state.view === "timer" ? "true" : "false");
    timerButton.setAttribute("aria-label", activeTimerAriaLabel(state));
    timerButton.removeAttribute("aria-haspopup");
    timerButton.removeAttribute("aria-expanded");
  }

  if (onTimerClick) {
    timerButton = document.createElement("button");
    timerButton.type = "button";
    timerButton.className = "timer-bar-button";
    timerButton.dataset["testid"] = "timer-bar-button";
    timerButton.addEventListener("click", () => {
      onTimerClick();
    });
    renderTimerButton(currentTimerState);
    element.append(timerButton);
  }

  function setTimerState(state: TeacherBarTimerState): void {
    if (state.active || currentTimerState.active) {
      popoverOpen = false;
    }
    currentTimerState = state;
    renderTimerButton(state);
  }

  function setTimerPopoverOpen(open: boolean): void {
    popoverOpen = open;
    if (!timerButton || currentTimerState.active) return;
    timerButton.setAttribute("aria-expanded", String(open));
  }

  function setMenuOpen(open: boolean): void {
    if (!menuButton) return;
    menuButton.setAttribute("aria-expanded", String(open));
  }

  let previewPill: HTMLButtonElement | null = null;
  let previewLabelEl: HTMLSpanElement | null = null;

  function ensurePreviewPill(): HTMLButtonElement {
    if (previewPill) return previewPill;
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "preview-bar-pill";
    pill.dataset["testid"] = "preview-bar-pill";

    const icon = svg(
      "svg",
      {
        width: 18,
        height: 14,
        viewBox: "0 0 18 14",
        fill: "currentColor",
        "aria-hidden": "true",
        class: "preview-bar-pill-icon"
      },
      [svg("path", { d: "M1 1 L9 7 L1 13 Z M9 1 L17 7 L9 13 Z" })]
    );

    const labelSpan = document.createElement("span");
    labelSpan.className = "preview-bar-pill-label";

    const chip = document.createElement("span");
    chip.className = "preview-bar-pill-chip";
    chip.textContent = "Return to live";

    pill.append(icon, labelSpan, chip);
    pill.addEventListener("click", () => {
      onExitPreview?.();
    });

    if (menuButton) {
      element.insertBefore(pill, menuButton.nextSibling);
    } else {
      element.insertBefore(pill, agendaGroup);
    }

    previewPill = pill;
    previewLabelEl = labelSpan;
    return pill;
  }

  function setPreviewLabel(label: string | null): void {
    if (label === null) {
      element.removeAttribute("data-preview-active");
      if (previewPill) {
        previewPill.toggleAttribute("hidden", true);
      }
      return;
    }
    const pill = ensurePreviewPill();
    if (previewLabelEl) previewLabelEl.textContent = label;
    pill.setAttribute("aria-label", `${label} — return to live time`);
    pill.toggleAttribute("hidden", false);
    element.dataset["previewActive"] = "true";
  }

  function setScale(next: DialScaleId): void {
    scaleGroup.dataset["scale"] = next;
    for (const input of scaleGroup.querySelectorAll("input")) {
      input.checked = input.value === next;
    }
  }

  return {
    element,
    setTimerState,
    setTimerPopoverOpen,
    setMenuOpen,
    setScale,
    setPreviewLabel
  };
}
