import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SEMVER_OR_ALPHA = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.([1-9]\d*))?$/;

/**
 * Compute the next incrementing alpha pre-release tag from existing git tags:
 * take the highest stable `vMAJOR.MINOR.PATCH` tag, bump PATCH by 1, and advance
 * the `-alpha.N` suffix past any existing alphas for that target version.
 *
 * Example: `["v9", "v10.0.0"]` -> `"v10.0.1-alpha.1"`.
 * With no stable semver tags at all, starts at `"v0.0.1-alpha.1"`.
 */
export function nextAlphaTag(tags) {
  let highestStable = [0n, 0n, 0n];
  const maxAlphaByTarget = new Map();

  for (const raw of tags) {
    const match = SEMVER_OR_ALPHA.exec(raw.trim());
    if (!match) continue;

    if (match[4] === undefined) {
      const parsed = [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])];
      if (
        parsed[0] > highestStable[0] ||
        (parsed[0] === highestStable[0] && parsed[1] > highestStable[1]) ||
        (parsed[0] === highestStable[0] &&
          parsed[1] === highestStable[1] &&
          parsed[2] > highestStable[2])
      ) {
        highestStable = parsed;
      }
    } else {
      const key = `${match[1]}.${match[2]}.${match[3]}`;
      const alpha = BigInt(match[4]);
      if (alpha > (maxAlphaByTarget.get(key) ?? 0n)) {
        maxAlphaByTarget.set(key, alpha);
      }
    }
  }

  const target = `${highestStable[0]}.${highestStable[1]}.${highestStable[2] + 1n}`;
  const highestAlpha = maxAlphaByTarget.get(target) ?? 0n;
  return `v${target}-alpha.${highestAlpha + 1n}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = execFileSync("git", ["tag", "--list"], { encoding: "utf8" });
  process.stdout.write(`${nextAlphaTag(output.split(/\r?\n/))}\n`);
}
