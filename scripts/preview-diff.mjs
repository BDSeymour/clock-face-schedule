/**
 * Pure-Node PNG decoder/encoder, pixel differ, and Playwright capture driver for
 * advisory PR screenshot comparison (#101).
 *
 * Uses only Node.js built-in modules (`node:zlib`, `node:fs/promises`, `node:path`,
 * `node:url`) so `package.json` carries zero extra dependencies. Playwright is
 * imported dynamically only when `--capture` runs in CI or locally.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const CANONICAL_CAPTURES = [
  {
    id: "03-00-1920x1080",
    query: "?now=03:00&freeze=1",
    viewport: { width: 1920, height: 1080 },
    label: "`03:00` (12h, 1920x1080)",
  },
  {
    id: "04-15-1920x1080",
    query: "?now=04:15&freeze=1",
    viewport: { width: 1920, height: 1080 },
    label: "`04:15` (12h, 1920x1080)",
  },
  {
    id: "1h-03-00-1920x1080",
    query: "?now=03:00&freeze=1&scale=1h",
    viewport: { width: 1920, height: 1080 },
    label: "`1h-03:00` (1h, 1920x1080)",
  },
  {
    id: "03-00-1024x768",
    query: "?now=03:00&freeze=1",
    viewport: { width: 1024, height: 768 },
    label: "`03:00` (4:3 bottom strip, 1024x768)",
  },
];

// IEEE 802.3 CRC-32 lookup table for PNG chunk checksums.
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

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const lengthBytes = Buffer.allocUnsafe(4);
  lengthBytes.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBytes = Buffer.allocUnsafe(4);
  crcBytes.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBytes, typeBytes, data, crcBytes]);
}

/**
 * Decode an 8-bit non-interlaced RGB (colorType 2) or RGBA (colorType 6) PNG
 * into tightly packed RGBA bytes (`Uint8Array` of `width * height * 4`).
 */
export function decodePng(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG signature");
  }

  let offset = 8;
  let ihdr = null;
  const idatChunks = [];
  let seenIend = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcEnd = dataEnd + 4;

    if (crcEnd > buf.length) {
      throw new Error(`Truncated PNG chunk "${type}"`);
    }

    const chunkData = buf.subarray(dataStart, dataEnd);

    if (type === "IHDR") {
      if (length !== 13) {
        throw new Error(`Invalid IHDR length: ${length}`);
      }
      ihdr = {
        width: chunkData.readUInt32BE(0),
        height: chunkData.readUInt32BE(4),
        bitDepth: chunkData[8],
        colorType: chunkData[9],
        compression: chunkData[10],
        filter: chunkData[11],
        interlace: chunkData[12],
      };
    } else if (type === "IDAT") {
      idatChunks.push(chunkData);
    } else if (type === "IEND") {
      seenIend = true;
      break;
    }

    offset = crcEnd;
  }

  if (!ihdr || !seenIend || idatChunks.length === 0) {
    throw new Error("Missing required PNG chunks (IHDR, IDAT, or IEND)");
  }
  if (ihdr.width === 0 || ihdr.height === 0) {
    throw new Error(`Invalid PNG dimensions: ${ihdr.width}x${ihdr.height}`);
  }
  if (ihdr.bitDepth !== 8) {
    throw new Error(`Unsupported PNG bit depth ${ihdr.bitDepth} (only 8-bit is supported)`);
  }
  if (ihdr.colorType !== 2 && ihdr.colorType !== 6) {
    throw new Error(`Unsupported PNG colorType ${ihdr.colorType} (only RGB=2 and RGBA=6 are supported)`);
  }
  if (ihdr.compression !== 0 || ihdr.filter !== 0) {
    throw new Error(`Unsupported PNG compression/filter method (${ihdr.compression}/${ihdr.filter})`);
  }
  if (ihdr.interlace !== 0) {
    throw new Error(`Unsupported interlaced PNG (interlace=${ihdr.interlace})`);
  }

  const bpp = ihdr.colorType === 6 ? 4 : 3;
  const rowBytes = ihdr.width * bpp;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const expectedLength = ihdr.height * (1 + rowBytes);
  if (inflated.length !== expectedLength) {
    throw new Error(
      `Inflated PNG data length ${inflated.length} does not match expected ${expectedLength}`
    );
  }

  const rgba = new Uint8Array(ihdr.width * ihdr.height * 4);
  let prevRow = new Uint8Array(rowBytes);
  let currRow = new Uint8Array(rowBytes);

  for (let y = 0; y < ihdr.height; y += 1) {
    const scanlineOffset = y * (1 + rowBytes);
    const filterType = inflated[scanlineOffset];
    const rawOffset = scanlineOffset + 1;

    for (let i = 0; i < rowBytes; i += 1) {
      const raw = inflated[rawOffset + i];
      const a = i >= bpp ? currRow[i - bpp] : 0;
      const b = y > 0 ? prevRow[i] : 0;
      const c = y > 0 && i >= bpp ? prevRow[i - bpp] : 0;

      let recon;
      switch (filterType) {
        case 0:
          recon = raw;
          break;
        case 1:
          recon = (raw + a) & 0xff;
          break;
        case 2:
          recon = (raw + b) & 0xff;
          break;
        case 3:
          recon = (raw + ((a + b) >> 1)) & 0xff;
          break;
        case 4:
          recon = (raw + paethPredictor(a, b, c)) & 0xff;
          break;
        default:
          throw new Error(`Unknown PNG filter type ${filterType} at row ${y}`);
      }
      currRow[i] = recon;
    }

    const dstRowOffset = y * ihdr.width * 4;
    if (bpp === 4) {
      rgba.set(currRow, dstRowOffset);
    } else {
      for (let x = 0; x < ihdr.width; x += 1) {
        const src = x * 3;
        const dst = dstRowOffset + x * 4;
        rgba[dst] = currRow[src];
        rgba[dst + 1] = currRow[src + 1];
        rgba[dst + 2] = currRow[src + 2];
        rgba[dst + 3] = 255;
      }
    }

    const swap = prevRow;
    prevRow = currRow;
    currRow = swap;
  }

  return { width: ihdr.width, height: ihdr.height, data: rgba };
}

/**
 * Encode tightly packed RGBA pixels (`width * height * 4` bytes) as an 8-bit RGBA PNG.
 */
export function encodePng({ width, height, data }) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const expected = width * height * 4;
  if (!data || data.length !== expected) {
    throw new Error(`Expected ${expected} RGBA bytes for ${width}x${height}, got ${data?.length}`);
  }

  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  ihdrData[10] = 0; // deflate
  ihdrData[11] = 0; // adaptive filter
  ihdrData[12] = 0; // non-interlaced

  const rowBytes = width * 4;
  const rawScanlines = Buffer.allocUnsafe(height * (1 + rowBytes));
  const pixelBuf = Buffer.isBuffer(data)
    ? data
    : Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  for (let y = 0; y < height; y += 1) {
    const dst = y * (1 + rowBytes);
    const src = y * rowBytes;
    rawScanlines[dst] = 0; // filter None
    pixelBuf.copy(rawScanlines, dst + 1, src, src + rowBytes);
  }

  const compressed = deflateSync(rawScanlines);

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdrData),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Compare two decoded RGBA images pixel-by-pixel and build a magenta-highlighted
 * diff RGBA buffer. Matching pixels are dimmed base context; differing or
 * out-of-bounds pixels on dimension mismatches are painted `#ff00ff`.
 */
export function diffRgba(base, head) {
  const width = Math.max(base.width, head.width);
  const height = Math.max(base.height, head.height);
  const dimensionMismatch = base.width !== head.width || base.height !== head.height;
  const totalPixels = width * height;
  const out = new Uint8Array(totalPixels * 4);
  let diffPixels = 0;

  for (let y = 0; y < height; y += 1) {
    const inBaseY = y < base.height;
    const inHeadY = y < head.height;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      const inBoth = inBaseY && inHeadY && x < base.width && x < head.width;

      if (!inBoth) {
        diffPixels += 1;
        out[dst] = 255;
        out[dst + 1] = 0;
        out[dst + 2] = 255;
        out[dst + 3] = 255;
        continue;
      }

      const bIdx = (y * base.width + x) * 4;
      const hIdx = (y * head.width + x) * 4;
      const differs =
        base.data[bIdx] !== head.data[hIdx] ||
        base.data[bIdx + 1] !== head.data[hIdx + 1] ||
        base.data[bIdx + 2] !== head.data[hIdx + 2] ||
        base.data[bIdx + 3] !== head.data[hIdx + 3];

      if (differs) {
        diffPixels += 1;
        out[dst] = 255;
        out[dst + 1] = 0;
        out[dst + 2] = 255;
        out[dst + 3] = 255;
      } else {
        out[dst] = Math.round(base.data[bIdx] * 0.25);
        out[dst + 1] = Math.round(base.data[bIdx + 1] * 0.25);
        out[dst + 2] = Math.round(base.data[bIdx + 2] * 0.25);
        out[dst + 3] = 255;
      }
    }
  }

  const diffPct = totalPixels === 0 ? 0 : (diffPixels / totalPixels) * 100;

  return {
    width,
    height,
    baseWidth: base.width,
    baseHeight: base.height,
    headWidth: head.width,
    headHeight: head.height,
    dimensionMismatch,
    diffPixels,
    totalPixels,
    diffPct,
    diffRgba: out,
  };
}

/**
 * Decode two PNG buffers, compare them, and return metrics + an encoded diff PNG.
 */
export function comparePngBuffers(baseBuffer, headBuffer) {
  const base = decodePng(baseBuffer);
  const head = decodePng(headBuffer);
  const result = diffRgba(base, head);
  const diffPng = encodePng({
    width: result.width,
    height: result.height,
    data: result.diffRgba,
  });

  return {
    width: result.width,
    height: result.height,
    baseWidth: result.baseWidth,
    baseHeight: result.baseHeight,
    headWidth: result.headWidth,
    headHeight: result.headHeight,
    dimensionMismatch: result.dimensionMismatch,
    diffPixels: result.diffPixels,
    totalPixels: result.totalPixels,
    diffPct: result.diffPct,
    diffPng,
  };
}

function formatPct(pct) {
  return `${pct.toFixed(2)}%`;
}

function formatDimensions(entry) {
  if (entry.status === "missing-base" || entry.status === "missing-head") {
    return "—";
  }
  if (entry.dimensionMismatch) {
    return `${entry.baseWidth}x${entry.baseHeight} -> ${entry.headWidth}x${entry.headHeight}`;
  }
  return `${entry.width}x${entry.height}`;
}

function formatStatus(entry) {
  if (entry.status === "missing-base") return "missing base";
  if (entry.status === "missing-head") return "missing head";
  if (entry.dimensionMismatch) return "size mismatch";
  return entry.diffPixels === 0 ? "unchanged" : "changed";
}

/**
 * Render a GitHub Step Summary Markdown report for screenshot diff results.
 */
export function formatDiffSummary(entries, options = {}) {
  const { prNumber } = options;
  const artifactName = prNumber ? `preview-diff-pr-${prNumber}` : "preview-diff";

  const lines = [
    "### Advisory Preview Screenshot Diff",
    "",
    `> Non-blocking comparison against base (#101). Download the \`${artifactName}\` artifact to inspect \`base/\`, \`head/\`, and magenta-highlighted \`diff/\` PNGs.`,
    "",
    "| View | Dimensions | Diff pixels | Diff % | Status |",
    "| --- | --- | ---: | ---: | --- |",
  ];

  for (const entry of entries) {
    const view = entry.label ?? `\`${entry.id}\``;
    const dims = formatDimensions(entry);
    const pixels =
      entry.status === "missing-base" || entry.status === "missing-head"
        ? "—"
        : `${entry.diffPixels.toLocaleString("en-US")} / ${entry.totalPixels.toLocaleString("en-US")}`;
    const pct =
      entry.status === "missing-base" || entry.status === "missing-head"
        ? "—"
        : formatPct(entry.diffPct);
    const status = formatStatus(entry);
    lines.push(`| ${view} | ${dims} | ${pixels} | ${pct} | ${status} |`);
  }

  return `${lines.join("\n")}\n`;
}

async function loadPlaywright() {
  const overridePath = process.env.PLAYWRIGHT_PATH;
  if (overridePath) {
    return import(pathToFileURL(resolve(overridePath)).href);
  }
  return import("playwright");
}

/**
 * Capture canonical screenshots of a built `preview.html` using Playwright Chromium.
 */
export async function capturePreviews({
  htmlPath,
  outDir,
  targets = CANONICAL_CAPTURES,
  playwrightModule,
}) {
  const pw = playwrightModule ?? (await loadPlaywright());
  const fileUrl = pathToFileURL(resolve(htmlPath)).href;
  await mkdir(outDir, { recursive: true });

  const browser = await pw.chromium.launch();
  try {
    for (const target of targets) {
      const context = await browser.newContext({
        viewport: target.viewport,
        deviceScaleFactor: 1,
      });
      try {
        const page = await context.newPage();
        await page.goto(`${fileUrl}${target.query}`, { waitUntil: "load" });
        await page.waitForSelector("#dial svg");
        await page.evaluate(
          () =>
            Promise.resolve(document.fonts?.ready).then(
              () =>
                new Promise((resolveFrame) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolveFrame))
                )
            )
        );
        await page.screenshot({
          path: join(outDir, `${target.id}.png`),
          fullPage: false,
        });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

async function tryReadFile(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Compare PNGs in `baseDir` and `headDir`, write `<id>.diff.png` into `outDir`,
 * and emit the Markdown summary report.
 */
export async function compareDirectories({
  baseDir,
  headDir,
  outDir,
  summaryPath,
  prNumber,
  targets = CANONICAL_CAPTURES,
}) {
  await mkdir(outDir, { recursive: true });

  const byId = new Map(targets.map((target) => [target.id, target]));
  const [baseFiles, headFiles] = await Promise.all([
    readdir(baseDir).catch(() => []),
    readdir(headDir).catch(() => []),
  ]);

  const orderedIds = [...targets.map((target) => target.id)];
  for (const file of [...baseFiles, ...headFiles].sort()) {
    if (!file.endsWith(".png")) continue;
    const id = file.slice(0, -4);
    if (!byId.has(id)) {
      byId.set(id, { id, label: `\`${id}\`` });
      orderedIds.push(id);
    }
  }

  const results = [];
  for (const id of orderedIds) {
    const target = byId.get(id);
    const [baseBuf, headBuf] = await Promise.all([
      tryReadFile(join(baseDir, `${id}.png`)),
      tryReadFile(join(headDir, `${id}.png`)),
    ]);

    if (!baseBuf && !headBuf) continue;
    if (!baseBuf) {
      results.push({ id, label: target?.label, status: "missing-base" });
      continue;
    }
    if (!headBuf) {
      results.push({ id, label: target?.label, status: "missing-head" });
      continue;
    }

    const diff = comparePngBuffers(baseBuf, headBuf);
    await writeFile(join(outDir, `${id}.diff.png`), diff.diffPng);
    results.push({
      id,
      label: target?.label,
      status: diff.dimensionMismatch
        ? "size-mismatch"
        : diff.diffPixels === 0
          ? "unchanged"
          : "changed",
      ...diff,
    });
  }

  const markdown = formatDiffSummary(results, { prNumber });
  const destination = summaryPath ?? process.env.GITHUB_STEP_SUMMARY;
  if (destination) {
    await writeFile(destination, markdown, { encoding: "utf8", flag: "a" });
  }

  return { results, markdown };
}

export function parseCliArgs(argv) {
  const args = { mode: null, targets: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--capture") {
      args.mode = "capture";
    } else if (arg === "--compare") {
      args.mode = "compare";
    } else if (arg === "--html") {
      args.htmlPath = argv[++i];
    } else if (arg === "--out") {
      args.outDir = argv[++i];
    } else if (arg === "--base") {
      args.baseDir = argv[++i];
    } else if (arg === "--head") {
      args.headDir = argv[++i];
    } else if (arg === "--summary") {
      args.summaryPath = argv[++i];
    } else if (arg === "--pr") {
      args.prNumber = argv[++i];
    } else if (arg === "--targets") {
      args.targets = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.mode === "capture") {
    if (!args.htmlPath || !args.outDir) {
      throw new Error("--capture requires --html <path> and --out <dir>");
    }
    const targets = args.targets
      ? CANONICAL_CAPTURES.filter((t) => args.targets.includes(t.id))
      : CANONICAL_CAPTURES;
    await capturePreviews({ htmlPath: args.htmlPath, outDir: args.outDir, targets });
    console.log(`Captured ${targets.length} preview screenshots to ${args.outDir}`);
    return;
  }

  if (args.mode === "compare") {
    if (!args.baseDir || !args.headDir || !args.outDir) {
      throw new Error("--compare requires --base <dir>, --head <dir>, and --out <dir>");
    }
    const { markdown } = await compareDirectories({
      baseDir: args.baseDir,
      headDir: args.headDir,
      outDir: args.outDir,
      summaryPath: args.summaryPath,
      prNumber: args.prNumber,
    });
    process.stdout.write(markdown);
    return;
  }

  throw new Error("Specify --capture or --compare");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
