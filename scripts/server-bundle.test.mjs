import { build } from "esbuild";
import { describe, expect, it } from "vitest";

/**
 * Guard against ADR 0003 / #193 bundle leaks into Apps Script's `build/Code.gs`.
 *
 * `src/server/map-event.ts` imports `relativeLuminance` through the `src/shared/clock` barrel.
 * Bare constants and pure functions tree-shake out of the server bundle, but any unelidable
 * top-level expression in the barrel (a module-scope `new RegExp(...)` or `roundCoord(...)` call)
 * silently drags client dial geometry or emoji tables into `Code.gs`.
 *
 * Bundling `src/server/main.ts` in memory with the same esbuild configuration as `scripts/build.mjs`
 * keeps this guard independent of whether `npm run build` ran before `npm test`.
 */
async function bundleServerInMemory() {
  const result = await build({
    entryPoints: ["src/server/main.ts"],
    bundle: true,
    format: "iife",
    target: "es2019",
    legalComments: "none",
    globalName: "__server",
    write: false,
    logLevel: "silent",
  });
  return result.outputFiles[0].text;
}

describe("server bundle isolation (ADR 0003 / #193)", () => {
  it("keeps dial geometry, panel layout, and emoji tables out of Code.gs", async () => {
    const code = await bundleServerInMemory();

    // Positive sanity check so an empty or broken bundle cannot pass vacuously.
    expect(code).toContain("doGet");
    expect(code).toContain("getEvents");
    expect(code).toContain("relativeLuminance");

    const forbidden = [
      "DIAL_VIEWBOX_SIZE",
      "EDGE_MARGIN",
      "ARC_BAND_RATIO",
      "TITLE_FONT_SIZE_RATIO",
      "PANEL_CARD_FONT_SIZE",
      "PANEL_RESERVE_UNITS",
      "roundCoord",
      "computeArcTitleLayout",
      "planAgendaCards",
      "EMOJI_SEQUENCE",
      "Extended_Pictographic",
      "21.2576",
    ];

    for (const symbol of forbidden) {
      expect(code, `server bundle unexpectedly contains ${symbol}`).not.toContain(symbol);
    }
  });
});
