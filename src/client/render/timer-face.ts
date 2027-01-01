/**
 * Full 600×600 SVG timer face + under-timer touch controls (#42, #46, #48).
 *
 * Uses pure `shared/clock` timer planners (`planTimerBands`, `planTimerPie`,
 * `effectiveTimerShowDigital`, `formatTimerReadout`, `timerBandStepSeconds`) and renders
 * strictly via `svg()` / `document.createElement` + `textContent` with kebab-case SVG attributes.
 */
import {
  type DisplayLocale,
  type TimerDirection,
  type TimerState,
  type TimerStyle,
  TIMER_INNER_RADIUS,
  TIMER_OUTER_RADIUS,
  adjustForContrast,
  describeArc,
  effectiveTimerShowDigital,
  formatTimerBandScaleCaption,
  formatTimerReadout,
  planTimerBands,
  planTimerPie,
  polarToCartesian,
  readableTextColor,
  remainingSeconds,
  roundCoord,
} from "../../shared/clock";
import { svg } from "../svg";
import { DIAL_VIEWBOX_SIZE } from "./analog-clock";

const FONT_STACK = "system-ui, -apple-system, sans-serif";
const CENTER = DIAL_VIEWBOX_SIZE / 2;

const BAND_GAP_UNITS = 3;
const OUTER_TICK_INNER = 252;
const OUTER_TICK_OUTER = 262;
const PIE_FIVE_MIN_TICK_OUTER = 259;
const PIE_MINUTE_TICK_OUTER = 256;
const EXPIRED_RING_RADIUS = 246;

const CENTER_BADGE_RADIUS = 48;
const WIDE_BADGE_WIDTH = 140;
const WIDE_BADGE_HEIGHT = 86;
const WIDE_BADGE_RX = 43;

/** Calm sky accent: 9.02:1 on --page (#0c0e12) and 8.29:1 on --card (#16181d). */
const TIMER_BLUE = "#38bdf8";
/** Lighter calm sky accent for expired subtitle / secondary highlights: 10.65:1 on --card. */
const TIMER_BLUE_LIGHT = "#7dd3fc";
/** `--card` ground (`static/Styles.html`) that timer accents must clear >= 4.5:1 against (#274). */
const TIMER_CARD_GROUND = "#16181d";
const TIMER_ACCENT_MIN_CONTRAST = 4.5;
const TIMER_ACCENT_LIGHT_MIN_CONTRAST = 7.0;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export interface ResolvedTimerAccent {
  readonly accent: string;
  readonly light: string;
  readonly foreground: string;
}

/**
 * Derive contrast-safe timer colors from an optional event hex color (#274, ADR 0014).
 *
 * Flooring against `--card` (`#16181d`) at `4.5:1` simultaneously guarantees `>= 4.5:1` against
 * `--page` (`#0c0e12`, darker) for bands, pie fills, expired ring, and outlined toolbar pills,
 * while `readableTextColor` guarantees `>= 4.5:1` for text painted on filled buttons.
 */
export function resolveTimerAccent(accentColor?: string): ResolvedTimerAccent {
  if (!accentColor || !HEX_COLOR_PATTERN.test(accentColor)) {
    return {
      accent: TIMER_BLUE,
      light: TIMER_BLUE_LIGHT,
      foreground: "#0c0e12",
    };
  }
  const accent = adjustForContrast(accentColor, TIMER_CARD_GROUND, TIMER_ACCENT_MIN_CONTRAST);
  const light = adjustForContrast(accent, TIMER_CARD_GROUND, TIMER_ACCENT_LIGHT_MIN_CONTRAST);
  const foreground = readableTextColor(accent);
  return { accent, light, foreground };
}

const FULL_FRACTION_THRESHOLD = 1 - 1e-4;
const EMPTY_FRACTION_THRESHOLD = 1e-4;
const FULL_PIE_DEGREES = 359.99;
const EMPTY_PIE_DEGREES = 0.01;

type ControlsMode = "running" | "paused" | "expired";

export interface TimerFaceSnapshot {
  state: TimerState;
  now: Date;
  style: TimerStyle;
  direction: TimerDirection;
  showDigital: boolean;
  /** Optional raw event color hex (#274); omitted for standalone timers (uses default sky blue). */
  accentColor?: string;
  /** Display locale for the band-scale caption (#282). Defaults to `"en"`. */
  locale?: DisplayLocale;
}

export interface TimerFaceParams extends TimerFaceSnapshot {
  onPause(): void;
  onResume(): void;
  onRestart(): void;
  onClear(): void;
  onDismiss(): void;
}

export interface TimerFaceHandle {
  element: HTMLElement;
  update(snapshot: TimerFaceSnapshot): void;
}

/**
 * Full 360° annulus ring using opposite-winding subpaths + `evenodd` fill-rule so SVG strokes
 * both inner and outer rims cleanly and never collapses like a 0..360° `describeArc`.
 */
function describeAnnulusRing(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number
): string {
  const rOut = roundCoord(outerRadius);
  const rIn = roundCoord(innerRadius);
  const topOutY = roundCoord(cy - rOut);
  const botOutY = roundCoord(cy + rOut);
  const topInY = roundCoord(cy - rIn);
  const botInY = roundCoord(cy + rIn);

  return [
    `M ${cx} ${topOutY}`,
    `A ${rOut} ${rOut} 0 1 1 ${cx} ${botOutY}`,
    `A ${rOut} ${rOut} 0 1 1 ${cx} ${topOutY}`,
    "Z",
    `M ${cx} ${topInY}`,
    `A ${rIn} ${rIn} 0 1 0 ${cx} ${botInY}`,
    `A ${rIn} ${rIn} 0 1 0 ${cx} ${topInY}`,
    "Z",
  ].join(" ");
}

function describePieSector(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  const r = roundCoord(radius);
  const start = polarToCartesian(cx, cy, radius, startAngle);
  const end = polarToCartesian(cx, cy, radius, endAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

/**
 * Span `[startAngle, endAngle]` for a filled slice of `sweepDegrees`.
 *
 * - `'fills'`: grows clockwise from 12 o'clock (`[0, sweepDegrees]`).
 * - `'empties'`: drains clockwise from 12 o'clock (`[360 - sweepDegrees, 360]`, #270).
 */
function directionalSpan(
  sweepDegrees: number,
  direction: TimerDirection
): [number, number] {
  return direction === "empties" ? [360 - sweepDegrees, 360] : [0, sweepDegrees];
}

function renderBandsFace(
  layer: SVGGElement,
  durationSeconds: number,
  remainingSecs: number,
  direction: TimerDirection,
  accent: string
): void {
  const bands = planTimerBands(durationSeconds, remainingSecs, direction, {
    innerRadius: TIMER_INNER_RADIUS,
    outerRadius: TIMER_OUTER_RADIUS,
    gap: BAND_GAP_UNITS,
  });

  for (const band of bands) {
    layer.append(
      svg("path", {
        "data-testid": `timer-band-track-${band.index}`,
        d: describeAnnulusRing(CENTER, CENTER, band.outerRadius, band.innerRadius),
        fill: "var(--card)",
        "fill-rule": "evenodd",
        stroke: "var(--border)",
        "stroke-opacity": "0.45",
        "stroke-width": "1",
      })
    );

    if (band.fillFraction >= FULL_FRACTION_THRESHOLD) {
      layer.append(
        svg("path", {
          "data-testid": `timer-band-fill-${band.index}`,
          d: describeAnnulusRing(CENTER, CENTER, band.outerRadius, band.innerRadius),
          fill: accent,
          "fill-rule": "evenodd",
          stroke: "none",
        })
      );
    } else if (band.fillFraction > EMPTY_FRACTION_THRESHOLD) {
      const [startAngle, endAngle] = directionalSpan(band.fillFraction * 360, direction);
      layer.append(
        svg("path", {
          "data-testid": `timer-band-fill-${band.index}`,
          d: describeArc(
            CENTER,
            CENTER,
            band.outerRadius,
            band.innerRadius,
            startAngle,
            endAngle
          ),
          fill: accent,
          stroke: "none",
        })
      );
    }
  }

  for (const angle of [0, 90, 180, 270]) {
    const inner = polarToCartesian(CENTER, CENTER, OUTER_TICK_INNER, angle);
    const outer = polarToCartesian(CENTER, CENTER, OUTER_TICK_OUTER, angle);
    layer.append(
      svg("line", {
        "data-testid": `timer-outer-tick-${angle}`,
        x1: inner.x,
        y1: inner.y,
        x2: outer.x,
        y2: outer.y,
        stroke: "var(--muted-foreground)",
        "stroke-width": "2.5",
        "stroke-linecap": "round",
      })
    );
  }
}

function renderPieFace(
  layer: SVGGElement,
  durationSeconds: number,
  remainingSecs: number,
  direction: TimerDirection,
  accent: string
): void {
  layer.append(
    svg("circle", {
      "data-testid": "timer-pie-bg",
      cx: CENTER,
      cy: CENTER,
      r: TIMER_OUTER_RADIUS,
      fill: "var(--card)",
      stroke: "var(--border)",
      "stroke-width": "1.5",
    })
  );

  const pie = planTimerPie(durationSeconds, remainingSecs, direction);
  if (pie.sweepDegrees >= FULL_PIE_DEGREES) {
    layer.append(
      svg("circle", {
        "data-testid": "timer-pie-sector",
        cx: CENTER,
        cy: CENTER,
        r: TIMER_OUTER_RADIUS,
        fill: accent,
      })
    );
  } else if (pie.sweepDegrees > EMPTY_PIE_DEGREES) {
    const [startAngle, endAngle] = directionalSpan(pie.sweepDegrees, direction);
    layer.append(
      svg("path", {
        "data-testid": "timer-pie-sector",
        d: describePieSector(CENTER, CENTER, TIMER_OUTER_RADIUS, startAngle, endAngle),
        fill: accent,
      })
    );
  }

  // Option P2 (#272): 1-second ticks for sub-minute timers (<= 60s), 12 clean clock-face ticks
  // (quarters emphasized) for longer durations.
  const isSubMinute = Number.isFinite(durationSeconds) && durationSeconds > 0 && durationSeconds <= 60;
  const tickCount = isSubMinute ? Math.max(1, Math.round(durationSeconds)) : 12;

  for (let i = 0; i < tickCount; i += 1) {
    const angle = (i / tickCount) * 360;
    const isQuarter = isSubMinute
      ? i === 0 || (tickCount % 4 === 0 && i % (tickCount / 4) === 0)
      : i % 3 === 0;
    const isMajor = isSubMinute ? i % 5 === 0 : true;
    const outerRadius = isQuarter
      ? OUTER_TICK_OUTER
      : isMajor
        ? PIE_FIVE_MIN_TICK_OUTER
        : PIE_MINUTE_TICK_OUTER;

    const inner = polarToCartesian(CENTER, CENTER, OUTER_TICK_INNER, angle);
    const outer = polarToCartesian(CENTER, CENTER, outerRadius, angle);
    layer.append(
      svg("line", {
        "data-testid": isQuarter ? `timer-outer-tick-${angle}` : `timer-pie-tick-${i}`,
        x1: inner.x,
        y1: inner.y,
        x2: outer.x,
        y2: outer.y,
        stroke: isQuarter
          ? "var(--card-foreground)"
          : isMajor
            ? "var(--muted-foreground)"
            : "var(--border)",
        "stroke-width": isQuarter ? "2.5" : isMajor ? "1.75" : "1",
        "stroke-linecap": "round",
      })
    );
  }
}

function resolveControlsMode(state: TimerState): ControlsMode {
  if (state.status === "finished" && state.completionReason === "expired") {
    return "expired";
  }
  if (state.status === "paused") {
    return "paused";
  }
  return "running";
}

function timerSvgAriaLabel(
  mode: ControlsMode,
  readoutText: string
): string {
  if (mode === "expired") return "Timer finished: Time's up";
  if (mode === "paused") return `Timer: ${readoutText} remaining, paused`;
  return `Timer: ${readoutText} remaining`;
}

function createSubtitleText(testId: string, label: string, y: number, fill: string): SVGElement {
  return svg(
    "text",
    {
      "data-testid": testId,
      x: CENTER,
      y,
      "text-anchor": "middle",
      "dominant-baseline": "central",
      fill,
      "font-family": FONT_STACK,
      "font-size": "11",
      "font-weight": "700",
      "letter-spacing": "0.08em",
    },
    [label]
  );
}

function createControlButton(params: {
  label: string;
  testId: string;
  primary?: boolean;
  onClick(): void;
}): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = params.primary
    ? "timer-control-button timer-control-primary"
    : "timer-control-button";
  button.dataset["testid"] = params.testId;
  button.textContent = params.label;
  button.addEventListener("click", params.onClick);
  return button;
}

export function timerFace({
  state,
  now,
  style,
  direction,
  showDigital,
  accentColor,
  locale = "en",
  onPause,
  onResume,
  onRestart,
  onClear,
  onDismiss,
}: TimerFaceParams): TimerFaceHandle {
  const element = document.createElement("div");
  element.className = "timer-view-shell";
  element.dataset["testid"] = "timer-view-shell";

  const stage = document.createElement("div");
  stage.className = "timer-face-stage";

  const svgEl = svg("svg", {
    "data-testid": "timer-face-svg",
    viewBox: `0 0 ${DIAL_VIEWBOX_SIZE} ${DIAL_VIEWBOX_SIZE}`,
    width: DIAL_VIEWBOX_SIZE,
    height: DIAL_VIEWBOX_SIZE,
    role: "img",
    "aria-label": "Timer",
  });

  const faceLayer = svg("g", { "data-testid": "timer-face-layer" });
  const overlayLayer = svg("g", { "data-testid": "timer-overlay-layer" });
  svgEl.append(faceLayer, overlayLayer);
  stage.append(svgEl);

  const bandScaleCaption = document.createElement("p");
  bandScaleCaption.className = "timer-band-scale";
  bandScaleCaption.dataset["testid"] = "timer-band-scale";
  bandScaleCaption.toggleAttribute("hidden", true);

  const controlsRow = document.createElement("div");
  controlsRow.className = "timer-controls";
  controlsRow.dataset["testid"] = "timer-controls";

  element.append(stage, bandScaleCaption, controlsRow);

  let renderedMode: ControlsMode | null = null;

  function renderControls(mode: ControlsMode): void {
    if (renderedMode === mode) return;
    renderedMode = mode;
    controlsRow.textContent = "";

    if (mode === "expired") {
      controlsRow.append(
        createControlButton({
          label: "Dismiss",
          testId: "timer-btn-dismiss",
          primary: true,
          onClick: onDismiss,
        }),
        createControlButton({
          label: "Restart",
          testId: "timer-btn-restart",
          onClick: onRestart,
        })
      );
      return;
    }

    const primaryToggle =
      mode === "paused"
        ? createControlButton({
            label: "Resume",
            testId: "timer-btn-resume",
            primary: true,
            onClick: onResume,
          })
        : createControlButton({
            label: "Pause",
            testId: "timer-btn-pause",
            onClick: onPause,
          });

    controlsRow.append(
      primaryToggle,
      createControlButton({
        label: "Restart",
        testId: "timer-btn-restart",
        onClick: onRestart,
      }),
      createControlButton({
        label: "Clear",
        testId: "timer-btn-clear",
        onClick: onClear,
      })
    );
  }

  function update(snapshot: TimerFaceSnapshot): void {
    const mode = resolveControlsMode(snapshot.state);
    const isExpired = mode === "expired";
    const isPaused = mode === "paused";
    const remaining = isExpired ? 0 : remainingSeconds(snapshot.state, snapshot.now);
    const readoutText = formatTimerReadout(remaining);
    const resolvedAccent = resolveTimerAccent(snapshot.accentColor);

    element.style.setProperty("--timer-accent", resolvedAccent.accent);
    element.style.setProperty("--timer-accent-light", resolvedAccent.light);
    element.style.setProperty("--timer-accent-fg", resolvedAccent.foreground);

    svgEl.setAttribute("aria-label", timerSvgAriaLabel(mode, readoutText));
    element.dataset["timerStyle"] = snapshot.style;
    element.dataset["timerStatus"] = mode;

    faceLayer.textContent = "";
    overlayLayer.textContent = "";

    if (snapshot.style === "pie") {
      renderPieFace(
        faceLayer,
        snapshot.state.durationSeconds,
        remaining,
        snapshot.direction,
        resolvedAccent.accent
      );
    } else {
      renderBandsFace(
        faceLayer,
        snapshot.state.durationSeconds,
        remaining,
        snapshot.direction,
        resolvedAccent.accent
      );
    }

    if (isExpired) {
      overlayLayer.append(
        svg("circle", {
          class: "timer-expired-ring",
          "data-testid": "timer-expired-ring",
          cx: CENTER,
          cy: CENTER,
          r: EXPIRED_RING_RADIUS,
          fill: "none",
          stroke: resolvedAccent.accent,
          "stroke-width": "6",
        })
      );
    }

    const showReadout =
      isExpired ||
      effectiveTimerShowDigital(snapshot.showDigital, snapshot.state.durationSeconds, remaining);
    const showBadge = showReadout || isPaused;

    if (showBadge) {
      const isWide = showReadout && readoutText.length >= 7;
      const badgeStroke = isExpired ? resolvedAccent.accent : "var(--border)";
      const badgeStrokeWidth = isExpired ? "2" : "1.5";

      if (isWide) {
        overlayLayer.append(
          svg("rect", {
            "data-testid": "timer-center-badge",
            x: roundCoord(CENTER - WIDE_BADGE_WIDTH / 2),
            y: roundCoord(CENTER - WIDE_BADGE_HEIGHT / 2),
            width: WIDE_BADGE_WIDTH,
            height: WIDE_BADGE_HEIGHT,
            rx: WIDE_BADGE_RX,
            fill: "var(--card)",
            stroke: badgeStroke,
            "stroke-width": badgeStrokeWidth,
          })
        );
      } else {
        overlayLayer.append(
          svg("circle", {
            "data-testid": "timer-center-badge",
            cx: CENTER,
            cy: CENTER,
            r: CENTER_BADGE_RADIUS,
            fill: "var(--card)",
            stroke: badgeStroke,
            "stroke-width": badgeStrokeWidth,
          })
        );
      }

      if (showReadout) {
        overlayLayer.append(
          svg(
            "text",
            {
              "data-testid": "timer-face-readout",
              x: CENTER,
              y: isPaused || isExpired ? CENTER - 10 : CENTER,
              "text-anchor": "middle",
              "dominant-baseline": "central",
              fill: "var(--card-foreground)",
              "font-family": FONT_STACK,
              "font-size": isWide ? "22" : "26",
              "font-weight": "700",
              "font-variant-numeric": "tabular-nums",
            },
            [readoutText]
          )
        );
      }

      if (isPaused) {
        overlayLayer.append(
          createSubtitleText(
            "timer-face-status",
            "PAUSED",
            showReadout ? CENTER + 16 : CENTER,
            resolvedAccent.light
          )
        );
      } else if (isExpired) {
        overlayLayer.append(
          createSubtitleText("timer-face-expired", "TIME'S UP", CENTER + 16, resolvedAccent.light)
        );
      }
    }

    const caption =
      snapshot.style === "bands"
        ? formatTimerBandScaleCaption(snapshot.state.durationSeconds, snapshot.locale ?? "en")
        : "";
    bandScaleCaption.textContent = caption;
    bandScaleCaption.toggleAttribute("hidden", caption === "");

    renderControls(mode);
  }

  update({ state, now, style, direction, showDigital, accentColor, locale });

  return {
    element,
    update,
  };
}
