import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const STABLE_SEMVER = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function compareSemver(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * Compute the next incrementing alpha pre-release tag from existing git tags:
 * take the highest stable `vMAJOR.MINOR.PATCH` tag, bump PATCH by 1, and advance
 * the `-alpha.N` suffix past any existing alphas for that target version.
 *
 * Example: `["v9", "v10.0.0"]` -> `"v10.0.1-alpha.1"`.
 * With no stable semver tags at all, starts at `"v0.0.1-alpha.1"`.
 */
export function nextAlphaTag(tags) {
  const cleaned = [];
  let highestStable = [0, 0, 0];

  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) continue;
    cleaned.push(tag);

    const stable = STABLE_SEMVER.exec(tag);
    if (!stable) continue;

    const parsed = [Number(stable[1]), Number(stable[2]), Number(stable[3])];
    if (compareSemver(parsed, highestStable) > 0) {
      highestStable = parsed;
    }
  }

  const target = `${highestStable[0]}.${highestStable[1]}.${highestStable[2] + 1}`;
  const alphaPattern = new RegExp(`^v${target.replace(/\./g, "\\.")}-alpha\\.([1-9]\\d*)$`);

  let highestAlpha = 0;
  for (const tag of cleaned) {
    const match = alphaPattern.exec(tag);
    if (!match) continue;
    const n = Number(match[1]);
    if (n > highestAlpha) highestAlpha = n;
  }

  return `v${target}-alpha.${highestAlpha + 1}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = execFileSync("git", ["tag", "--list"], { encoding: "utf8" });
  process.stdout.write(`${nextAlphaTag(output.split(/\r?\n/))}\n`);
}
