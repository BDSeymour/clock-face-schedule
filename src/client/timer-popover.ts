/**
 * Teacher-facing timer setup popover and clear confirmation dialog (#47, #48).
 *
 * Pure HTML DOM builders (strictly `document.createElement` and `textContent`, no SVG dependencies,
 * no imports from `shared/clock`) so the controls remain self-contained and testable under jsdom.
 */

export type TimerPopoverStyle = "bands" | "pie";
export type TimerPopoverDirection = "empties" | "fills";

export interface TimerPopoverSettings {
  durationSeconds: number;
  style: TimerPopoverStyle;
  direction: TimerPopoverDirection;
  showDigital: boolean;
  muted: boolean;
}

export interface TimerSetupPopoverParams {
  initial: TimerPopoverSettings;
  /** Optional lower duration floor (e.g. `1` when pre-filled from an active event with `< 60s` left). */
  minDurationSeconds?: number;
  onStart(settings: TimerPopoverSettings): void;
  onClose(): void;
}

export interface TimerSetupPopoverHandle {
  element: HTMLElement;
  destroy(): void;
}

export interface TimerClearConfirmDialogParams {
  onConfirm(): void;
  onCancel(): void;
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface TimerClearConfirmDialogHandle {
  element: HTMLElement;
  destroy(): void;
}

export const TIMER_MIN_DURATION_SECONDS = 1;
export const TIMER_MAX_DURATION_SECONDS = 43_200;
export const TIMER_PRESET_MINUTES = [1, 2, 5, 10, 20] as const;

const STEPPER_SUB_MINUTE_STOP_SECONDS = 15;

function clampDurationSeconds(seconds: number, minSeconds = TIMER_MIN_DURATION_SECONDS): number {
  const safeMin = Math.max(1, Math.min(TIMER_MAX_DURATION_SECONDS, Math.round(minSeconds)));
  if (!Number.isFinite(seconds)) return safeMin;
  return Math.min(
    TIMER_MAX_DURATION_SECONDS,
    Math.max(safeMin, Math.round(seconds))
  );
}

/**
 * Apply a stepper delta while letting `-15s` land cleanly on `00:15` before stepping down to `1s`
 * (e.g. `01:00 -> 00:45 -> 00:30 -> 00:15 -> 00:01`, or `00:26 -> 00:15 -> 00:01`).
 */
function stepDurationSeconds(
  currentSeconds: number,
  delta: number,
  minSeconds = TIMER_MIN_DURATION_SECONDS
): number {
  if (
    delta === -STEPPER_SUB_MINUTE_STOP_SECONDS &&
    currentSeconds > STEPPER_SUB_MINUTE_STOP_SECONDS &&
    currentSeconds + delta < STEPPER_SUB_MINUTE_STOP_SECONDS &&
    minSeconds <= STEPPER_SUB_MINUTE_STOP_SECONDS
  ) {
    return STEPPER_SUB_MINUTE_STOP_SECONDS;
  }
  return clampDurationSeconds(currentSeconds + delta, minSeconds);
}

function formatDurationMmSs(seconds: number, minSeconds = TIMER_MIN_DURATION_SECONDS): string {
  const clamped = clampDurationSeconds(seconds, minSeconds);
  const minutes = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

let clearDialogCounter = 0;

function attachEscapeListener(onEscape: () => void): () => void {
  let destroyed = false;

  function onKeyDown(event: KeyboardEvent): void {
    if (destroyed || event.key !== "Escape") return;
    event.preventDefault();
    onEscape();
  }

  document.addEventListener("keydown", onKeyDown);
  return () => {
    destroyed = true;
    document.removeEventListener("keydown", onKeyDown);
  };
}

interface SegmentedButtonOption<T extends string> {
  value: T;
  label: string;
  testId: string;
}

function buildSegmentedGroup<T extends string>(params: {
  ariaLabel: string;
  className: string;
  options: readonly SegmentedButtonOption<T>[];
  initialValue: T;
  onSelect(value: T): void;
}): HTMLElement {
  const group = document.createElement("div");
  group.className = `timer-popover-segmented ${params.className}`;
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", params.ariaLabel);

  const buttons: { value: T; button: HTMLButtonElement }[] = [];

  function syncActive(selected: T): void {
    for (const entry of buttons) {
      const active = entry.value === selected;
      entry.button.setAttribute("aria-pressed", String(active));
      entry.button.dataset["active"] = String(active);
    }
  }

  for (const option of params.options) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "timer-popover-segment";
    button.dataset["testid"] = option.testId;
    button.textContent = option.label;
    button.addEventListener("click", () => {
      syncActive(option.value);
      params.onSelect(option.value);
    });
    buttons.push({ value: option.value, button });
    group.append(button);
  }

  syncActive(params.initialValue);
  return group;
}

function buildToggleRow(params: {
  label: string;
  testId: string;
  initialChecked: boolean;
  onChange(checked: boolean): void;
}): HTMLElement {
  const row = document.createElement("label");
  row.className = "timer-popover-toggle";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = "timer-popover-checkbox";
  input.dataset["testid"] = params.testId;
  input.checked = params.initialChecked;
  input.addEventListener("change", () => {
    params.onChange(input.checked);
  });

  const text = document.createElement("span");
  text.className = "timer-popover-toggle-label";
  text.textContent = params.label;

  row.append(input, text);
  return row;
}

/**
 * Builds the classroom timer setup popover (`role="dialog"`).
 *
 * The `Start` button invokes `onStart(settings)` synchronously inside its click handler so the host
 * can unlock Web Audio within the same user gesture.
 */
export function timerSetupPopover({
  initial,
  minDurationSeconds = TIMER_MIN_DURATION_SECONDS,
  onStart,
  onClose
}: TimerSetupPopoverParams): TimerSetupPopoverHandle {
  const effectiveMin = Math.max(1, Math.min(TIMER_MAX_DURATION_SECONDS, Math.round(minDurationSeconds)));
  const state: TimerPopoverSettings = {
    durationSeconds: clampDurationSeconds(initial.durationSeconds, effectiveMin),
    style: initial.style,
    direction: initial.direction,
    showDigital: initial.showDigital,
    muted: initial.muted
  };

  const element = document.createElement("div");
  element.className = "timer-popover";
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-label", "Set timer");
  element.dataset["testid"] = "timer-setup-popover";

  const presetsRow = document.createElement("div");
  presetsRow.className = "timer-popover-presets";
  presetsRow.setAttribute("role", "group");
  presetsRow.setAttribute("aria-label", "Preset durations");

  const presetButtons: { minutes: number; button: HTMLButtonElement }[] = [];

  const readout = document.createElement("span");
  readout.className = "timer-popover-duration";
  readout.dataset["testid"] = "timer-popover-duration";
  readout.setAttribute("aria-live", "polite");

  const stepperSpecs = [
    { delta: -60, label: "-1m", ariaLabel: "Subtract 1 minute", testId: "timer-step-minus-1m" },
    { delta: -15, label: "-15s", ariaLabel: "Subtract 15 seconds", testId: "timer-step-minus-15s" },
    { delta: 15, label: "+15s", ariaLabel: "Add 15 seconds", testId: "timer-step-plus-15s" },
    { delta: 60, label: "+1m", ariaLabel: "Add 1 minute", testId: "timer-step-plus-1m" }
  ] as const;

  const decreaseButtons: HTMLButtonElement[] = [];
  const increaseButtons: HTMLButtonElement[] = [];

  function syncDurationUi(): void {
    readout.textContent = formatDurationMmSs(state.durationSeconds, effectiveMin);

    for (const entry of presetButtons) {
      const selected = entry.minutes * 60 === state.durationSeconds;
      entry.button.setAttribute("aria-pressed", String(selected));
    }

    const atMin = state.durationSeconds <= effectiveMin;
    const atMax = state.durationSeconds >= TIMER_MAX_DURATION_SECONDS;
    for (const btn of decreaseButtons) {
      btn.setAttribute("aria-disabled", String(atMin));
    }
    for (const btn of increaseButtons) {
      btn.setAttribute("aria-disabled", String(atMax));
    }
  }

  function setDuration(nextSeconds: number): void {
    state.durationSeconds = clampDurationSeconds(nextSeconds, effectiveMin);
    syncDurationUi();
  }

  for (const minutes of TIMER_PRESET_MINUTES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "timer-preset-button";
    btn.dataset["presetMinutes"] = String(minutes);
    btn.textContent = `${minutes} min`;
    btn.addEventListener("click", () => {
      setDuration(minutes * 60);
    });
    presetButtons.push({ minutes, button: btn });
    presetsRow.append(btn);
  }

  const durationRow = document.createElement("div");
  durationRow.className = "timer-popover-duration-row";
  durationRow.setAttribute("role", "group");
  durationRow.setAttribute("aria-label", "Adjust duration");

  for (const spec of stepperSpecs) {
    if (spec.delta === 15) {
      durationRow.append(readout);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "timer-stepper-button";
    btn.dataset["testid"] = spec.testId;
    btn.setAttribute("aria-label", spec.ariaLabel);
    btn.textContent = spec.label;
    btn.addEventListener("click", () => {
      setDuration(stepDurationSeconds(state.durationSeconds, spec.delta, effectiveMin));
    });
    if (spec.delta < 0) {
      decreaseButtons.push(btn);
    } else {
      increaseButtons.push(btn);
    }
    durationRow.append(btn);
  }

  syncDurationUi();

  const optionsGroup = document.createElement("div");
  optionsGroup.className = "timer-popover-options";

  const styleToggle = buildSegmentedGroup<TimerPopoverStyle>({
    ariaLabel: "Timer style",
    className: "timer-style-switch",
    options: [
      { value: "bands", label: "Bands", testId: "timer-style-bands" },
      { value: "pie", label: "Pie", testId: "timer-style-pie" }
    ],
    initialValue: state.style,
    onSelect: (style) => {
      state.style = style;
    }
  });

  const directionToggle = buildSegmentedGroup<TimerPopoverDirection>({
    ariaLabel: "Timer direction",
    className: "timer-direction-switch",
    options: [
      { value: "empties", label: "Empties", testId: "timer-direction-empties" },
      { value: "fills", label: "Fills", testId: "timer-direction-fills" }
    ],
    initialValue: state.direction,
    onSelect: (direction) => {
      state.direction = direction;
    }
  });

  const digitalToggle = buildToggleRow({
    label: "Digital readout",
    testId: "timer-toggle-digital",
    initialChecked: state.showDigital,
    onChange: (checked) => {
      state.showDigital = checked;
    }
  });

  const mutedToggle = buildToggleRow({
    label: "Mute chime",
    testId: "timer-toggle-muted",
    initialChecked: state.muted,
    onChange: (checked) => {
      state.muted = checked;
    }
  });

  optionsGroup.append(styleToggle, directionToggle, digitalToggle, mutedToggle);

  const actionsRow = document.createElement("div");
  actionsRow.className = "timer-popover-actions";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "timer-popover-cancel";
  cancelButton.dataset["testid"] = "timer-popover-cancel";
  cancelButton.textContent = "Cancel";
  cancelButton.addEventListener("click", () => {
    onClose();
  });

  const startButton = document.createElement("button");
  startButton.type = "button";
  startButton.className = "timer-popover-start";
  startButton.dataset["testid"] = "timer-popover-start";
  startButton.textContent = "Start";
  startButton.addEventListener("click", () => {
    onStart({
      durationSeconds: state.durationSeconds,
      style: state.style,
      direction: state.direction,
      showDigital: state.showDigital,
      muted: state.muted
    });
  });

  actionsRow.append(cancelButton, startButton);
  element.append(presetsRow, durationRow, optionsGroup, actionsRow);

  const destroy = attachEscapeListener(onClose);
  return { element, destroy };
}

/**
 * Builds the Skylight-style mis-tap guard modal for clearing an active timer (`role="alertdialog"`).
 */
export function timerClearConfirmDialog({
  onConfirm,
  onCancel,
  title = "Stop and Clear Timer?",
  description = "The active countdown will be discarded.",
  confirmLabel = "Clear Timer",
  cancelLabel = "Keep Running"
}: TimerClearConfirmDialogParams): TimerClearConfirmDialogHandle {
  clearDialogCounter += 1;
  const titleId = `timer-clear-dialog-title-${clearDialogCounter}`;
  const descId = `timer-clear-dialog-desc-${clearDialogCounter}`;

  const element = document.createElement("div");
  element.className = "timer-clear-dialog";
  element.setAttribute("role", "alertdialog");
  element.setAttribute("aria-modal", "true");
  element.setAttribute("aria-labelledby", titleId);
  element.setAttribute("aria-describedby", descId);
  element.dataset["testid"] = "timer-clear-dialog";

  const heading = document.createElement("h2");
  heading.id = titleId;
  heading.className = "timer-clear-title";
  heading.textContent = title;

  const descEl = document.createElement("p");
  descEl.id = descId;
  descEl.className = "timer-clear-description";
  descEl.textContent = description;

  const actions = document.createElement("div");
  actions.className = "timer-clear-actions";

  const keepRunningButton = document.createElement("button");
  keepRunningButton.type = "button";
  keepRunningButton.className = "timer-clear-cancel";
  keepRunningButton.dataset["testid"] = "timer-clear-cancel";
  keepRunningButton.textContent = cancelLabel;
  keepRunningButton.addEventListener("click", () => {
    onCancel();
  });

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "timer-clear-confirm";
  clearButton.dataset["testid"] = "timer-clear-confirm";
  clearButton.textContent = confirmLabel;
  clearButton.addEventListener("click", () => {
    onConfirm();
  });

  actions.append(keepRunningButton, clearButton);
  element.append(heading, descEl, actions);

  const destroy = attachEscapeListener(onCancel);
  return { element, destroy };
}
