/**
 * The card appearance shared by floating labels and agenda-panel cards — factored out per #38 so
 * both surfaces stay on one geometry and colour model (#176, #161).
 *
 * Deliberately style only: geometry (position, wrapping, clamping) and layout-specific additions
 * (floating-label connectors, agenda ordering) stay with the caller.
 */
import {
  type CardLine,
  type Rect,
  SUPERSCRIPT_SCALE,
  cardSwatchLayout,
  compositeOver,
  labelLineOffsetsForSizes,
  readableTextColor,
  roundCoord,
} from "../../shared/clock";
import { svg } from "../svg";
import { ARC_FILL_OPACITY, BAND_BACKGROUND, arcFillColor, arcOutlineColor } from "./event-arc";

/** Font stack shared by every card — the dial has no per-event font, only per-event colour. */
export const CARD_FONT_STACK = "system-ui, -apple-system, sans-serif";

export const RECT_PADDING_X = 6;
export const RECT_PADDING_Y = 3;
export const RECT_CORNER_RADIUS = 3;
export const RECT_BORDER_OPACITY = 0.4;

/** Opacity of the event-colour wash on the light-mode `list` card variant (#29, #180). */
export const WASH_OPACITY = 0.2;

/** Subtle 1-sided inner seam between flush-left swatch and card field so light colours stay crisp. */
export const SWATCH_SEAM_OPACITY = 0.35;
export const SWATCH_SEAM_WIDTH = 1;

/** Height and fill of the right-anchored remaining-time bar on active/gap agenda cards (#40). */
export const PROGRESS_BAR_HEIGHT = 5;
export const PROGRESS_BAR_FILL = "#ffffff";
export const PROGRESS_BAR_TRACK_OPACITY = 0.55;

const GAP_NEUTRAL_COLOR = "#6b7280";
const GAP_WASH_OPACITY = 0.16;
const GAP_BORDER_OPACITY = 0.8;
const GAP_TEXT_COLOR = "#f2f4f8";

/**
 * Connector and border weight, as a fraction of the card's font size with an absolute floor. A
 * card scales with the band it belongs to, so its linework should too — a fixed 1-unit hairline
 * disappeared as the dial grew.
 */
const STROKE_RATIO = 0.08;
const STROKE_MIN = 1;

/** Border/connector stroke width for a card set in `fontSize`. */
export function cardStrokeWidth(fontSize: number): number {
  return roundCoord(Math.max(STROKE_MIN, fontSize * STROKE_RATIO));
}

/**
 * Upward baseline shift for 12-hour superscript `A`/`P` runs as a fraction of the line's font
 * size. Counter-shifted on the next non-superscript `<tspan>` so cross-half ranges like
 * `11:30ᴬ–12:15ᴾ` keep `–12:15` (and any inline duration after `ᴾ`) on the exact main baseline.
 */
export const SUPERSCRIPT_DY_RATIO = 0.26;

export type EventCardVariant = "single" | "list" | "gap";

export type EventCardLine = string | CardLine;

export interface EventCardGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EventCardParams extends EventCardGeometry {
  /** Distinguishes callers in rendered test ids, e.g. `"floating-label"`. */
  idPrefix: string;
  /** Stable id, normally the event id. */
  id: string;
  /** Event colour, mapped through `arcFillColor` / `arcOutlineColor` on the dark single surface. */
  color: string;
  /** Wrapped text or styled lines with per-line font size and superscript/duration runs. */
  lines: EventCardLine[];
  fontSize: number;
  /**
   * Card surface mode: `"single"` (default) paints the dark-mode arc-matched card (#176, #161);
   * `"list"` keeps the light chip surface for combined-list cards (#180); `"gap"` paints a calm
   * neutral dark surface for free-time event-gap cards (#40).
   */
  variant?: EventCardVariant;
  /**
   * Optional remaining-time fraction in `[0, 1]` (#40). When finite, draws a `5u` recessed dark
   * track and a right-anchored white fill along the card's bottom edge, clipped to the card's
   * rounded corners, and shifts text upward by `PROGRESS_BAR_HEIGHT / 2`.
   */
  progressRemaining?: number;
}

/** Attributes shared by the card's three stacked rects — same rounded rectangle, different paint. */
function cardRect({ x, y, width, height }: EventCardGeometry) {
  return {
    x: roundCoord(x),
    y: roundCoord(y),
    width: roundCoord(width),
    height: roundCoord(height),
    rx: RECT_CORNER_RADIUS,
    ry: RECT_CORNER_RADIUS,
  };
}

/**
 * SVG path for the flush-left swatch: rounded on top-left and bottom-left matching the card's
 * corner radius, square on the right edge.
 */
function flushLeftSwatchPath({ x, y, width, height }: Rect, radius: number): string {
  const x0 = roundCoord(x);
  const y0 = roundCoord(y);
  const x1 = roundCoord(x + width);
  const y1 = roundCoord(y + height);
  const r = roundCoord(Math.max(0, Math.min(radius, width, height / 2)));

  if (r <= 0) {
    return `M ${x0} ${y0} L ${x1} ${y0} L ${x1} ${y1} L ${x0} ${y1} Z`;
  }

  const xr = roundCoord(x + r);
  const yt = roundCoord(y + r);
  const yb = roundCoord(y + height - r);

  return [
    `M ${xr} ${y0}`,
    `L ${x1} ${y0}`,
    `L ${x1} ${y1}`,
    `L ${xr} ${y1}`,
    `A ${r} ${r} 0 0 1 ${x0} ${yb}`,
    `L ${x0} ${yt}`,
    `A ${r} ${r} 0 0 1 ${xr} ${y0}`,
    "Z",
  ].join(" ");
}

/**
 * Build a card's base, field wash, flush-left swatch, inner seam, border and left-aligned text.
 *
 * Default `"single"` variant (#176, #161) composites `arcFillColor(color)` at `ARC_FILL_OPACITY`
 * over `BAND_BACKGROUND` so cards match painted arcs identically on both dial and agenda panel,
 * pairs a vivid `arcOutlineColor(color)` (#27 4.5:1) flush-left swatch and full-strength border so
 * dark/drained cards keep hue identity, and picks text colour via `readableTextColor` against the
 * composited field.
 *
 * Callers must include `SWATCH_RESERVE` (6u beyond `2 × RECT_PADDING_X = 12u`, 18u total) when
 * sizing the card so left-aligned text clears the flush-left swatch and keeps trailing right padding.
 */
function normalizeCardLine(line: EventCardLine, defaultFontSize: number): CardLine {
  return typeof line === "string" ? { runs: [{ text: line }], fontSize: defaultFontSize } : line;
}

function buildLineChildren(line: CardLine): (string | SVGElement)[] {
  if (line.runs.length === 1) {
    const [only] = line.runs;
    if (
      !only.superscript &&
      only.fontSize === undefined &&
      only.fontWeight === undefined
    ) {
      return [only.text];
    }
  }

  const supShift = roundCoord(line.fontSize * SUPERSCRIPT_DY_RATIO);
  const defaultSupSize = roundCoord(line.fontSize * SUPERSCRIPT_SCALE);
  let inSuperscript = false;
  const children: SVGElement[] = [];

  for (const run of line.runs) {
    if (run.text.length === 0) continue;
    const attrs: Record<string, string | number> = {};
    if (run.superscript) {
      attrs["font-size"] = run.fontSize ?? defaultSupSize;
      attrs["font-weight"] = run.fontWeight ?? 600;
      if (!inSuperscript) {
        attrs["dy"] = -supShift;
        inSuperscript = true;
      }
    } else {
      if (run.fontSize !== undefined) attrs["font-size"] = run.fontSize;
      if (run.fontWeight !== undefined) attrs["font-weight"] = run.fontWeight;
      if (inSuperscript) {
        attrs["dy"] = supShift;
        inSuperscript = false;
      }
    }
    children.push(svg("tspan", attrs, [run.text]));
  }

  return children;
}

export function eventCardNodes({
  idPrefix,
  id,
  x,
  y,
  width,
  height,
  color,
  lines,
  fontSize,
  variant = "single",
  progressRemaining,
}: EventCardParams): SVGElement[] {
  const geometry = cardRect({ x, y, width, height });
  const { swatch, textX } = cardSwatchLayout({ x, y, width, height });
  const styledLines = lines.map((line) => normalizeCardLine(line, fontSize));
  const offsets = labelLineOffsetsForSizes(styledLines.map((line) => line.fontSize));
  const fillColor = arcFillColor(color);
  const outlineColor = arcOutlineColor(color);
  const paintedField = compositeOver(BAND_BACKGROUND, fillColor, ARC_FILL_OPACITY) ?? fillColor;

  const surface =
    variant === "list"
      ? {
          baseFill: "var(--card-foreground)",
          washFill: color,
          washOpacity: WASH_OPACITY,
          swatchFill: fillColor,
          borderStroke: color,
          borderOpacity: RECT_BORDER_OPACITY,
          textFill: "var(--card)",
        }
      : variant === "gap"
        ? {
            baseFill: BAND_BACKGROUND,
            washFill: GAP_NEUTRAL_COLOR,
            washOpacity: GAP_WASH_OPACITY,
            swatchFill: GAP_NEUTRAL_COLOR,
            borderStroke: GAP_NEUTRAL_COLOR,
            borderOpacity: GAP_BORDER_OPACITY,
            textFill: GAP_TEXT_COLOR,
          }
        : {
            baseFill: BAND_BACKGROUND,
            washFill: fillColor,
            washOpacity: ARC_FILL_OPACITY,
            swatchFill: outlineColor,
            borderStroke: outlineColor,
            borderOpacity: 1,
            textFill: readableTextColor(paintedField),
          };

  const seamX = roundCoord(swatch.x + swatch.width);
  const seam =
    swatch.width > 0 && swatch.height > 0
      ? [
          svg("line", {
            "data-testid": `${idPrefix}-swatch-seam-${id}`,
            x1: seamX,
            y1: roundCoord(swatch.y),
            x2: seamX,
            y2: roundCoord(swatch.y + swatch.height),
            stroke: BAND_BACKGROUND,
            "stroke-opacity": SWATCH_SEAM_OPACITY,
            "stroke-width": SWATCH_SEAM_WIDTH,
          }),
        ]
      : [];

  const hasProgressBar = progressRemaining !== undefined && Number.isFinite(progressRemaining);
  const clampedRemaining = hasProgressBar ? Math.max(0, Math.min(1, progressRemaining)) : 0;
  const clipId = `${idPrefix}-clip-${id}`.replace(/[^A-Za-z0-9_-]/g, "_");
  const safeWidth = Math.max(0, width);
  const barY = roundCoord(y + height - PROGRESS_BAR_HEIGHT);
  const barWidth = roundCoord(safeWidth * clampedRemaining);
  const progressBar = hasProgressBar
    ? [
        svg("defs", {}, [
          svg("clipPath", { id: clipId }, [svg("rect", geometry)]),
        ]),
        svg("g", { "clip-path": `url(#${clipId})` }, [
          svg("rect", {
            "data-testid": `${idPrefix}-progress-track-${id}`,
            x: geometry.x,
            y: barY,
            width: geometry.width,
            height: PROGRESS_BAR_HEIGHT,
            fill: BAND_BACKGROUND,
            "fill-opacity": PROGRESS_BAR_TRACK_OPACITY,
          }),
          svg("rect", {
            "data-testid": `${idPrefix}-progress-fill-${id}`,
            x: roundCoord(x + safeWidth - barWidth),
            y: barY,
            width: barWidth,
            height: PROGRESS_BAR_HEIGHT,
            fill: PROGRESS_BAR_FILL,
          }),
        ]),
      ]
    : [];

  const textCenterY = hasProgressBar
    ? y + height / 2 - PROGRESS_BAR_HEIGHT / 2
    : y + height / 2;

  return [
    svg("rect", {
      "data-testid": `${idPrefix}-rect-${id}`,
      ...geometry,
      fill: surface.baseFill,
    }),
    svg("rect", {
      "data-testid": `${idPrefix}-wash-${id}`,
      ...geometry,
      fill: surface.washFill,
      "fill-opacity": surface.washOpacity,
    }),
    svg("path", {
      "data-testid": `${idPrefix}-swatch-${id}`,
      d: flushLeftSwatchPath(swatch, RECT_CORNER_RADIUS),
      fill: surface.swatchFill,
    }),
    ...seam,
    ...progressBar,
    svg("rect", {
      "data-testid": `${idPrefix}-border-${id}`,
      ...geometry,
      fill: "none",
      stroke: surface.borderStroke,
      "stroke-opacity": surface.borderOpacity,
      "stroke-width": cardStrokeWidth(fontSize),
    }),
    ...styledLines.map((line, index) =>
      svg(
        "text",
        {
          "data-testid": `${idPrefix}-text-${id}-${index}`,
          x: roundCoord(textX),
          y: roundCoord(textCenterY + offsets[index]),
          "text-anchor": "start",
          "dominant-baseline": "central",
          "font-size": line.fontSize,
          "font-family": CARD_FONT_STACK,
          fill: surface.textFill,
        },
        buildLineChildren(line)
      )
    ),
  ];
}
