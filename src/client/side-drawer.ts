/**
 * Left-anchored slide-over navigation drawer & live preferences menu (#275).
 *
 * Houses three regions in order:
 * 1. `"Live interaction"` — reserved mount slot (`liveSlot`) for Wave 3B (`#277`), hidden when empty.
 * 2. `"Display preferences"` — the 6 preferences without existing top-bar/popover UI.
 * 3. Footer `"Reset to defaults"` with an inline two-tap confirmation safeguard.
 *
 * Pure HTML DOM builder (strictly `document.createElement` and `textContent`, zero `innerHTML`).
 */
import {
  type AgendaSide,
  type DisplayLocale,
  type TimeFormat,
  DISPLAY_LOCALES,
  DISPLAY_LOCALE_ENDONYMS,
  formatLocaleTime,
} from "../shared/clock";
import { svg } from "./svg";

export interface SideDrawerPreferences {
  showSeconds: boolean;
  showEventDurations: boolean;
  timeFormat: TimeFormat;
  locale: DisplayLocale;
  showDate: boolean;
  showAgendaPanel: boolean;
  showDigitalTimes: boolean;
  agendaSide: AgendaSide;
}

export interface SideDrawerParams {
  initial: SideDrawerPreferences;
  onChange(patch: Partial<SideDrawerPreferences>): void;
  onReset(): void;
  onClose?(): void;
  /** Optional resolver for the element that should regain focus when the drawer closes. */
  returnFocusTo?: () => HTMLElement | null;
}

export interface SideDrawerHandle {
  element: HTMLElement;
  /** Mount container for future live interaction controls (#277). Hidden while empty. */
  liveSlot: HTMLElement;
  /** Show/hide the `"Live interaction"` section; omitted defaults to `liveSlot.childElementCount > 0`. */
  setHasLiveContent(hasContent?: boolean): void;
  isOpen(): boolean;
  open(): void;
  close(options?: { restoreFocus?: boolean }): void;
  setValues(values: SideDrawerPreferences): void;
  destroy(): void;
}

const TIME_FORMAT_OPTIONS: readonly { id: TimeFormat; label: string }[] = [
  { id: "12h", label: "12h" },
  { id: "24h", label: "24h" },
];

const LOCALE_OPTIONS: readonly { id: DisplayLocale; label: string }[] = DISPLAY_LOCALES.map(
  (id) => ({ id, label: DISPLAY_LOCALE_ENDONYMS[id] })
);

const AGENDA_SIDE_OPTIONS: readonly { id: AgendaSide; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

interface SwitchControl {
  row: HTMLElement;
  button: HTMLButtonElement;
  setChecked(checked: boolean): void;
  setDisabled(disabled: boolean): void;
}

interface SegmentedControl<T extends string> {
  row: HTMLElement;
  group: HTMLElement;
  setValue(value: T): void;
  setDisabled(disabled: boolean): void;
}

let drawerInstanceCounter = 0;

function buildSwitchRow(params: {
  id: string;
  label: string;
  subtitle?: string;
  testId: string;
  initial: boolean;
  onToggle(next: boolean): void;
}): SwitchControl {
  const row = document.createElement("div");
  row.className = "side-drawer-row";

  const textWrap = document.createElement("div");
  textWrap.className = "side-drawer-row-text";

  const labelEl = document.createElement("label");
  labelEl.className = "side-drawer-row-label";
  labelEl.htmlFor = params.id;
  labelEl.textContent = params.label;
  textWrap.append(labelEl);

  if (params.subtitle) {
    const subEl = document.createElement("span");
    subEl.className = "side-drawer-row-subtitle";
    subEl.textContent = params.subtitle;
    textWrap.append(subEl);
  }

  const button = document.createElement("button");
  button.type = "button";
  button.id = params.id;
  button.className = "drawer-switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", String(params.initial));
  button.dataset["testid"] = params.testId;

  const track = document.createElement("span");
  track.className = "drawer-switch-track";
  track.setAttribute("aria-hidden", "true");

  const thumb = document.createElement("span");
  thumb.className = "drawer-switch-thumb";
  track.append(thumb);
  button.append(track);

  let checked = params.initial;
  function applyChecked(next: boolean): void {
    checked = next;
    button.setAttribute("aria-checked", String(next));
  }

  button.addEventListener("click", () => {
    if (button.disabled) return;
    const next = !checked;
    applyChecked(next);
    params.onToggle(next);
  });

  row.append(textWrap, button);

  return {
    row,
    button,
    setChecked: applyChecked,
    setDisabled(disabled: boolean): void {
      button.disabled = disabled;
      button.setAttribute("aria-disabled", String(disabled));
      row.classList.toggle("side-drawer-row--disabled", disabled);
    },
  };
}

function buildSegmentedRow<T extends string>(params: {
  label: string;
  inputName: string;
  testId: string;
  options: readonly { id: T; label: string }[];
  initial: T;
  onSelect(value: T): void;
}): SegmentedControl<T> {
  const row = document.createElement("div");
  row.className = "side-drawer-row side-drawer-row--stacked";

  const labelEl = document.createElement("span");
  labelEl.className = "side-drawer-row-label";
  labelEl.textContent = params.label;

  const group = document.createElement("div");
  group.className = "drawer-segmented";
  group.style.gridTemplateColumns = `repeat(${params.options.length}, minmax(0, 1fr))`;
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", params.label);
  group.dataset["testid"] = params.testId;
  group.dataset["value"] = params.initial;

  const inputs: HTMLInputElement[] = [];

  for (const option of params.options) {
    const optionLabel = document.createElement("label");
    optionLabel.className = "drawer-segmented-option";

    const input = document.createElement("input");
    input.type = "radio";
    input.name = params.inputName;
    input.value = option.id;
    input.checked = option.id === params.initial;
    input.dataset["testid"] = `${params.testId}-${option.id}`;

    const text = document.createElement("span");
    text.className = "drawer-segmented-text";
    text.textContent = option.label;

    input.addEventListener("change", () => {
      if (!input.checked || input.disabled) return;
      group.dataset["value"] = option.id;
      params.onSelect(option.id);
    });

    optionLabel.append(input, text);
    group.append(optionLabel);
    inputs.push(input);
  }

  row.append(labelEl, group);

  return {
    row,
    group,
    setValue(value: T): void {
      group.dataset["value"] = value;
      for (const input of inputs) {
        input.checked = input.value === value;
      }
    },
    setDisabled(disabled: boolean): void {
      group.setAttribute("aria-disabled", String(disabled));
      row.classList.toggle("side-drawer-row--disabled", disabled);
      for (const input of inputs) {
        input.disabled = disabled;
      }
    },
  };
}

export type SyncCalendarState = "idle" | "syncing" | "error";

export interface SyncCalendarControlParams {
  timeFormat: TimeFormat;
  locale?: DisplayLocale;
  initialLastSyncedAt?: Date | null;
  onSync(): void;
}

export interface SyncCalendarControlHandle {
  element: HTMLElement;
  button: HTMLButtonElement;
  setState(state: SyncCalendarState, options?: { lastSyncedAt?: Date | null }): void;
  setTimeFormat(timeFormat: TimeFormat): void;
  setLocale(locale: DisplayLocale): void;
  destroy(): void;
}

function formatSyncTime(date: Date, timeFormat: TimeFormat, locale: DisplayLocale): string {
  return formatLocaleTime(date, timeFormat, locale);
}

/**
 * Manual calendar sync action mounted in `sideDrawer.liveSlot` (#291).
 *
 * Kept out of demo/preview mode by the caller (`boot-coordinator.ts`) because `?demo=1` has no
 * live Google Calendar backend. Pure DOM with kebab-case SVG attributes via `svg()`.
 */
export function syncCalendarControl({
  timeFormat: initialTimeFormat,
  locale: initialLocale = "en",
  initialLastSyncedAt = null,
  onSync,
}: SyncCalendarControlParams): SyncCalendarControlHandle {
  let state: SyncCalendarState = "idle";
  let timeFormat: TimeFormat = initialTimeFormat;
  let locale: DisplayLocale = initialLocale;
  let lastSyncedAt: Date | null =
    initialLastSyncedAt !== null ? new Date(initialLastSyncedAt.getTime()) : null;

  const element = document.createElement("div");
  element.className = "sync-calendar";
  element.dataset["testid"] = "sync-calendar-control";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "sync-calendar-button";
  button.dataset["testid"] = "sync-calendar-button";

  const iconWrap = document.createElement("span");
  iconWrap.className = "sync-calendar-icon-wrap";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.append(
    svg(
      "svg",
      {
        class: "sync-calendar-icon",
        width: 20,
        height: 20,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2.25,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
      },
      [
        svg("path", { d: "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" }),
        svg("path", { d: "M3 3v5h5" }),
        svg("path", { d: "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" }),
        svg("path", { d: "M16 16h5v5" }),
      ]
    )
  );

  const textWrap = document.createElement("span");
  textWrap.className = "sync-calendar-text";

  const labelEl = document.createElement("span");
  labelEl.className = "sync-calendar-label";
  labelEl.dataset["testid"] = "sync-calendar-label";

  const subtitleEl = document.createElement("span");
  subtitleEl.className = "sync-calendar-subtitle";
  subtitleEl.dataset["testid"] = "sync-calendar-subtitle";
  subtitleEl.setAttribute("aria-live", "polite");

  textWrap.append(labelEl, subtitleEl);
  button.append(iconWrap, textWrap);
  element.append(button);

  function render(): void {
    const busy = state === "syncing";
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
    button.dataset["syncState"] = state;

    labelEl.textContent = busy ? "Syncing…" : "Sync calendar";

    let nextSubtitle: string;
    if (state === "error") {
      nextSubtitle = "Sync failed — tap to retry";
    } else if (lastSyncedAt !== null) {
      nextSubtitle = `Last synced ${formatSyncTime(lastSyncedAt, timeFormat, locale)}`;
    } else if (busy) {
      nextSubtitle = "Fetching calendar…";
    } else {
      nextSubtitle = "Fetch latest events";
    }
    if (subtitleEl.textContent !== nextSubtitle) {
      subtitleEl.textContent = nextSubtitle;
    }
  }

  button.addEventListener("click", () => {
    if (button.disabled) return;
    onSync();
  });

  render();

  return {
    element,
    button,
    setState(nextState: SyncCalendarState, options?: { lastSyncedAt?: Date | null }): void {
      state = nextState;
      if (options && "lastSyncedAt" in options) {
        lastSyncedAt =
          options.lastSyncedAt !== null && options.lastSyncedAt !== undefined
            ? new Date(options.lastSyncedAt.getTime())
            : null;
      }
      render();
    },
    setTimeFormat(nextFormat: TimeFormat): void {
      timeFormat = nextFormat;
      render();
    },
    setLocale(nextLocale: DisplayLocale): void {
      locale = nextLocale;
      render();
    },
    destroy(): void {
      element.remove();
    },
  };
}

export function sideDrawer({
  initial,
  onChange,
  onReset,
  onClose,
  returnFocusTo,
}: SideDrawerParams): SideDrawerHandle {
  drawerInstanceCounter += 1;
  const idPrefix = `side-drawer-${drawerInstanceCounter}`;

  let currentValues: SideDrawerPreferences = { ...initial };
  let opened = false;
  let destroyed = false;
  let previousFocus: HTMLElement | null = null;
  let resetConfirming = false;
  let liveVisibilityOverride: boolean | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "side-drawer-backdrop";
  backdrop.dataset["testid"] = "side-drawer-backdrop";
  backdrop.toggleAttribute("hidden", true);

  const titleId = `${idPrefix}-title`;

  const drawer = document.createElement("aside");
  drawer.className = "side-drawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-modal", "true");
  drawer.setAttribute("aria-labelledby", titleId);
  drawer.dataset["testid"] = "side-drawer";

  const header = document.createElement("div");
  header.className = "side-drawer-header";

  const title = document.createElement("h2");
  title.id = titleId;
  title.className = "side-drawer-title";
  title.textContent = "Menu";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "side-drawer-close";
  closeButton.dataset["testid"] = "side-drawer-close";
  closeButton.setAttribute("aria-label", "Close menu");
  closeButton.append(
    svg(
      "svg",
      {
        width: 20,
        height: 20,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 2.25,
        "stroke-linecap": "round",
        "aria-hidden": "true",
      },
      [
        svg("line", { x1: 6, y1: 6, x2: 18, y2: 18 }),
        svg("line", { x1: 18, y1: 6, x2: 6, y2: 18 }),
      ]
    )
  );
  header.append(title, closeButton);

  const body = document.createElement("div");
  body.className = "side-drawer-body";

  // Top section: reserved mount point for #277 live interaction preview, hidden while empty.
  const liveSection = document.createElement("section");
  liveSection.className = "side-drawer-section";
  liveSection.dataset["testid"] = "side-drawer-live-section";

  const liveHeading = document.createElement("h3");
  liveHeading.className = "side-drawer-section-title";
  liveHeading.textContent = "Live interaction";

  const liveSlot = document.createElement("div");
  liveSlot.className = "side-drawer-live-slot";
  liveSlot.dataset["testid"] = "side-drawer-live-slot";

  liveSection.append(liveHeading, liveSlot);

  function syncLiveVisibility(): void {
    const hasContent =
      liveVisibilityOverride !== null ? liveVisibilityOverride : liveSlot.childElementCount > 0;
    liveSection.toggleAttribute("hidden", !hasContent);
  }
  syncLiveVisibility();

  let liveObserver: MutationObserver | null = null;
  if (typeof MutationObserver === "function") {
    liveObserver = new MutationObserver(() => {
      if (liveVisibilityOverride === null) {
        syncLiveVisibility();
      }
    });
    liveObserver.observe(liveSlot, { childList: true });
  }

  // Middle section: Option P1 — the 6 preferences without existing top-bar or popover UI.
  const prefsSection = document.createElement("section");
  prefsSection.className = "side-drawer-section";
  prefsSection.dataset["testid"] = "side-drawer-prefs-section";

  const prefsHeading = document.createElement("h3");
  prefsHeading.className = "side-drawer-section-title";
  prefsHeading.textContent = "Display preferences";

  function cancelResetConfirmation(): void {
    if (!resetConfirming) return;
    resetConfirming = false;
    resetConfirmRow.toggleAttribute("hidden", true);
    resetButton.toggleAttribute("hidden", false);
  }

  function applyPreferenceChange(patch: Partial<SideDrawerPreferences>): void {
    cancelResetConfirmation();
    currentValues = { ...currentValues, ...patch };
    syncAgendaDependentState();
    onChange(patch);
  }

  const secondsControl = buildSwitchRow({
    id: `${idPrefix}-show-seconds`,
    label: "Second hand",
    testId: "pref-show-seconds",
    initial: currentValues.showSeconds,
    onToggle: (showSeconds) => applyPreferenceChange({ showSeconds }),
  });

  const durationsControl = buildSwitchRow({
    id: `${idPrefix}-show-durations`,
    label: "Event durations",
    subtitle: "Arcs, labels & agenda",
    testId: "pref-show-event-durations",
    initial: currentValues.showEventDurations,
    onToggle: (showEventDurations) => applyPreferenceChange({ showEventDurations }),
  });

  const timeFormatControl = buildSegmentedRow<TimeFormat>({
    label: "Time format",
    inputName: `${idPrefix}-time-format`,
    testId: "pref-time-format",
    options: TIME_FORMAT_OPTIONS,
    initial: currentValues.timeFormat,
    onSelect: (timeFormat) => applyPreferenceChange({ timeFormat }),
  });

  const localeControl = buildSegmentedRow<DisplayLocale>({
    label: "Language",
    inputName: `${idPrefix}-locale`,
    testId: "pref-locale",
    options: LOCALE_OPTIONS,
    initial: currentValues.locale,
    onSelect: (locale) => applyPreferenceChange({ locale }),
  });

  const showDateControl = buildSwitchRow({
    id: `${idPrefix}-show-date`,
    label: "Date header",
    subtitle: "Above the dial",
    testId: "pref-show-date",
    initial: currentValues.showDate,
    onToggle: (showDate) => applyPreferenceChange({ showDate }),
  });

  const agendaPanelControl = buildSwitchRow({
    id: `${idPrefix}-show-agenda-panel`,
    label: "Agenda panel",
    testId: "pref-show-agenda-panel",
    initial: currentValues.showAgendaPanel,
    onToggle: (showAgendaPanel) => applyPreferenceChange({ showAgendaPanel }),
  });

  const digitalTimesControl = buildSwitchRow({
    id: `${idPrefix}-show-digital-times`,
    label: "Agenda clock times",
    testId: "pref-show-digital-times",
    initial: currentValues.showDigitalTimes,
    onToggle: (showDigitalTimes) => applyPreferenceChange({ showDigitalTimes }),
  });

  const agendaSideControl = buildSegmentedRow<AgendaSide>({
    label: "Agenda side",
    inputName: `${idPrefix}-agenda-side`,
    testId: "pref-agenda-side",
    options: AGENDA_SIDE_OPTIONS,
    initial: currentValues.agendaSide,
    onSelect: (agendaSide) => applyPreferenceChange({ agendaSide }),
  });

  function syncAgendaDependentState(): void {
    const agendaOff = !currentValues.showAgendaPanel;
    digitalTimesControl.setDisabled(agendaOff);
    agendaSideControl.setDisabled(agendaOff);
  }
  syncAgendaDependentState();

  prefsSection.append(
    prefsHeading,
    localeControl.row,
    showDateControl.row,
    secondsControl.row,
    durationsControl.row,
    timeFormatControl.row,
    agendaPanelControl.row,
    digitalTimesControl.row,
    agendaSideControl.row
  );

  body.append(liveSection, prefsSection);

  // Footer: "Reset to defaults" with inline 2-tap safeguard.
  const footer = document.createElement("div");
  footer.className = "side-drawer-footer";

  const resetButton = document.createElement("button");
  resetButton.type = "button";
  resetButton.className = "side-drawer-reset-button";
  resetButton.dataset["testid"] = "pref-reset-button";
  resetButton.textContent = "Reset to defaults";

  const resetConfirmRow = document.createElement("div");
  resetConfirmRow.className = "side-drawer-reset-confirm-row";
  resetConfirmRow.dataset["testid"] = "pref-reset-confirm-row";
  resetConfirmRow.toggleAttribute("hidden", true);

  const resetPrompt = document.createElement("p");
  resetPrompt.className = "side-drawer-reset-prompt";
  resetPrompt.textContent = "Reset all preferences?";

  const resetActions = document.createElement("div");
  resetActions.className = "side-drawer-reset-actions";

  const resetConfirmButton = document.createElement("button");
  resetConfirmButton.type = "button";
  resetConfirmButton.className = "side-drawer-reset-confirm";
  resetConfirmButton.dataset["testid"] = "pref-reset-confirm";
  resetConfirmButton.textContent = "Reset";

  const resetCancelButton = document.createElement("button");
  resetCancelButton.type = "button";
  resetCancelButton.className = "side-drawer-reset-cancel";
  resetCancelButton.dataset["testid"] = "pref-reset-cancel";
  resetCancelButton.textContent = "Cancel";

  resetActions.append(resetConfirmButton, resetCancelButton);
  resetConfirmRow.append(resetPrompt, resetActions);
  footer.append(resetButton, resetConfirmRow);

  drawer.append(header, body, footer);
  backdrop.append(drawer);

  function setValues(values: SideDrawerPreferences): void {
    currentValues = { ...values };
    secondsControl.setChecked(values.showSeconds);
    durationsControl.setChecked(values.showEventDurations);
    timeFormatControl.setValue(values.timeFormat);
    localeControl.setValue(values.locale);
    showDateControl.setChecked(values.showDate);
    agendaPanelControl.setChecked(values.showAgendaPanel);
    digitalTimesControl.setChecked(values.showDigitalTimes);
    agendaSideControl.setValue(values.agendaSide);
    syncAgendaDependentState();
  }

  function close(options: { restoreFocus?: boolean } = {}): void {
    if (!opened) return;
    opened = false;
    cancelResetConfirmation();
    backdrop.removeAttribute("data-open");
    backdrop.toggleAttribute("hidden", true);

    const restoreFocus = options.restoreFocus ?? true;
    const focusTarget = returnFocusTo?.() ?? previousFocus;
    previousFocus = null;
    onClose?.();

    if (restoreFocus && focusTarget && focusTarget.isConnected) {
      focusTarget.focus();
    }
  }

  function open(): void {
    if (destroyed || opened) return;
    opened = true;
    syncLiveVisibility();
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backdrop.toggleAttribute("hidden", false);
    backdrop.setAttribute("data-open", "true");
    closeButton.focus();
  }

  function focusableElements(): HTMLElement[] {
    const candidates = drawer.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    const visible: HTMLElement[] = [];
    for (const el of candidates) {
      if (el.closest("[hidden]")) continue;
      if (el.tabIndex < 0) continue;
      visible.push(el);
    }
    return visible;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (destroyed || !opened) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close({ restoreFocus: true });
      return;
    }
    if (event.key === "Tab") {
      const items = focusableElements();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !(active instanceof Node) || !drawer.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !(active instanceof Node) || !drawer.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) {
      close({ restoreFocus: true });
    }
  });

  closeButton.addEventListener("click", () => {
    close({ restoreFocus: true });
  });

  resetButton.addEventListener("click", () => {
    resetConfirming = true;
    resetButton.toggleAttribute("hidden", true);
    resetConfirmRow.toggleAttribute("hidden", false);
    resetCancelButton.focus();
  });

  resetCancelButton.addEventListener("click", () => {
    cancelResetConfirmation();
    resetButton.focus();
  });

  resetConfirmButton.addEventListener("click", () => {
    cancelResetConfirmation();
    onReset();
  });

  document.addEventListener("keydown", onKeyDown);

  return {
    element: backdrop,
    liveSlot,
    setHasLiveContent(hasContent?: boolean): void {
      liveVisibilityOverride = hasContent === undefined ? null : hasContent;
      syncLiveVisibility();
    },
    isOpen: () => opened,
    open,
    close,
    setValues,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      liveObserver?.disconnect();
      liveObserver = null;
      document.removeEventListener("keydown", onKeyDown);
      if (opened) {
        opened = false;
        cancelResetConfirmation();
        backdrop.removeAttribute("data-open");
        backdrop.toggleAttribute("hidden", true);
        previousFocus = null;
      }
      backdrop.remove();
    },
  };
}
