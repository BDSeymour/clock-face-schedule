/**
 * Shared centered above-dial header slot (#283, #298 DT1-A).
 *
 * Mounted inside `#dial`'s upper vertical `--label-frame` margin (`position: absolute` — **0.0 px**
 * dial height loss) so `#bar` stays clear for `☰` + `🔒` (#293).
 *
 * States:
 * - Preview mode active: Bright Fuchsia F4 Preview pill (compact localized date + time +
 *   `Return to live` action).
 * - Live mode + `showDate: true`: today's localized full classroom date (`#f2f4f8` on `#0c0e12`,
 *   17.54:1 AAA).
 * - Live mode + `showDate: false`: slot is hidden (`[hidden] { display: none; }`).
 *
 * Pure HTML / SVG DOM builder (strictly `document.createElement`, `textContent`, `svg()` — zero
 * `innerHTML`).
 */
import { type DisplayLocale, type TimeFormat, formatHeaderDate } from "../shared/clock";
import { formatPreviewPillLabel } from "./preview-controls";
import { svg } from "./svg";

export interface DialHeaderState {
  date: Date;
  showDate: boolean;
  previewActive: boolean;
  locale: DisplayLocale;
  timeFormat: TimeFormat;
}

export interface DialHeaderParams {
  initial: DialHeaderState;
  onExitPreview(): void;
}

export interface DialHeaderHandle {
  element: HTMLElement;
  update(state: DialHeaderState): void;
  destroy(): void;
}

export function dialHeader({ initial, onExitPreview }: DialHeaderParams): DialHeaderHandle {
  const element = document.createElement("div");
  element.id = "dial-header";
  element.className = "dial-header";
  element.dataset["testid"] = "dial-header";

  const liveDateEl = document.createElement("div");
  liveDateEl.className = "live-date-readout";
  liveDateEl.dataset["testid"] = "live-date-readout";

  const previewPill = document.createElement("button");
  previewPill.type = "button";
  previewPill.className = "preview-bar-pill";
  previewPill.dataset["testid"] = "preview-bar-pill";

  const icon = svg(
    "svg",
    {
      width: 18,
      height: 14,
      viewBox: "0 0 18 14",
      fill: "currentColor",
      "aria-hidden": "true",
      class: "preview-bar-pill-icon",
    },
    [svg("path", { d: "M1 1 L9 7 L1 13 Z M9 1 L17 7 L9 13 Z" })]
  );

  const labelSpan = document.createElement("span");
  labelSpan.className = "preview-bar-pill-label";

  const chip = document.createElement("span");
  chip.className = "preview-bar-pill-chip";
  chip.textContent = "Return to live";

  previewPill.append(icon, labelSpan, chip);
  previewPill.addEventListener("click", () => {
    onExitPreview();
  });

  element.append(liveDateEl, previewPill);

  function update(state: DialHeaderState): void {
    if (state.previewActive) {
      const label = formatPreviewPillLabel(state.date, state.timeFormat, state.locale);
      if (labelSpan.textContent !== label) {
        labelSpan.textContent = label;
      }
      previewPill.setAttribute("aria-label", `${label} — return to live time`);
      previewPill.toggleAttribute("hidden", false);
      liveDateEl.toggleAttribute("hidden", true);
      element.dataset["mode"] = "preview";
      element.toggleAttribute("hidden", false);
      return;
    }

    if (state.showDate) {
      const dateText = formatHeaderDate(state.date, state.locale);
      if (liveDateEl.textContent !== dateText) {
        liveDateEl.textContent = dateText;
      }
      liveDateEl.toggleAttribute("hidden", false);
      previewPill.toggleAttribute("hidden", true);
      element.dataset["mode"] = "live";
      element.toggleAttribute("hidden", false);
      return;
    }

    liveDateEl.toggleAttribute("hidden", true);
    previewPill.toggleAttribute("hidden", true);
    element.removeAttribute("data-mode");
    element.toggleAttribute("hidden", true);
  }

  update(initial);

  return {
    element,
    update,
    destroy(): void {
      element.remove();
    },
  };
}
