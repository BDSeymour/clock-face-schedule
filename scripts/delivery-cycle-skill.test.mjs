import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const AGENTS_DIR = join(ROOT, ".agents");
const WORKTREES_DIR = join(AGENTS_DIR, "worktrees");
const SKILL_PATH = join(AGENTS_DIR, "skills", "delivery-cycle", "SKILL.md");

function listTrackedAgentFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = join(dir, entry.name);
    if (full === WORKTREES_DIR) continue;
    if (entry.isDirectory()) results.push(...listTrackedAgentFiles(full));
    else if (entry.isFile()) results.push(full);
  }
  return results;
}

function readUtf8Lf(path) {
  const text = readFileSync(path, "utf8");
  const label = relative(ROOT, path);
  expect(text.startsWith("\uFEFF"), `${label} must not start with a UTF-8 BOM`).toBe(false);
  expect(text.includes("\r"), `${label} must use LF line endings`).toBe(false);
  return text;
}

describe("workspace .agents layout and delivery-cycle skill", () => {
  it("migrates legacy .claude/ files to .agents/ and keeps CLAUDE.md pointing to AGENTS.md", () => {
    // Allow an ignored local `.claude/worktrees/` dir on dev machines while forbidding legacy docs.
    expect(existsSync(join(ROOT, ".claude", "commands"))).toBe(false);
    expect(existsSync(join(ROOT, ".claude", "routine-prompt.md"))).toBe(false);
    expect(existsSync(join(ROOT, "AGENTS.md"))).toBe(true);

    const agentsDoc = readUtf8Lf(join(ROOT, "AGENTS.md"));
    const claudeShim = readUtf8Lf(join(ROOT, "CLAUDE.md"));
    const gitignore = readUtf8Lf(join(ROOT, ".gitignore"));
    expect(agentsDoc).toContain(".agents/skills/delivery-cycle/SKILL.md");
    expect(claudeShim).toMatch(/AGENTS\.md/);
    expect(gitignore).toContain(".agents/worktrees/");
    expect(gitignore).toContain(".claude/worktrees/");
  });

  it("declares valid YAML frontmatter and all five delivery-cycle stages", () => {
    const skill = readUtf8Lf(SKILL_PATH);
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(skill);

    expect(fm, "SKILL.md must begin with YAML frontmatter").not.toBeNull();
    expect(fm[1]).toMatch(/^name:\s*delivery-cycle$/m);
    expect(fm[1]).toMatch(/^description:[ \t]*(?:>-?\n[ \t]+\S|\S)/m);

    const stageHeadings = skill.match(/^## Stage [0-4]\b/gm) ?? [];
    expect(stageHeadings).toEqual([
      "## Stage 0",
      "## Stage 1",
      "## Stage 2",
      "## Stage 3",
      "## Stage 4",
    ]);

    // Core safety and quality invariants that prevent regressions from earlier routines.
    expect(skill).toContain("local_swarm_status");
    expect(skill).toContain("Never merge without explicit owner");
    expect(skill).toContain("--no-verify");
    expect(skill).toContain("build/preview.html");
    expect(skill).toContain("build/Code.gs");
    expect(skill).toContain("done — shipped in #<PR>");
  });

  it("uses pure LF line endings (no BOM) across .agents/ excluding worktrees/", () => {
    const files = listTrackedAgentFiles(AGENTS_DIR);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      readUtf8Lf(file);
    }
  });
});
