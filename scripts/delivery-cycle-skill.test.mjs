import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const AGENTS_DIR = join(ROOT, ".agents");
const SKILL_PATH = join(AGENTS_DIR, "skills", "delivery-cycle", "SKILL.md");

function listFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...listFiles(full));
    else results.push(full);
  }
  return results;
}

function readUtf8Lf(path) {
  const text = readFileSync(path, "utf8");
  expect(text.includes("\r"), `${relative(ROOT, path)} must use LF line endings`).toBe(false);
  return text;
}

describe("workspace .agents layout and delivery-cycle skill", () => {
  it("replaces legacy .claude/ with .agents/ and keeps CLAUDE.md pointing to AGENTS.md", () => {
    expect(existsSync(join(ROOT, ".claude"))).toBe(false);
    expect(existsSync(join(ROOT, "AGENTS.md"))).toBe(true);

    const agentsDoc = readUtf8Lf(join(ROOT, "AGENTS.md"));
    const claudeShim = readUtf8Lf(join(ROOT, "CLAUDE.md"));
    expect(agentsDoc).toContain(".agents/skills/delivery-cycle/SKILL.md");
    expect(claudeShim).toMatch(/AGENTS\.md/);
  });

  it("declares valid YAML frontmatter and all five delivery-cycle stages", () => {
    const skill = readUtf8Lf(SKILL_PATH);
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(skill);

    expect(fm, "SKILL.md must begin with YAML frontmatter").not.toBeNull();
    expect(fm[1]).toMatch(/^name:\s*delivery-cycle$/m);
    expect(fm[1]).toMatch(/^description:\s*\S/m);

    for (const heading of [
      "## Stage 0 — Sync & Backlog Triage",
      "## Stage 1 — Interactive Decision Unblocking (Human Gate)",
      "## Stage 2 — Tiered Parallel Execution",
      "## Stage 3 — Serialized 4-Lens PR Review (`/pr-review-4lens`)",
      "## Stage 4 — Sequential Merge, Reclaim & Loop",
    ]) {
      expect(skill).toContain(heading);
    }

    // Core safety and quality invariants that prevent regressions from earlier routines.
    expect(skill).toContain("local_swarm_status");
    expect(skill).toContain("Never merge without explicit owner authorization");
    expect(skill).toContain("build/preview.html");
    expect(skill).toContain("build/Code.gs");
    expect(skill).toContain("done — shipped in #<PR>");
  });

  it("uses pure LF line endings across all tracked files under .agents/", () => {
    const files = listFiles(AGENTS_DIR);
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      readUtf8Lf(file);
    }
  });
});
