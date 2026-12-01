import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import {
  agyApiError,
  agyConversationAgent,
  agyPermissionArgs,
  agyPromptLine,
  buildAgySpawnArgs,
  createAgyStreamHandler,
  formatAgyUsage,
  isAgyAgentRejection,
  isAgyDenialNotice,
  isAgyPermissionModeAllowed,
  parseAgyModels,
  parseAgyStream,
  parseCliCapabilities,
  resetAgyAgentRejection,
} from "../src/backends/antigravity.js";
import type { CliCapabilities, PermissionMode, StreamCallbacks } from "../src/backends/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "fixtures", "agy-1.5.18");

const FULL_CAPS: CliCapabilities = {
  version: "1.5.18",
  flags: new Set(["--agent", "--model", "--mode", "--conversation"]),
  agentDefinitions: true,
};

function makeCallbacks() {
  const events = {
    texts: [] as string[],
    previews: [] as string[],
    thoughts: [] as string[],
    tools: [] as Array<{ tool: string; input: unknown; id: string }>,
    toolResults: [] as Array<{ id: string; content: string }>,
    denials: [] as unknown[],
    apiErrors: [] as unknown[],
    usages: [] as unknown[],
    errors: [] as string[],
  };
  const cb: StreamCallbacks = {
    onText: (d) => events.texts.push(d),
    onTextPreview: (b) => events.previews.push(b),
    onThought: (d) => events.thoughts.push(d),
    onToolCall: (tool, input, id) => events.tools.push({ tool, input, id }),
    onToolResult: (id, content) => events.toolResults.push({ id, content }),
    onApiError: (err) => events.apiErrors.push(err),
    onPermissionDenied: (denials) => events.denials.push(...denials),
    onUsage: (u) => events.usages.push(u),
    onDone: vi.fn(),
    onError: (e) => events.errors.push(e),
  };
  return { cb, events };
}

function replayFixture(file: string, cb: StreamCallbacks, expectedMode?: PermissionMode) {
  const handler = createAgyStreamHandler(cb, expectedMode);
  const raw = readFileSync(join(FIXTURES_DIR, file), "utf8");
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim()) handler.handle(JSON.parse(line) as Record<string, unknown>);
  }
  return handler.finish();
}

describe("agyPermissionArgs & agyConversationAgent", () => {
  it("maps readonly, standard, and full modes", () => {
    expect(agyPermissionArgs("readonly")).toEqual(["--mode", "plan"]);
    expect(agyPermissionArgs("standard")).toEqual(["--mode", "accept-edits"]);
    expect(agyPermissionArgs("full")).toEqual(["--dangerously-skip-permissions"]);
  });

  it("uses gomac-tourguide for readonly/standard and omits agent for full", () => {
    resetAgyAgentRejection();
    expect(agyConversationAgent("readonly", FULL_CAPS)).toBe("gomac-tourguide");
    expect(agyConversationAgent("standard", FULL_CAPS)).toBe("gomac-tourguide");
    expect(agyConversationAgent("full", FULL_CAPS)).toBeUndefined();
  });
});

describe("buildAgySpawnArgs", () => {
  it("includes --agent on turn 1 and omits it on resumed turns", () => {
    const turn1 = buildAgySpawnArgs({
      permissionMode: "standard",
      agent: "gomac-tourguide",
      model: "gemini-4-neon-medium",
      capabilities: FULL_CAPS,
    });
    expect(turn1).toEqual([
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--agent",
      "gomac-tourguide",
      "--mode",
      "accept-edits",
      "--model",
      "gemini-4-neon-medium",
    ]);

    const resumed = buildAgySpawnArgs({
      resumeSessionId: "conv-123",
      permissionMode: "full",
      agent: "gomac-tourguide",
      model: "gemini-4-neon-medium",
      capabilities: FULL_CAPS,
    });
    expect(resumed).toEqual([
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--dangerously-skip-permissions",
      "--model",
      "gemini-4-neon-medium",
      "--conversation",
      "conv-123",
    ]);
  });
});

describe("recorded agy 1.5.18 fixtures", () => {
  it("formats NDJSON stdin prompt line and parses models", () => {
    expect(agyPromptLine("What river is this?")).toBe(
      '{"event":"user","message":{"role":"user","content":"What river is this?"}}\n',
    );
    const models = parseAgyModels(
      "Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-neon-xhigh\tGemini 4 Neon (XHigh)\n",
    );
    expect(models).toHaveLength(2);
    expect(parseCliCapabilities("Usage: agy --agent <name> --mode <m>", "1.5.18").version).toBe("1.5.18");
  });

  it("replays recorded normal-turn.jsonl", () => {
    const { cb, events } = makeCallbacks();
    const res = replayFixture("normal-turn.jsonl", cb);
    expect(res.clean).toBe(true);
    expect(res.sessionId).toBeTruthy();
    expect(events.texts.join("")).toContain("OK");
    expect(events.usages.length).toBeGreaterThanOrEqual(1);
  });

  it("replays recorded tool-call.jsonl", () => {
    const { cb, events } = makeCallbacks();
    const res = replayFixture("tool-call.jsonl", cb);
    expect(res.clean).toBe(true);
    expect(events.tools.length).toBeGreaterThanOrEqual(1);
    expect(events.tools[0]?.tool).toBe("run_command");
    expect(events.toolResults[0]?.content).toContain("hi");
  });

  it("replays recorded invalid-model-error.jsonl", () => {
    const { cb, events } = makeCallbacks();
    const res = replayFixture("invalid-model-error.jsonl", cb);
    expect(res.clean).toBe(false);
    expect(events.apiErrors).toHaveLength(1);
    expect((events.apiErrors[0] as { errorCode: string }).errorCode).toBe("agy_invalid_model");
  });

  it("replays synthetic-denial.jsonl (synthetic fixture)", () => {
    resetAgyAgentRejection();
    const { cb, events } = makeCallbacks();
    const res = replayFixture("synthetic-denial.jsonl", cb);
    expect(res.clean).toBe(false);
    expect(res.sessionId).toBeUndefined();
    expect(events.denials).toEqual([{ tool: "run_command", input: { CommandLine: "ls" } }]);
    expect(events.apiErrors).toHaveLength(1);
  });

  it("rejects raw always-proceed fixtures in readonly/standard and fails closed on missing permission_mode", () => {
    for (const file of ["normal-turn.jsonl", "tool-call.jsonl"] as const) {
      for (const mode of ["readonly", "standard"] as const) {
        const { cb, events } = makeCallbacks();
        const res = replayFixture(file, cb, mode);
        expect(res.clean).toBe(false);
        expect(res.permissionMismatch).toBe(true);
        expect(events.errors[0]).toContain("Permission mode mismatch");
      }
      const fullRes = replayFixture(file, makeCallbacks().cb, "full");
      expect(fullRes.clean).toBe(true);
      expect(fullRes.permissionMismatch).toBe(false);
    }

    // Matching case: request-review passes in readonly and standard.
    expect(isAgyPermissionModeAllowed("readonly", "request-review")).toBe(true);
    expect(isAgyPermissionModeAllowed("standard", "request-review")).toBe(true);
    // Missing init.permission_mode fails closed in every mode.
    expect(isAgyPermissionModeAllowed("readonly", undefined)).toBe(false);
    expect(isAgyPermissionModeAllowed("standard", undefined)).toBe(false);
    expect(isAgyPermissionModeAllowed("full", undefined)).toBe(false);
  });

  it("surfaces downstream callback exceptions in parseAgyStream instead of swallowing them", () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const proc = new EventEmitter() as unknown as ChildProcess;
    (proc as unknown as { stdout: PassThrough; stderr: PassThrough }).stdout = stdout;
    (proc as unknown as { stdout: PassThrough; stderr: PassThrough }).stderr = stderr;

    const errors: string[] = [];
    let doneCalled = false;

    parseAgyStream(proc, {
      onText: () => {
        throw new Error("downstream boom");
      },
      onToolCall: vi.fn(),
      onPermissionDenied: vi.fn(),
      onUsage: vi.fn(),
      onError: (e) => errors.push(e),
      onDone: () => {
        doneCalled = true;
      },
    });

    stdout.write("non-json line ignored\n");
    stdout.write(
      `${JSON.stringify({
        event: "step_update",
        step_update: { step_index: 0, step_type: "agent_response", state: "DONE", text_delta: "hi" },
      })}\n`,
    );
    stdout.end();
    proc.emit("close", 0);

    expect(errors).toContain("downstream boom");
    expect(doneCalled).toBe(true);
  });

  it("classifies denial notices, agent rejections, and auth failures", () => {
    expect(isAgyDenialNotice('a tool required the "command" permission that headless mode cannot prompt for')).toBe(true);
    expect(isAgyAgentRejection('unknown agent "gomac-tourguide"')).toBe(true);
    expect(agyApiError("error: Not logged in").errorCode).toBe("agy_auth");
  });

  it("formats agy --print /usage JSON buckets and rejects error responses", () => {
    const out = formatAgyUsage(
      JSON.stringify({
        status: "SUCCESS",
        command: {
          data: {
            groups: [
              {
                name: "Gemini 3",
                buckets: [
                  {
                    name: "5h Remaining",
                    remaining_fraction: 0.85,
                    reset_time: "2026-12-01T18:00:00Z",
                  },
                ],
              },
              {
                name: "Claude and GPT models",
                buckets: [
                  {
                    name: "5h Remaining",
                    remaining_fraction: 1,
                    reset_time: "1970-01-01T00:00:00Z",
                  },
                ],
              },
            ],
          },
        },
      }),
      (iso) => iso,
    );
    expect(out).toBe(
      "Gemini 3\n  5h Remaining: 85%, resets 2026-12-01T18:00:00Z\nClaude and GPT models\n  5h Remaining: 100%",
    );

    expect(() =>
      formatAgyUsage(JSON.stringify({ status: "ERROR", error: "Not logged in" })),
    ).toThrow("Not logged in");
  });
});
