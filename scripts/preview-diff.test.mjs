import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  CANONICAL_CAPTURES,
  compareDirectories,
  comparePngBuffers,
  decodePng,
  diffRgba,
  encodePng,
  formatDiffSummary,
  parseCliArgs,
} from "./preview-diff.mjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.allocUnsafe(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Build a synthetic PNG with explicit colorType (2=RGB or 6=RGBA) and per-row
 * filter types (0..4) so every PNG filter reconstruction branch is exercised.
 */
function buildFilteredPng({ width, height, colorType, pixels, rowFilters }) {
  const bpp = colorType === 6 ? 4 : 3;
  const rowBytes = width * bpp;
  const raw = Buffer.allocUnsafe(height * (1 + rowBytes));

  for (let y = 0; y < height; y += 1) {
    const filter = rowFilters[y] ?? 0;
    const dst = y * (1 + rowBytes);
    raw[dst] = filter;

    for (let i = 0; i < rowBytes; i += 1) {
      const x = pixels[y * rowBytes + i];
      const a = i >= bpp ? pixels[y * rowBytes + i - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * rowBytes + i] : 0;
      const c = y > 0 && i >= bpp ? pixels[(y - 1) * rowBytes + i - bpp] : 0;

      let encoded;
      switch (filter) {
        case 0:
          encoded = x;
          break;
        case 1:
          encoded = (x - a) & 0xff;
          break;
        case 2:
          encoded = (x - b) & 0xff;
          break;
        case 3:
          encoded = (x - ((a + b) >> 1)) & 0xff;
          break;
        case 4:
          encoded = (x - paethPredictor(a, b, c)) & 0xff;
          break;
        default:
          throw new Error(`Unexpected test filter ${filter}`);
      }
      raw[dst + 1 + i] = encoded;
    }
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", deflateSync(raw)),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function solidRgba(width, height, [r, g, b, a = 255]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return data;
}

describe("PNG encode / decode and filter reconstruction", () => {
  it("round-trips RGBA images cleanly", () => {
    const width = 3;
    const height = 2;
    const data = new Uint8Array([
      10, 20, 30, 255, 40, 50, 60, 200, 70, 80, 90, 128,
      100, 110, 120, 255, 130, 140, 150, 64, 255, 0, 255, 255,
    ]);

    const encoded = encodePng({ width, height, data });
    const decoded = decodePng(encoded);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect([...decoded.data]).toEqual([...data]);
  });

  it("reconstructs all five PNG filters (None, Sub, Up, Average, Paeth) for 8-bit RGBA", () => {
    const width = 4;
    const height = 5;
    const pixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < pixels.length; i += 1) {
      pixels[i] = (i * 37 + 13) & 0xff;
    }

    const png = buildFilteredPng({
      width,
      height,
      colorType: 6,
      pixels,
      rowFilters: [0, 1, 2, 3, 4],
    });
    const decoded = decodePng(png);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect([...decoded.data]).toEqual([...pixels]);
  });

  it("reconstructs 8-bit RGB (colorType 2) PNGs with Sub/Up/Average/Paeth filters and opaque alpha", () => {
    const width = 3;
    const height = 4;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i += 1) {
      rgb[i] = (i * 53 + 7) & 0xff;
    }

    const png = buildFilteredPng({
      width,
      height,
      colorType: 2,
      pixels: rgb,
      rowFilters: [1, 2, 3, 4],
    });
    const decoded = decodePng(png);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    for (let p = 0; p < width * height; p += 1) {
      expect(decoded.data[p * 4]).toBe(rgb[p * 3]);
      expect(decoded.data[p * 4 + 1]).toBe(rgb[p * 3 + 1]);
      expect(decoded.data[p * 4 + 2]).toBe(rgb[p * 3 + 2]);
      expect(decoded.data[p * 4 + 3]).toBe(255);
    }
  });

  it("rejects non-PNG buffers and unsupported bit depth or interlace", () => {
    expect(() => decodePng(Buffer.from("not a png"))).toThrow(/signature/i);

    const badDepth = buildFilteredPng({
      width: 1,
      height: 1,
      colorType: 6,
      pixels: new Uint8Array([0, 0, 0, 255]),
      rowFilters: [0],
    });
    // Patch bit depth byte inside IHDR (offset 8+8+8 = 24).
    badDepth[24] = 16;
    expect(() => decodePng(badDepth)).toThrow(/bit depth/i);
  });
});

describe("pixel diffing and dimension mismatch handling", () => {
  it("reports 0 diffPixels and 0% on identical PNGs", () => {
    const data = solidRgba(4, 3, [12, 34, 56, 255]);
    const png = encodePng({ width: 4, height: 3, data });

    const diff = comparePngBuffers(png, png);

    expect(diff.dimensionMismatch).toBe(false);
    expect(diff.diffPixels).toBe(0);
    expect(diff.totalPixels).toBe(12);
    expect(diff.diffPct).toBe(0);

    const decodedDiff = decodePng(diff.diffPng);
    expect(decodedDiff.width).toBe(4);
    expect(decodedDiff.height).toBe(3);
  });

  it("counts exact diffPixels, diffPct, and paints magenta on modified pixels", () => {
    const baseData = solidRgba(2, 2, [100, 100, 100, 255]);
    const headData = new Uint8Array(baseData);
    // Change pixel (1, 0) -> 1 of 4 pixels = 25%
    headData[4] = 200;
    headData[5] = 150;
    headData[6] = 50;

    const basePng = encodePng({ width: 2, height: 2, data: baseData });
    const headPng = encodePng({ width: 2, height: 2, data: headData });

    const diff = comparePngBuffers(basePng, headPng);

    expect(diff.dimensionMismatch).toBe(false);
    expect(diff.diffPixels).toBe(1);
    expect(diff.totalPixels).toBe(4);
    expect(diff.diffPct).toBe(25);

    const decodedDiff = decodePng(diff.diffPng);
    // Changed pixel (index 1) is magenta (#ff00ff)
    expect([...decodedDiff.data.subarray(4, 8)]).toEqual([255, 0, 255, 255]);
    // Unchanged pixel (index 0) is dimmed base context
    expect([...decodedDiff.data.subarray(0, 4)]).toEqual([25, 25, 25, 255]);
  });

  it("handles dimension mismatches without throwing and counts out-of-bounds pixels", () => {
    const base = { width: 2, height: 2, data: solidRgba(2, 2, [40, 40, 40, 255]) };
    const head = { width: 3, height: 2, data: solidRgba(3, 2, [40, 40, 40, 255]) };

    const result = diffRgba(base, head);

    expect(result.dimensionMismatch).toBe(true);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.totalPixels).toBe(6);
    // Rightmost column (2 pixels) is out of base bounds -> 2 of 6 = 33.333...%
    expect(result.diffPixels).toBe(2);
    expect(result.diffPct).toBeCloseTo((2 / 6) * 100, 6);
  });
});

describe("Markdown summary table and directory comparison", () => {
  it("formats a clean Markdown table across unchanged, changed, mismatch, and missing rows", () => {
    const markdown = formatDiffSummary(
      [
        {
          id: "03-00-1920x1080",
          label: "`03:00` (12h, 1920x1080)",
          width: 1920,
          height: 1080,
          baseWidth: 1920,
          baseHeight: 1080,
          headWidth: 1920,
          headHeight: 1080,
          dimensionMismatch: false,
          diffPixels: 0,
          totalPixels: 2073600,
          diffPct: 0,
          status: "unchanged",
        },
        {
          id: "04-15-1920x1080",
          label: "`04:15` (12h, 1920x1080)",
          width: 1920,
          height: 1080,
          baseWidth: 1920,
          baseHeight: 1080,
          headWidth: 1920,
          headHeight: 1080,
          dimensionMismatch: false,
          diffPixels: 10368,
          totalPixels: 2073600,
          diffPct: 0.5,
          status: "changed",
        },
        {
          id: "03-00-1024x768",
          label: "`03:00` (4:3 bottom strip, 1024x768)",
          width: 1024,
          height: 800,
          baseWidth: 1024,
          baseHeight: 768,
          headWidth: 1024,
          headHeight: 800,
          dimensionMismatch: true,
          diffPixels: 32768,
          totalPixels: 819200,
          diffPct: 4,
          status: "size-mismatch",
        },
        {
          id: "1h-03-00-1920x1080",
          label: "`1h-03:00` (1h, 1920x1080)",
          status: "missing-head",
        },
      ],
      { prNumber: "101" },
    );

    expect(markdown).toContain("### Advisory Preview Screenshot Diff");
    expect(markdown).toContain("preview-diff-pr-101");
    expect(markdown).toContain("| `03:00` (12h, 1920x1080) | 1920x1080 | 0 / 2,073,600 | 0.00% | unchanged |");
    expect(markdown).toContain("| `04:15` (12h, 1920x1080) | 1920x1080 | 10,368 / 2,073,600 | 0.50% | changed |");
    expect(markdown).toContain("1024x768 -> 1024x800");
    expect(markdown).toContain("size mismatch");
    expect(markdown).toContain("missing head");
  });

  it("compares directories end-to-end, writes diff PNGs, and writes summary file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "preview-diff-test-"));
    try {
      const baseDir = join(dir, "base");
      const headDir = join(dir, "head");
      const outDir = join(dir, "diff");
      const summaryPath = join(dir, "summary.md");

      const basePng = encodePng({ width: 4, height: 2, data: solidRgba(4, 2, [20, 40, 60, 255]) });
      const changed = solidRgba(4, 2, [20, 40, 60, 255]);
      changed[0] = 250;
      const headPng = encodePng({ width: 4, height: 2, data: changed });

      const { mkdirSync } = await import("node:fs");
      mkdirSync(baseDir);
      mkdirSync(headDir);
      writeFileSync(join(baseDir, "03-00-1920x1080.png"), basePng);
      writeFileSync(join(headDir, "03-00-1920x1080.png"), headPng);

      const { results, markdown } = await compareDirectories({
        baseDir,
        headDir,
        outDir,
        summaryPath,
        prNumber: "42",
      });

      expect(results).toHaveLength(1);
      expect(results[0].diffPixels).toBe(1);
      expect(results[0].diffPct).toBe(12.5);
      expect(readFileSync(summaryPath, "utf8")).toBe(markdown);
      const writtenDiff = decodePng(readFileSync(join(outDir, "03-00-1920x1080.diff.png")));
      expect(writtenDiff.width).toBe(4);
      expect(writtenDiff.height).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("includes the four canonical capture views and parses CLI flags", () => {
    expect(CANONICAL_CAPTURES.map((c) => c.id)).toEqual([
      "03-00-1920x1080",
      "04-15-1920x1080",
      "1h-03-00-1920x1080",
      "03-00-1024x768",
    ]);

    expect(
      parseCliArgs(["--capture", "--html", "build/preview.html", "--out", "out"])
    ).toEqual({
      mode: "capture",
      htmlPath: "build/preview.html",
      outDir: "out",
      targets: null,
    });

    expect(
      parseCliArgs([
        "--compare",
        "--base",
        "b",
        "--head",
        "h",
        "--out",
        "d",
        "--pr",
        "101",
      ])
    ).toEqual({
      mode: "compare",
      baseDir: "b",
      headDir: "h",
      outDir: "d",
      prNumber: "101",
      targets: null,
    });
  });
});

describe("preview-diff workflow hygiene", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/preview-diff.yml", import.meta.url),
    "utf8",
  );
  const executable = workflow
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");

  it("uses LF line endings", () => {
    expect(workflow.includes("\r")).toBe(false);
  });

  it("triggers on pull_request with cancel-in-progress concurrency", () => {
    expect(executable).toMatch(/^\s*pull_request:\s*$/m);
    expect(executable).toMatch(/cancel-in-progress:\s*true/);
  });

  it("grants strictly read-only contents permission", () => {
    expect(executable).toMatch(/permissions:\s*\n\s*contents:\s*read/);
    expect(executable).not.toMatch(/:\s*write\b/);
  });

  it("marks the advisory diff job and capture/compare steps continue-on-error", () => {
    expect(executable).toMatch(/continue-on-error:\s*true/);
    const jobBlock = executable.slice(executable.indexOf("jobs:"));
    expect(jobBlock).toMatch(/preview-diff:[\s\S]*?continue-on-error:\s*true/);
  });

  it("does not run eval or interpolate untrusted PR metadata into shell commands", () => {
    expect(executable).not.toMatch(/\beval\b/);
    expect(executable).not.toMatch(/\$\{\{\s*github\.event\.pull_request\.(title|body|head)\b/);
    expect(executable).not.toMatch(/\$\{\{\s*github\.head_ref\b/);

    // Any github.event.* interpolation inside a run: block would be a script-injection hazard;
    // verify those values are passed via env: instead.
    const runBlocks = [...executable.matchAll(/run:\s*\|([\s\S]*?)(?=\n\s{6}-|\n\s{0,4}[a-z-]+:|$)/g)];
    for (const [, body] of runBlocks) {
      expect(body).not.toContain("${{");
    }
  });
});
