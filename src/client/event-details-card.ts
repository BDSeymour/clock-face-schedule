/**
 * Classroom Event Details Card modal (#231).
 *
 * Opened by tapping or clicking any event arc, floating label card, or agenda card. Shows the
 * full untruncated title, colour accent, emoji, formatted start–end time range (respecting global
 * 12h/24h preference), total/remaining duration, and — when `now` falls inside the event's active
 * window — a one-tap `"Start Timer Until Event Ends"` shortcut.
 *
 * Pure HTML DOM builder (strictly `document.createElement` and `textContent`, zero `innerHTML`).
 */
import {
  type ClockEventInput,
  type DisplayLocale,
  type TimeFormat,
  formatClockTimeRangeSegments,
  formatEventDuration,
  formatFullDate,
  formatHeaderDate,
  formatRemainingDuration,
  formatTimerReadout,
  isSameCalendarDay,
  parseEventTitle,
} from "../shared/clock";
import { arcOutlineColor } from "./render/event-arc";
import { TIMER_MAX_DURATION_SECONDS } from "./timer-popover";

export interface EventDetailsCardParams {
  event: ClockEventInput;
  now: Date;
  /**
   * Real-world calendar day used to decide when to show a localized date line (#283). When viewing
   * a non-today event or any Preview date whose calendar day differs from `today`, the localized
   * date appears above the time range. Defaults to `now` when omitted.
   */
  today?: Date;
  timeFormat: TimeFormat;
  /** Display locale for digital time range and durations (#282). Defaults to `"en"`. */
  locale?: DisplayLocale;
  /** Invoked synchronously inside the shortcut button's click handler (preserving Web Audio unlock). */
  onStartTimerUntilEnd(remainingSeconds: number): void;
  /** Invoked when the split dropdown toggle is pressed to configure timer options for this event. */
  onOpenTimerOptions?(remainingSeconds: number): void;
  onClose(): void;
  /** Optional check preventing `Escape` from closing this card while a nested confirm dialog is open. */
  isTopmost?: () => boolean;
}

export interface EventDetailsCardHandle {
  element: HTMLElement;
  /** Refresh live active/ended status, remaining duration, and timer shortcut countdown on each tick. */
  update(at: Date): void;
  /** Update time range and duration locale formatting live in place (#282). */
  setFormat(timeFormat: TimeFormat, locale: DisplayLocale, at: Date): void;
  /** Sync `aria-expanded` on the split dropdown toggle when the options popover opens or closes. */
  setTimerOptionsExpanded(open: boolean): void;
  destroy(): void;
}

let detailsDialogCounter = 0;

export function computeEventRemainingSeconds(event: ClockEventInput, at: Date): number {
  if (event.isAllDay) return 0;
  const startMs = new Date(event.startDate).getTime();
  const endMs = new Date(event.endDate).getTime();
  const atMs = at.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(atMs)) return 0;
  if (!(startMs <= atMs && atMs < endMs)) return 0;
  return Math.min(TIMER_MAX_DURATION_SECONDS, Math.max(1, Math.ceil((endMs - atMs) / 1000)));
}

function appendTimeRange(
  container: HTMLElement,
  start: Date,
  end: Date,
  timeFormat: TimeFormat,
  locale: DisplayLocale
): void {
  container.textContent = "";
  const segments = formatClockTimeRangeSegments(start, end, timeFormat, locale);
  for (const segment of segments) {
    if (segment.superscript) {
      const sup = document.createElement("sup");
      sup.className = "event-details-sup";
      sup.textContent = segment.text;
      container.append(sup);
    } else if (segment.scale !== undefined) {
      const prefix = document.createElement("span");
      prefix.className = "event-details-period-prefix";
      prefix.style.fontSize = `${segment.scale}em`;
      if (segment.fontWeight !== undefined) {
        prefix.style.fontWeight = String(segment.fontWeight);
      }
      prefix.textContent = segment.text;
      container.append(prefix);
    } else {
      container.append(document.createTextNode(segment.text));
    }
  }
}

/**
 * Builds the Event Details modal backdrop + `role="dialog"` card.
 */
export function eventDetailsCard({
  event,
  now,
  today = now,
  timeFormat,
  locale = "en",
  onStartTimerUntilEnd,
  onOpenTimerOptions,
  onClose,
  isTopmost = () => true,
}: EventDetailsCardParams): EventDetailsCardHandle {
  detailsDialogCounter += 1;
  const titleId = `event-details-title-${detailsDialogCounter}`;
  const parsed = parseEventTitle(event.title, event.fallbackColor);
  const accentColor = arcOutlineColor(parsed.color);

  let currentTimeFormat: TimeFormat = timeFormat;
  let currentLocale: DisplayLocale = locale;

  const start = new Date(event.startDate);
  const end = new Date(event.endDate);
  const startMs = start.getTime();
  const endMs = end.getTime();
  const validRange = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;
  const totalMinutes = validRange ? Math.round((endMs - startMs) / 60_000) : 0;
  let totalDurationText = !event.isAllDay ? formatEventDuration(totalMinutes, currentLocale) : "";

  const backdrop = document.createElement("div");
  backdrop.className = "event-details-backdrop";
  backdrop.dataset["testid"] = "event-details-backdrop";
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) onClose();
  });

  const dialog = document.createElement("div");
  dialog.className = "event-details-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.dataset["testid"] = "event-details-dialog";
  dialog.dataset["eventId"] = event.id;

  const accent = document.createElement("div");
  accent.className = "event-details-accent";
  accent.dataset["testid"] = "event-details-accent";
  accent.style.backgroundColor = accentColor;

  const body = document.createElement("div");
  body.className = "event-details-body";

  const header = document.createElement("div");
  header.className = "event-details-header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "event-details-title-wrap";

  if (parsed.eventEmoji && parsed.cleanTitle.length > 0) {
    const emojiEl = document.createElement("span");
    emojiEl.className = "event-details-emoji";
    emojiEl.dataset["testid"] = "event-details-emoji";
    emojiEl.setAttribute("aria-hidden", "true");
    emojiEl.textContent = parsed.eventEmoji;
    titleWrap.append(emojiEl);
  }

  const heading = document.createElement("h2");
  heading.id = titleId;
  heading.className = "event-details-title";
  heading.dataset["testid"] = "event-details-title";
  heading.textContent = parsed.cleanTitle || parsed.eventEmoji || event.title;
  titleWrap.append(heading);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "event-details-close";
  closeButton.dataset["testid"] = "event-details-close";
  closeButton.setAttribute("aria-label", "Close event details");
  closeButton.textContent = "×";
  closeButton.addEventListener("click", () => {
    onClose();
  });

  header.append(titleWrap, closeButton);

  const meta = document.createElement("div");
  meta.className = "event-details-meta";

  const dateEl = document.createElement("p");
  dateEl.className = "event-details-date";
  dateEl.dataset["testid"] = "event-details-date";
  const showEventDate =
    Number.isFinite(startMs) && !isSameCalendarDay(start, today);
  function renderEventDate(): void {
    if (!showEventDate) {
      dateEl.textContent = "";
      dateEl.toggleAttribute("hidden", true);
      return;
    }
    dateEl.textContent =
      start.getFullYear() !== today.getFullYear()
        ? formatFullDate(start, currentLocale)
        : formatHeaderDate(start, currentLocale);
    dateEl.toggleAttribute("hidden", false);
  }
  renderEventDate();
  meta.append(dateEl);

  const timeEl = document.createElement("p");
  timeEl.className = "event-details-time";
  timeEl.dataset["testid"] = "event-details-time";
  if (event.isAllDay) {
    timeEl.textContent = "All day";
  } else if (validRange) {
    appendTimeRange(timeEl, start, end, currentTimeFormat, currentLocale);
  }
  meta.append(timeEl);

  const statusRow = document.createElement("div");
  statusRow.className = "event-details-status-row";

  const statusBadge = document.createElement("span");
  statusBadge.className = "event-details-status";
  statusBadge.dataset["testid"] = "event-details-status";

  const durationEl = document.createElement("span");
  durationEl.className = "event-details-duration";
  durationEl.dataset["testid"] = "event-details-duration";

  statusRow.append(statusBadge, durationEl);
  meta.append(statusRow);

  const actions = document.createElement("div");
  actions.className = "event-details-actions";

  let latestRemainingSeconds = 0;

  const splitGroup = document.createElement("div");
  splitGroup.className = "event-details-timer-split";
  splitGroup.setAttribute("role", "group");
  splitGroup.setAttribute("aria-label", "Start timer until event ends");

  const startTimerButton = document.createElement("button");
  startTimerButton.type = "button";
  startTimerButton.className = "event-details-start-timer";
  startTimerButton.dataset["testid"] = "event-details-start-timer";

  const buttonLabel = document.createElement("span");
  buttonLabel.textContent = "Start Timer Until Event Ends";

  const buttonCountdown = document.createElement("span");
  buttonCountdown.className = "event-details-timer-countdown";
  buttonCountdown.dataset["testid"] = "event-details-timer-countdown";

  startTimerButton.append(buttonLabel, buttonCountdown);
  startTimerButton.addEventListener("click", () => {
    if (latestRemainingSeconds > 0) {
      onStartTimerUntilEnd(latestRemainingSeconds);
    }
  });

  const optionsButton = document.createElement("button");
  optionsButton.type = "button";
  optionsButton.className = "event-details-timer-options";
  optionsButton.dataset["testid"] = "event-details-timer-options";
  optionsButton.setAttribute("aria-label", "Timer options for this event");
  optionsButton.setAttribute("aria-haspopup", "dialog");
  optionsButton.setAttribute("aria-expanded", "false");

  const chevron = document.createElement("span");
  chevron.setAttribute("aria-hidden", "true");
  chevron.textContent = "▾";
  optionsButton.append(chevron);
  optionsButton.addEventListener("click", () => {
    if (latestRemainingSeconds > 0) {
      onOpenTimerOptions?.(latestRemainingSeconds);
    }
  });

  splitGroup.append(startTimerButton, optionsButton);
  actions.append(splitGroup);

  body.append(header, meta, actions);
  dialog.append(accent, body);
  backdrop.append(dialog);

  function update(at: Date): void {
    const atMs = at.getTime();
    if (event.isAllDay || !validRange) {
      latestRemainingSeconds = 0;
      statusBadge.textContent = event.isAllDay ? "All day" : "";
      statusBadge.dataset["state"] = "all-day";
      statusBadge.toggleAttribute("hidden", !event.isAllDay);
      durationEl.textContent = "";
      actions.toggleAttribute("hidden", true);
      return;
    }

    const active = startMs <= atMs && atMs < endMs;
    const elapsed = endMs <= atMs;
    latestRemainingSeconds = active ? computeEventRemainingSeconds(event, at) : 0;

    statusBadge.toggleAttribute("hidden", false);
    if (active) {
      statusBadge.textContent = "In progress";
      statusBadge.dataset["state"] = "active";
      const remainingText = formatRemainingDuration(endMs - atMs, currentLocale);
      durationEl.textContent = totalDurationText
        ? `${remainingText} (${totalDurationText} total)`
        : remainingText;
      buttonCountdown.textContent = formatTimerReadout(latestRemainingSeconds);
      actions.toggleAttribute("hidden", false);
    } else if (elapsed) {
      statusBadge.textContent = "Ended";
      statusBadge.dataset["state"] = "elapsed";
      durationEl.textContent = totalDurationText;
      actions.toggleAttribute("hidden", true);
    } else {
      statusBadge.textContent = "Upcoming";
      statusBadge.dataset["state"] = "upcoming";
      durationEl.textContent = totalDurationText;
      actions.toggleAttribute("hidden", true);
    }
  }

  update(now);

  let destroyed = false;
  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || e.key !== "Escape" || !isTopmost()) return;
    e.preventDefault();
    onClose();
  }
  document.addEventListener("keydown", onKeyDown);

  return {
    element: backdrop,
    update,
    setFormat(nextFormat: TimeFormat, nextLocale: DisplayLocale, at: Date): void {
      currentTimeFormat = nextFormat;
      currentLocale = nextLocale;
      totalDurationText = !event.isAllDay ? formatEventDuration(totalMinutes, currentLocale) : "";
      renderEventDate();
      if (!event.isAllDay && validRange) {
        appendTimeRange(timeEl, start, end, currentTimeFormat, currentLocale);
      }
      update(at);
    },
    setTimerOptionsExpanded(open: boolean): void {
      optionsButton.setAttribute("aria-expanded", String(open));
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener("keydown", onKeyDown);
    },
  };
}
