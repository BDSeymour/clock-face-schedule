import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

import { checkArchivedBrainstorms, checkArchivedPlans, checkPlans } from "./plan-status.mjs";

const DOCS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "docs");
export const PLANS_DIR = join(DOCS_DIR, "plans");
export const ARCHIVE_PLANS_DIR = join(DOCS_DIR, "archive", "plans");
export const ARCHIVE_BRAINSTORMS_DIR = join(DOCS_DIR, "archive", "brainstorms");

/** Sorted, which the filename rule makes date order, so a report reads oldest-first. */
export async function readPlans(dir = PLANS_DIR) {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();

  return Promise.all(
    names.map(async (name) => ({ name, markdown: await readFile(join(dir, name), "utf8") })),
  );
}

/**
 * An archive directory that does not exist yet is the empty archive, not a failure — the guard
 * only has something to say once a document lands in one. `README.md`, where present, is this
 * module's own signpost rather than an archived document.
 */
async function readArchiveDir(dir) {
  let entries;

  try {
    entries = await readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  const names = entries.filter((name) => name.endsWith(".md") && name !== "README.md").sort();

  return Promise.all(
    names.map(async (name) => ({ name, markdown: await readFile(join(dir, name), "utf8") })),
  );
}

export async function readArchivedPlans(dir = ARCHIVE_PLANS_DIR) {
  return readArchiveDir(dir);
}

export async function readArchivedBrainstorms(dir = ARCHIVE_BRAINSTORMS_DIR) {
  return readArchiveDir(dir);
}

async function main() {
  const [plans, archivedPlans, archivedBrainstorms] = await Promise.all([
    readPlans(),
    readArchivedPlans(),
    readArchivedBrainstorms(),
  ]);

  if (plans.length === 0) {
    console.error(`No plan documents found in ${PLANS_DIR}`);
    process.exitCode = 1;
    return;
  }

  const groups = [
    ["docs/plans", checkPlans(plans)],
    ["docs/archive/plans", checkArchivedPlans(archivedPlans)],
    ["docs/archive/brainstorms", checkArchivedBrainstorms(archivedBrainstorms)],
  ];

  let failures = 0;
  for (const [prefix, bad] of groups) {
    failures += bad.length;
    for (const { name, problems } of bad) {
      for (const problem of problems) console.error(`${prefix}/${name} ${problem}`);
    }
  }

  const archivedCount = archivedPlans.length + archivedBrainstorms.length;
  const archivedNote = archivedCount > 0 ? ` (+ ${archivedCount} archived docs terminal)` : "";

  // The verdict goes to stdout so it can be captured; the problems stay on stderr with it.
  const verdict =
    failures === 0
      ? `${plans.length} plans checked, all three headers present and every status still true ` +
        `after its merge${archivedNote}.`
      : // Not "a header edit": a plan can fail on its filename alone, and the fix is a rename.
        `${failures} of ${plans.length + archivedCount} documents need an edit.`;

  if (failures === 0) console.log(verdict);
  else console.error(verdict);

  process.exitCode = failures === 0 ? 0 : 1;
}

// Importable by the spec without running the report.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
