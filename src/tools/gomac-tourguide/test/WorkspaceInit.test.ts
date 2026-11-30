import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initWorkspace } from "../src/skills/WorkspaceInit.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("WorkspaceInit", () => {
  it("seeds bundled skills and updates unmodified ones while preserving local edits", () => {
    const workspace = mkdtempSync(join(tmpdir(), "gomac-ws-"));
    const bundled = mkdtempSync(join(tmpdir(), "gomac-bundled-"));
    tempDirs.push(workspace, bundled);

    writeFileSync(join(bundled, "a.md"), "v1 a", "utf8");
    writeFileSync(join(bundled, "b.md"), "v1 b", "utf8");
    mkdirSync(join(bundled, "c-dir"), { recursive: true });
    writeFileSync(join(bundled, "c-dir", "SKILL.md"), "v1 c", "utf8");

    const r1 = initWorkspace(workspace, bundled);
    expect(r1.createdInstructions).toBe(true);
    expect(r1.syncedSkills).toEqual(["a.md", "b.md", "c-dir/SKILL.md"]);

    // User modifies b.md locally, while bundled updates both a.md and b.md.
    writeFileSync(join(workspace, "skills", "b.md"), "local custom b", "utf8");
    writeFileSync(join(bundled, "a.md"), "v2 a", "utf8");
    writeFileSync(join(bundled, "b.md"), "v2 b", "utf8");
    writeFileSync(join(bundled, "c-dir", "SKILL.md"), "v2 c", "utf8");

    const r2 = initWorkspace(workspace, bundled);
    expect(r2.createdInstructions).toBe(false);
    expect(r2.syncedSkills).toEqual(["a.md", "c-dir/SKILL.md"]);
    expect(r2.skippedModifiedSkills).toEqual(["b.md"]);
    expect(readFileSync(join(workspace, "skills", "a.md"), "utf8")).toBe("v2 a");
    expect(readFileSync(join(workspace, "skills", "b.md"), "utf8")).toBe("local custom b");
    expect(readFileSync(join(workspace, "skills", "c-dir", "SKILL.md"), "utf8")).toBe("v2 c");
  });
});
