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
 * Inspecting esbuild's `metafile` (`bytesInOutput` per input module) catches any leaked module
 * regardless of identifier renaming or minification, and bundling in memory keeps this guard
 * independent of whether `npm run build` ran before `npm test`.
 */
async function bundleServerInMemory() {
  const result = await build({
    entryPoints: ["src/server/main.ts"],
    outfile: "Code.gs",
    bundle: true,
    format: "iife",
    target: "es2019",
    legalComments: "none",
    globalName: "__server",
    metafile: true,
    write: false,
    logLevel: "silent",
  });
  return {
    code: result.outputFiles[0].text,
    output: result.metafile.outputs["Code.gs"],
  };
}

/**
 * Only `contrast.ts` (`relativeLuminance`) is used by the server; the other three currently emit
 * tiny pre-existing non-literal constant initializers (`TITLE_LINE_OFFSET_RATIO`, `TWELVE_HOUR_SCALE`)
 * totalling 526 bytes. Pinning both the allowed module set and the combined byte ceiling (1,531 B)
 * prevents any new geometry/emoji leak while still permitting future shrinkage.
 */
const ALLOWED_SERVER_CLOCK_MODULES = new Set([
  "src/shared/clock/arc-title-layout.ts",
  "src/shared/clock/clock-utils.ts",
  "src/shared/clock/contrast.ts",
  "src/shared/clock/scale.ts",
]);
const MAX_SERVER_CLOCK_BYTES = 1531;

describe("server bundle isolation (ADR 0003 / #193)", () => {
  it("keeps dial geometry, panel layout, and emoji tables out of Code.gs", async () => {
    const { code, output } = await bundleServerInMemory();

    // Positive sanity check so an empty or broken bundle cannot pass vacuously.
    expect(code).toContain("doGet");
    expect(code).toContain("getEvents");
    expect(code).toContain("relativeLuminance");

    const emittedClockInputs = Object.entries(output.inputs)
      .filter(([file, info]) => file.startsWith("src/shared/clock/") && info.bytesInOutput > 0)
      .map(([file, info]) => ({ file, bytes: info.bytesInOutput }));

    const unexpected = emittedClockInputs.filter(
      ({ file }) => !ALLOWED_SERVER_CLOCK_MODULES.has(file)
    );
    expect(unexpected, "unexpected src/shared/clock modules emitted into Code.gs").toEqual([]);

    const totalClockBytes = emittedClockInputs.reduce((sum, entry) => sum + entry.bytes, 0);
    expect(totalClockBytes).toBeLessThanOrEqual(MAX_SERVER_CLOCK_BYTES);
  });
});
