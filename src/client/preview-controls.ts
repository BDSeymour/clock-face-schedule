/**
 * Frozen date-time schedule preview controls (#277).
 *
 * Mounted inside `sideDrawer`'s `liveSlot` (above "Display preferences") so teachers can jump the
 * dial and agenda to any past or future date/time without persisting anything to
 * `PropertiesService`. Pure HTML DOM builder (zero `innerHTML`, ES2019).
 */
import {
  type DisplayLocale,
  type TimeFormat,
  formatCompactDate,
  formatLocaleDateTime,
  formatLocaleTime,
} from "../shared/clock";

export interface PreviewControlsParams {
  initialDate?: Date | null;
  timeFormat?: TimeFormat;
  locale?: DisplayLocale;
  onApply(date: Date): void;
  onExit(): void;
  onInteract?(): void;
}

export interface PreviewControlsHandle {
  element: HTMLElement;
  setPreviewDate(date: Date | null): void;
  prefill(date: Date): void;
  setTimeFormat(timeFormat: TimeFormat): void;
  setLocale(locale: DisplayLocale): void;
  isActive(): boolean;
  destroy(): void;
}

let previewInstanceCounter = 0;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Formats a local `Date` for `<input type="datetime-local">` (`YYYY-MM-DDTHH:MM`). */
export function formatDatetimeLocalValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Parses a `<input type="datetime-local">` value (`YYYY-MM-DDTHH:MM[:SS]`) into a local `Date`. */
export function parseDatetimeLocalValue(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] === undefined ? 0 : Number(match[6]);

  const parsed = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hours ||
    parsed.getMinutes() !== minutes ||
    parsed.getSeconds() !== seconds
  ) {
    return null;
  }
  return parsed;
}

/** Formats the above-dial preview pill label (e.g. `Preview: Tue, Sep 15 · 9:15 AM`). */
export function formatPreviewPillLabel(
  date: Date,
  timeFormat: TimeFormat,
  locale: DisplayLocale = "en"
): string {
  const datePart = formatCompactDate(date, locale);
  const timePart = formatLocaleTime(date, timeFormat, locale);
  return `Preview: ${datePart} · ${timePart}`;
}

export function previewControls({
  initialDate = null,
  timeFormat: initialTimeFormat = "12h",
  locale: initialLocale = "en",
  onApply,
  onExit,
  onInteract,
}: PreviewControlsParams): PreviewControlsHandle {
  previewInstanceCounter += 1;
  const inputId = `preview-datetime-input-${previewInstanceCounter}`;

  let active = initialDate !== null;
  let currentTimeFormat: TimeFormat = initialTimeFormat;
  let currentLocale: DisplayLocale = initialLocale;

  const element = document.createElement("div");
  element.className = "preview-controls";
  element.dataset["testid"] = "preview-controls";
  element.dataset["previewActive"] = String(active);

  const label = document.createElement("label");
  label.className = "preview-controls-label";
  label.htmlFor = inputId;
  label.textContent = "Preview schedule at";

  const input = document.createElement("input");
  input.type = "datetime-local";
  input.id = inputId;
  input.className = "preview-datetime-input";
  input.dataset["testid"] = "preview-datetime-input";
  if (initialDate !== null) {
    input.value = formatDatetimeLocalValue(initialDate);
  }

  // DT3-A: live target-locale echo beneath the native datetime-local input.
  const localeEcho = document.createElement("p");
  localeEcho.className = "preview-locale-echo";
  localeEcho.dataset["testid"] = "preview-locale-echo";
  localeEcho.setAttribute("aria-live", "polite");

  function updateLocaleEcho(): void {
    const parsed = parseDatetimeLocalValue(input.value);
    if (!parsed) {
      localeEcho.textContent = "";
      localeEcho.toggleAttribute("hidden", true);
      return;
    }
    localeEcho.textContent = formatLocaleDateTime(parsed, currentTimeFormat, currentLocale, {
      dateStyle: "full",
    });
    localeEcho.toggleAttribute("hidden", false);
  }

  const actions = document.createElement("div");
  actions.className = "preview-controls-actions";

  const applyButton = document.createElement("button");
  applyButton.type = "button";
  applyButton.className = "preview-apply-button";
  applyButton.dataset["testid"] = "preview-apply-button";
  applyButton.textContent = "Preview time";

  const exitButton = document.createElement("button");
  exitButton.type = "button";
  exitButton.className = "preview-exit-button";
  exitButton.dataset["testid"] = "preview-exit-button";
  exitButton.textContent = "Return to live";
  exitButton.disabled = !active;

  actions.append(applyButton, exitButton);
  element.append(label, input, localeEcho, actions);
  updateLocaleEcho();

  const notifyInteract = (): void => {
    onInteract?.();
  };

  input.addEventListener("input", () => {
    updateLocaleEcho();
    notifyInteract();
  });
  input.addEventListener("change", () => {
    updateLocaleEcho();
    notifyInteract();
  });
  input.addEventListener("pointerdown", notifyInteract);
  input.addEventListener("keydown", (event) => {
    notifyInteract();
    if (event.key === "Enter") {
      event.preventDefault();
      const parsed = parseDatetimeLocalValue(input.value);
      if (parsed) onApply(parsed);
    }
  });

  applyButton.addEventListener("click", () => {
    notifyInteract();
    const parsed = parseDatetimeLocalValue(input.value);
    if (!parsed) {
      input.focus();
      return;
    }
    onApply(parsed);
  });

  exitButton.addEventListener("click", () => {
    if (exitButton.disabled) return;
    onExit();
  });

  function setPreviewDate(date: Date | null): void {
    active = date !== null;
    element.dataset["previewActive"] = String(active);
    exitButton.disabled = !active;
    if (date !== null) {
      input.value = formatDatetimeLocalValue(date);
    }
    updateLocaleEcho();
  }

  function prefill(date: Date): void {
    input.value = formatDatetimeLocalValue(date);
    updateLocaleEcho();
  }

  function setTimeFormat(timeFormat: TimeFormat): void {
    currentTimeFormat = timeFormat;
    updateLocaleEcho();
  }

  function setLocale(locale: DisplayLocale): void {
    currentLocale = locale;
    updateLocaleEcho();
  }

  return {
    element,
    setPreviewDate,
    prefill,
    setTimeFormat,
    setLocale,
    isActive: () => active,
    destroy(): void {
      element.remove();
    },
  };
}
