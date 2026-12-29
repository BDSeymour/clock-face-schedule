/**
 * Zero-reflow proportional text width measurement for browser cards and labels (#230).
 *
 * Uses a single offscreen `CanvasRenderingContext2D` measured at a canonical `100px` reference
 * size and scaled linearly to `fontSize`. Measuring at `100px` avoids integer font-size hinting
 * artifacts, keeps `ctx.font` updates rare (only on weight transitions), and lets the cache key
 * depend only on `(fontWeight, text)`. Verified in Chromium to agree with SVG
 * `getComputedTextLength()` within `0.08` viewBox units across Latin text, digits, and emoji.
 *
 * When Canvas 2D is unavailable (e.g. jsdom unit tests), falls back transparently to
 * `proportionalTextWidth` from `src/shared/clock/pack-lines.ts`.
 */
import { type TextWidthMeasurer, proportionalTextWidth } from "../shared/clock";
import { CARD_FONT_STACK } from "./render/event-card";

const REFERENCE_FONT_SIZE = 100;
const MAX_CACHE_ENTRIES = 2048;

export interface CanvasTextMeasurerContext {
  font: string;
  measureText(text: string): { width: number };
}

function defaultContextFactory(): CanvasTextMeasurerContext | null {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  if (typeof navigator !== "undefined" && /\bjsdom\b/i.test(navigator.userAgent)) {
    return null;
  }
  try {
    return document.createElement("canvas").getContext("2d");
  } catch {
    return null;
  }
}

/**
 * Create a cached `TextWidthMeasurer` backed by `CanvasRenderingContext2D.measureText`.
 */
export function createCanvasTextMeasurer(
  fontStack: string = CARD_FONT_STACK,
  getContext: () => CanvasTextMeasurerContext | null = defaultContextFactory
): TextWidthMeasurer {
  let ctxResolved = false;
  let ctx: CanvasTextMeasurerContext | null = null;
  let activeFont = "";
  const emCache = new Map<string, number>();

  return (text: string, fontSize: number, fontWeight?: number): number => {
    if (!Number.isFinite(fontSize) || fontSize <= 0 || text.length === 0) return 0;

    if (!ctxResolved) {
      ctxResolved = true;
      ctx = getContext();
    }
    if (!ctx) {
      return proportionalTextWidth(text, fontSize, fontWeight);
    }

    const weight = fontWeight !== undefined && fontWeight !== 400 ? fontWeight : 400;
    const key = `${weight}:${text}`;
    let ems = emCache.get(key);
    if (ems === undefined) {
      const nextFont =
        weight === 400
          ? `${REFERENCE_FONT_SIZE}px ${fontStack}`
          : `${weight} ${REFERENCE_FONT_SIZE}px ${fontStack}`;
      if (activeFont !== nextFont) {
        ctx.font = nextFont;
        activeFont = nextFont;
      }
      const measured = ctx.measureText(text).width;
      if (!Number.isFinite(measured) || measured <= 0) {
        return proportionalTextWidth(text, fontSize, fontWeight);
      }
      ems = measured / REFERENCE_FONT_SIZE;
      if (emCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = emCache.keys().next().value;
        if (oldest !== undefined) emCache.delete(oldest);
      }
      emCache.set(key, ems);
    }

    return ems * fontSize;
  };
}

/** Shared browser card text width measurer for floating labels, agenda cards, and all-day pills. */
export const measureCardTextWidth: TextWidthMeasurer = createCanvasTextMeasurer();
