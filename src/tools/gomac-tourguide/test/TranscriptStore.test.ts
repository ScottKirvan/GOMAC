import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { settlePermissionMode, TranscriptStore } from "../src/sessions/TranscriptStore.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("TranscriptStore", () => {
  it("persists continuous metadata and turns without ever writing permissionMode to disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-store-"));
    tempDirs.push(dir);

    const store1 = new TranscriptStore(dir);
    expect(store1.getTurns()).toEqual([]);

    store1.updateMeta({ agyConversationId: "conv-1", model: "gemini-4-neon" });
    store1.appendTurn({
      id: "u1",
      role: "user",
      content: "Where am I?",
      timestamp: "2026-11-30T10:00:00Z",
    });

    const rawMeta = readFileSync(join(dir, "sessions", "current.json"), "utf8");
    expect(rawMeta).not.toContain("permissionMode");

    const store2 = new TranscriptStore(dir);
    expect(store2.getMeta().agyConversationId).toBe("conv-1");
    expect(store2.getMeta().model).toBe("gemini-4-neon");
    expect(store2.getTurns()).toHaveLength(1);
  });

  it("archives the transcript and clears agyConversationId on reset, and settles full -> standard", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-store-reset-"));
    tempDirs.push(dir);

    expect(settlePermissionMode("full")).toBe("standard");
    expect(settlePermissionMode("readonly")).toBe("readonly");

    const store = new TranscriptStore(dir);
    store.updateMeta({ agyConversationId: "conv-old", model: "gemini-4-neon" });
    store.appendTurn({
      id: "u1",
      role: "user",
      content: "Hello",
      timestamp: "2026-11-30T10:00:00Z",
    });

    const nextMeta = store.reset();
    expect(nextMeta.agyConversationId).toBeUndefined();
    expect(nextMeta.model).toBe("gemini-4-neon");
    expect(store.getTurns()).toEqual([]);

    const archived = readdirSync(join(dir, "sessions", "archived"));
    expect(archived).toHaveLength(1);
  });
});
