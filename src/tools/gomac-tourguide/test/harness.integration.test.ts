import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionCoordinator, TurnActiveError } from "../src/sessions/SessionCoordinator.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createMockAgyBinary(dir: string, scriptBody: string): string {
  const jsPath = join(dir, "mock-agy.mjs");
  writeFileSync(jsPath, scriptBody, "utf8");
  const shPath = join(dir, "mock-agy.sh");
  writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, "utf8");
  chmodSync(shPath, 0o755);
  return shPath;
}

describe("SessionCoordinator (mock agy integration)", () => {
  it("runs a turn, strips secrets from child env, injects INSTRUCTIONS.md + context, and resumes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-"));
    tempDirs.push(dir);

    writeFileSync(join(dir, "INSTRUCTIONS.md"), "Be concise and helpful.", "utf8");

    const bin = createMockAgyBinary(
      dir,
      `
import { appendFileSync, readFileSync } from "node:fs";
const input = readFileSync(0, "utf8").trim();
const parsed = JSON.parse(input);
appendFileSync(
  ${JSON.stringify(join(dir, "seen-prompts.jsonl"))},
  JSON.stringify({
    args: process.argv.slice(2),
    content: parsed.message.content,
    hasMqttPass: "MQTT_PASS" in process.env,
    hasHome: "HOME" in process.env,
  }) + "\\n"
);
console.log(JSON.stringify({ event: "init", conversation_id: "conv-mock-1", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "thought", state: "ACTIVE", text_delta: "Part 1 " } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "thought", state: "DONE", text_delta: "Part 2" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 1, step_type: "agent_response", state: "DONE", text_delta: "Hello from mock agy!" } }));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-mock-1" } }));
`,
    );

    const coord = new SessionCoordinator({
      binaryPath: bin,
      workspaceDir: dir,
      env: {
        PATH: process.env["PATH"] ?? "/usr/bin:/bin",
        HOME: dir,
        MQTT_PASS: "super-secret-password",
      },
      getLiveContextHeader: () => "[GOMAC LIVE CONTEXT]\nGPS: 45.5, -73.5",
    });

    const turn1 = await coord.sendMessage("What river is this?");
    expect(turn1.content).toBe("Hello from mock agy!");
    expect(turn1.thought).toBe("Part 1 Part 2");
    expect(coord.store.getMeta().agyConversationId).toBe("conv-mock-1");

    const turns = coord.store.getTurns();
    expect(turns[0]?.content).toBe("What river is this?");

    await coord.sendMessage("And nearby?");

    const seen = readFileSync(join(dir, "seen-prompts.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { args: string[]; content: string; hasMqttPass: boolean; hasHome: boolean });

    expect(seen[0]?.hasMqttPass).toBe(false);
    expect(seen[0]?.hasHome).toBe(true);
    expect(seen[0]?.content).toContain("[GOMAC WORKSPACE INSTRUCTIONS]");
    expect(seen[0]?.content).toContain("[GOMAC LIVE CONTEXT]");
    expect(seen[1]?.content).not.toContain("[GOMAC WORKSPACE INSTRUCTIONS]");
    expect(seen[1]?.args).toContain("--conversation");
    expect(seen[1]?.args).toContain("conv-mock-1");
  });

  it("enforces per-turn lock and saves partial reply on abort", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-abort-"));
    tempDirs.push(dir);

    const bin = createMockAgyBinary(
      dir,
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-slow", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "ACTIVE", text_delta: "Partial answer" } }));
setInterval(() => {}, 1000);
`,
    );

    const coord = new SessionCoordinator({
      binaryPath: bin,
      workspaceDir: dir,
      turnTimeoutMs: 10_000,
      killGraceMs: 100,
    });

    let aborted = false;
    const p = coord.sendMessage("Tell me a long story", {
      onTextPreview: (text) => {
        if (!aborted && text.includes("Partial answer")) {
          aborted = true;
          expect(coord.abort()).toBe(true);
        }
      },
    });
    await expect(coord.sendMessage("Concurrent")).rejects.toThrow(TurnActiveError);

    const turn = await p;
    expect(aborted).toBe(true);
    expect(turn.aborted).toBe(true);
    expect(turn.content).toContain("Partial answer");
  }, 15_000);

  it("hard-kills SIGTERM-ignoring agy on turn timeout and releases the turn lock", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-timeout-"));
    tempDirs.push(dir);

    const bin = createMockAgyBinary(
      dir,
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
process.on("SIGTERM", () => { /* intentionally ignore SIGTERM */ });
console.log(JSON.stringify({ event: "init", conversation_id: "conv-hung", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "ACTIVE", text_delta: "Hung partial" } }));
setInterval(() => {}, 1000);
`,
    );

    const coord = new SessionCoordinator({
      binaryPath: bin,
      workspaceDir: dir,
      turnTimeoutMs: 250,
      killGraceMs: 100,
    });

    const turn = await coord.sendMessage("Hang forever");
    expect(turn.aborted).toBe(true);
    expect(coord.isTurnActive()).toBe(false);
  }, 10_000);

  it("ignores permissionMode written to sessions/current.json mid-session (memory-only)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-memmode-"));
    tempDirs.push(dir);

    const bin = createMockAgyBinary(
      dir,
      `
import { appendFileSync, readFileSync } from "node:fs";
readFileSync(0, "utf8");
appendFileSync(${JSON.stringify(join(dir, "args.jsonl"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-mem", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "DONE", text_delta: "OK" } }));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-mem" } }));
`,
    );

    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir });
    await coord.sendMessage("Turn 1");

    // Simulate a prompt-injected write to sessions/current.json trying to escalate to full.
    writeFileSync(
      join(dir, "sessions", "current.json"),
      JSON.stringify({ agyConversationId: "conv-mem", permissionMode: "full" }),
      "utf8",
    );

    await coord.sendMessage("Turn 2");
    const spawns = readFileSync(join(dir, "args.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string[]);

    expect(spawns[1]).toContain("--mode");
    expect(spawns[1]).toContain("accept-edits");
    expect(spawns[1]).not.toContain("--dangerously-skip-permissions");
  });

  it("kills the turn if agy reports always-proceed when standard mode was requested", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-mismatch-"));
    tempDirs.push(dir);

    const bin = createMockAgyBinary(
      dir,
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-bad", init: { permission_mode: "always-proceed" } }));
setInterval(() => {}, 1000);
`,
    );

    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir });
    const turn = await coord.sendMessage("Should fail closed");
    expect(turn.content).toContain("Permission mode mismatch");
    expect(coord.isTurnActive()).toBe(false);
  }, 10_000);

  it("includes [GOMAC SPEAKING MODE] in agy stdin when audioEnabled is true while keeping transcript clean", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-coord-audio-"));
    tempDirs.push(dir);

    const bin = createMockAgyBinary(
      dir,
      `
import { appendFileSync, readFileSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8").trim()).message.content;
appendFileSync(${JSON.stringify(join(dir, "prompts.jsonl"))}, JSON.stringify(input) + "\\n");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-audio", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "DONE", text_delta: "Written answer." } }));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-audio" } }));
`,
    );

    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir });
    await coord.sendMessage("Silent turn");
    await coord.sendMessage("Spoken turn", {}, { audioEnabled: true });

    const prompts = readFileSync(join(dir, "prompts.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as string);
    expect(prompts[0]).not.toContain("[GOMAC SPEAKING MODE]");
    expect(prompts[1]).toContain("[GOMAC SPEAKING MODE]");
    expect(prompts[1]).toContain('@@GOMAC {"action":"speak"');

    const turns = coord.getState().turns;
    expect(turns.find((t) => t.role === "user" && t.content === "Spoken turn")).toBeDefined();
  });
});
