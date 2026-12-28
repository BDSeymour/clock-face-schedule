import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

import { checkArchivedBrainstorms, checkArchivedPlans, checkPlans } from "./plan-status.mjs";

export const PLANS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "docs", "plans");
export const ARCHIVE_PLANS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "docs",
  "archive",
  "plans",
);
export const ARCHIVE_BRAINSTORMS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "docs",
  "archive",
  "brainstorms",
);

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
  const plans = await readPlans();

  if (plans.length === 0) {
    console.error(`No plan documents found in ${PLANS_DIR}`);
    process.exitCode = 1;
    return;
  }

  const stale = checkPlans(plans);

  for (const { name, problems } of stale) {
    for (const problem of problems) console.error(`docs/plans/${name} ${problem}`);
  }

  const [archivedPlans, archivedBrainstorms] = await Promise.all([
    readArchivedPlans(),
    readArchivedBrainstorms(),
  ]);

  const badArchivedPlans = checkArchivedPlans(archivedPlans);
  for (const { name, problems } of badArchivedPlans) {
    for (const problem of problems) {
      console.error(`docs/archive/plans/${name} ${problem}`);
    }
  }

  const badArchivedBrainstorms = checkArchivedBrainstorms(archivedBrainstorms);
  for (const { name, problems } of badArchivedBrainstorms) {
    for (const problem of problems) {
      console.error(`docs/archive/brainstorms/${name} ${problem}`);
    }
  }

  const failures = stale.length + badArchivedPlans.length + badArchivedBrainstorms.length;

  // The verdict goes to stdout so it can be captured; the problems stay on stderr with it.
  const verdict =
    failures === 0
      ? `${plans.length} plans checked, all three headers present and every status still true ` +
        "after its merge."
      : // Not "a header edit": a plan can fail on its filename alone, and the fix is a rename.
        `${failures} of ${plans.length + archivedPlans.length + archivedBrainstorms.length} ` +
        "documents need an edit.";

  if (failures === 0) console.log(verdict);
  else console.error(verdict);

  process.exitCode = failures === 0 ? 0 : 1;
}

// Importable by the spec without running the report.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
