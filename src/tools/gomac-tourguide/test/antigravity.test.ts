import { describe, expect, it, vi } from "vitest";
import {
  agyApiError,
  agyConversationAgent,
  agyPermissionArgs,
  agyPromptLine,
  buildAgySpawnArgs,
  collapseEffortVariants,
  createAgyStreamHandler,
  isAgyAgentRejection,
  isAgyDenialNotice,
  parseAgyModels,
  parseCliCapabilities,
  resetAgyAgentRejection,
  splitEffortVariant,
} from "../src/backends/antigravity.js";
import type { CliCapabilities, StreamCallbacks } from "../src/backends/types.js";

const FULL_CAPS: CliCapabilities = {
  version: "1.5.18",
  flags: new Set(["--agent", "--model", "--effort", "--mode", "--conversation"]),
  effortLevels: ["low", "medium", "high", "xhigh"],
  agentDefinitions: true,
};

function makeCallbacks() {
  const events = {
    texts: [] as string[],
    previews: [] as string[],
    thoughts: [] as string[],
    rawLines: [] as string[],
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
    onRawLine: (l) => events.rawLines.push(l),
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
      effort: "medium",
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
      "gemini-4-neon",
      "--effort",
      "medium",
    ]);

    const resumed = buildAgySpawnArgs({
      resumeSessionId: "conv-123",
      permissionMode: "full",
      agent: "gomac-tourguide",
      model: "gemini-4-neon",
      capabilities: FULL_CAPS,
    });
    expect(resumed).toEqual([
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--dangerously-skip-permissions",
      "--model",
      "gemini-4-neon",
      "--conversation",
      "conv-123",
    ]);
  });
});

describe("agyPromptLine & model parsing (agy 1.5.18 fixture)", () => {
  it("formats NDJSON stdin prompt line", () => {
    expect(agyPromptLine("What river is this?")).toBe(
      '{"event":"user","message":{"role":"user","content":"What river is this?"}}\n',
    );
  });

  it("parses and collapses agy 1.5.18 models output", () => {
    const fixture = [
      "Fetching available models...",
      "gemini-4-neon-high\tGemini 4 Neon (High)",
      "gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)",
      "gemini-4-neon-medium\tGemini 4 Neon (Medium)",
      "gemini-4-neon-low\tGemini 4 Neon (Low)",
      "gemini-4-carbon-medium\tGemini 4 Carbon (Medium)",
    ].join("\n");

    const parsed = parseAgyModels(fixture);
    expect(parsed).toHaveLength(5);
    expect(splitEffortVariant("gemini-4-neon-xhigh")).toEqual({
      base: "gemini-4-neon",
      effort: "xhigh",
    });

    const collapsed = collapseEffortVariants(parsed);
    expect(collapsed).toEqual([
      {
        id: "gemini-4-neon",
        displayName: "Gemini 4 Neon",
        description: "",
        effortLevels: ["low", "medium", "high", "xhigh"],
      },
      {
        id: "gemini-4-carbon",
        displayName: "Gemini 4 Carbon",
        description: "",
        effortLevels: ["medium"],
      },
    ]);
  });

  it("extracts version and flags from help/version output", () => {
    const caps = parseCliCapabilities(
      "Usage: agy --agent <name> --mode <m> --effort <e> (low,medium,high,xhigh)",
      "1.5.18",
    );
    expect(caps.version).toBe("1.5.18");
    expect(caps.flags.has("--agent")).toBe(true);
    expect(caps.effortLevels).toEqual(["low", "medium", "high", "xhigh"]);
  });
});

describe("createAgyStreamHandler (stream-json fixture)", () => {
  it("streams thoughts, tool calls, previews, final text, and usage", () => {
    const { cb, events } = makeCallbacks();
    const handler = createAgyStreamHandler(cb);

    handler.handle({ event: "init", conversation_id: "conv-abc" });
    handler.handle({
      event: "step_update",
      step_update: { step_index: 0, step_type: "thought", state: "ACTIVE", text_delta: "Checking GPS..." },
    });
    handler.handle({
      event: "step_update",
      step_update: {
        step_index: 1,
        step_type: "tool",
        state: "ACTIVE",
        tool_name: "search_web",
        tool_info: { parameters: { query: "Saint Lawrence River" } },
      },
    });
    handler.handle({
      event: "step_update",
      step_update: {
        step_index: 1,
        step_type: "tool",
        state: "DONE",
        tool_name: "search_web",
        tool_info: { output: "Found Saint Lawrence River" },
      },
    });
    handler.handle({
      event: "step_update",
      step_update: { step_index: 2, step_type: "agent_response", state: "ACTIVE", text_delta: "You are near " },
    });
    handler.handle({
      event: "step_update",
      step_update: {
        step_index: 2,
        step_type: "agent_response",
        state: "DONE",
        text_delta: "the Saint Lawrence River.",
        usage: { input_tokens: 100, cache_read_tokens: 20, output_tokens: 15 },
      },
    });
    handler.handle({
      event: "result",
      result: { status: "SUCCESS", conversation_id: "conv-abc" },
    });

    expect(events.thoughts).toEqual(["Checking GPS..."]);
    expect(events.tools).toEqual([
      { tool: "search_web", input: { query: "Saint Lawrence River" }, id: "conv-abc:1" },
    ]);
    expect(events.toolResults).toEqual([{ id: "conv-abc:1", content: "Found Saint Lawrence River" }]);
    expect(events.previews).toEqual(["You are near ", ""]);
    expect(events.texts).toEqual(["You are near the Saint Lawrence River."]);
    expect(events.usages).toEqual([{ inputTokens: 100, cacheReadTokens: 20, outputTokens: 15 }]);
    expect(handler.finish()).toEqual({
      sessionId: "conv-abc",
      clean: true,
      errorReported: false,
      resultSeen: true,
    });
  });

  it("reports permission denials and agent rejections cleanly", () => {
    resetAgyAgentRejection();
    const { cb, events } = makeCallbacks();
    const handler = createAgyStreamHandler(cb);

    handler.handle({ event: "init", conversation_id: "conv-bad" });
    handler.handle({
      event: "step_update",
      step_update: {
        step_index: 0,
        step_type: "tool",
        state: "ERROR",
        tool_name: "run_command",
        tool_info: {
          parameters: { CommandLine: "ls" },
          error: { message: 'permission check failed for "command"' },
        },
      },
    });
    handler.handle({
      event: "result",
      result: { status: "ERROR", error: 'unknown agent "gomac-tourguide"' },
    });

    expect(events.denials).toEqual([{ tool: "run_command", input: { CommandLine: "ls" } }]);
    expect(events.apiErrors).toHaveLength(1);
    expect(isAgyAgentRejection('unknown agent "gomac-tourguide"')).toBe(true);
    expect(handler.finish().sessionId).toBeUndefined();
  });

  it("classifies denial notices and auth failures", () => {
    expect(isAgyDenialNotice('a tool required the "command" permission that headless mode cannot prompt for')).toBe(true);
    expect(agyApiError("error: Not logged in").errorCode).toBe("agy_auth");
  });
});
