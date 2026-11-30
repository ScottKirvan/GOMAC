/**
 * Antigravity CLI (`agy`) backend for `gomac-tourguide`.
 * Verified against `agy` 1.5.18 (`--input-format stream-json`, `--output-format stream-json`).
 */
import { execSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { AGY_MAIN_AGENT, syncAgyAgentDefinitions, type AgentProfileConfig } from "./agyAgents.js";
import { launchCli, runCli, runCliCapture } from "./process.js";
import {
  UNKNOWN_CAPABILITIES,
  type ApiError,
  type CliCapabilities,
  type ModelOption,
  type PermissionDenial,
  type PermissionMode,
  type StreamCallbacks,
  type TurnOptions,
} from "./types.js";

const EFFORT_ORDER = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

const LEVEL_NAMES: Record<string, string> = {
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Xhigh",
  max: "Max",
};

function effortRank(level: string): number {
  return (EFFORT_ORDER as readonly string[]).indexOf(level);
}

export function splitEffortVariant(
  id: string,
): { base: string; effort: string } | null {
  const match = /^(.+)-(minimal|low|medium|high|xhigh|max)$/.exec(id);
  if (!match?.[1] || !match[2]) return null;
  return { base: match[1], effort: match[2] };
}

export function collapseEffortVariants(models: ModelOption[]): ModelOption[] {
  const out: ModelOption[] = [];
  const byBase = new Map<string, ModelOption>();
  const plain = new Set<string>();

  for (const m of models) {
    const variant = splitEffortVariant(m.id);
    const suffix = variant ? ` (${LEVEL_NAMES[variant.effort] ?? variant.effort})` : "";
    if (!variant || !m.displayName.toLowerCase().endsWith(suffix.toLowerCase())) {
      if (!plain.has(m.id) && !byBase.has(m.id)) out.push({ ...m });
      plain.add(m.id);
      continue;
    }

    let entry = byBase.get(variant.base);
    if (!entry) {
      entry = {
        id: variant.base,
        displayName: m.displayName.slice(0, -suffix.length).trim() || variant.base,
        description: m.description,
        effortLevels: [],
      };
      byBase.set(variant.base, entry);
      out.push(entry);
    }

    const levels = entry.effortLevels ?? [];
    if (!levels.includes(variant.effort)) {
      levels.push(variant.effort);
      levels.sort((a, b) => effortRank(a) - effortRank(b));
      entry.effortLevels = levels;
    }
  }
  return out;
}

export function parseCliCapabilities(
  helpText: string,
  versionText = "",
): CliCapabilities {
  const flags = new Set<string>();
  for (const match of helpText.matchAll(/--[a-z0-9-]+/gi)) {
    flags.add(match[0].toLowerCase());
  }
  const effortLevels: string[] = [];
  const effortMatch = helpText.match(/--effort\b[^\n]*\(([^)]+)\)/i);
  if (effortMatch?.[1]) {
    for (const part of effortMatch[1].split(/[,|/]/)) {
      const level = part.trim().toLowerCase();
      if (level && !effortLevels.includes(level)) effortLevels.push(level);
    }
  }
  const versionMatch = versionText.match(/(\d+\.\d+\.\d+)/);
  return {
    version: versionMatch?.[1] ?? (versionText.trim() || null),
    flags,
    effortLevels,
    agentDefinitions: false,
  };
}

export function hasFlag(caps: CliCapabilities, flag: string): boolean {
  return caps.flags.has(flag.toLowerCase());
}

/**
 * Map PermissionMode to `agy` per-turn CLI flags.
 */
export function agyPermissionArgs(mode: PermissionMode): string[] {
  switch (mode) {
    case "full":
      return ["--dangerously-skip-permissions"];
    case "readonly":
      return ["--mode", "plan"];
    case "standard":
    default:
      return ["--mode", "accept-edits"];
  }
}

let agentsRejected = false;

export function resetAgyAgentRejection(): void {
  agentsRejected = false;
}

export function agyAgentsAvailable(caps: CliCapabilities): boolean {
  return !agentsRejected && caps.agentDefinitions && hasFlag(caps, "--agent");
}

export function isAgyAgentRejection(text: string): boolean {
  return /unknown agent "gomac-tourguide|not found in registry|failed to resolve components/i.test(
    text,
  );
}

/**
 * `readonly` and `standard` start as `gomac-tourguide`; `full` starts with no agent
 * so all `agy` tools remain available. Mid-session switches keep the same conversation
 * (BojuBot pattern).
 */
export function agyConversationAgent(
  mode: PermissionMode,
  caps: CliCapabilities,
): string | undefined {
  if (!agyAgentsAvailable(caps)) return undefined;
  if (mode === "full") return undefined;
  return AGY_MAIN_AGENT;
}

export function buildAgySpawnArgs(
  opts: Pick<
    TurnOptions,
    "resumeSessionId" | "permissionMode" | "model" | "effort" | "capabilities" | "agent"
  >,
): string[] {
  const caps = opts.capabilities ?? UNKNOWN_CAPABILITIES;
  const args = ["--input-format", "stream-json", "--output-format", "stream-json"];

  if (opts.agent && !opts.resumeSessionId) {
    args.push("--agent", opts.agent);
  }

  args.push(...agyPermissionArgs(opts.permissionMode ?? "standard"));

  const effort =
    opts.effort &&
    hasFlag(caps, "--effort") &&
    caps.effortLevels.includes(opts.effort)
      ? opts.effort
      : undefined;

  const model =
    effort && opts.model
      ? (splitEffortVariant(opts.model)?.base ?? opts.model)
      : opts.model;

  if (model) args.push("--model", model);
  if (effort) args.push("--effort", effort);
  if (opts.resumeSessionId) args.push("--conversation", opts.resumeSessionId);
  return args;
}

export function agyPromptLine(prompt: string): string {
  return `${JSON.stringify({ event: "user", message: { role: "user", content: prompt } })}\n`;
}

export function findAgyBinary(overridePath?: string): string | null {
  if (overridePath) {
    return existsSync(overridePath) ? overridePath : null;
  }

  try {
    const cmd = process.platform === "win32" ? "where agy" : "which agy";
    const first = execSync(cmd, { encoding: "utf8" }).trim().split(/\r?\n/)[0]?.trim();
    if (first && existsSync(first)) return first;
  } catch {
    // Fall back to known install locations.
  }

  const home = os.homedir();
  const candidates = [
    join(process.env["LOCALAPPDATA"] ?? join(home, "AppData", "Local"), "agy", "bin", "agy.exe"),
    join(home, ".local", "bin", "agy"),
    "/usr/local/bin/agy",
    "/usr/bin/agy",
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function withAgyAgentDefinitions(
  caps: CliCapabilities,
  install: () => unknown = () => syncAgyAgentDefinitions(),
): CliCapabilities {
  if (!hasFlag(caps, "--agent")) return caps;
  try {
    install();
    return { ...caps, agentDefinitions: true };
  } catch {
    return caps;
  }
}

const PROBE_TIMEOUT_MS = 10_000;

export async function probeAgyCapabilities(
  binaryPath: string,
  env: Record<string, string>,
  cwd: string,
  agentConfig?: AgentProfileConfig,
  agentsDir?: string,
): Promise<CliCapabilities> {
  try {
    const versionText = await runCli(binaryPath, ["--version"], cwd, env, PROBE_TIMEOUT_MS);
    const help = await runCliCapture(binaryPath, ["--help"], cwd, env, PROBE_TIMEOUT_MS);
    const parsed = parseCliCapabilities(help.stdout + help.stderr, versionText);
    return withAgyAgentDefinitions(parsed, () =>
      syncAgyAgentDefinitions(agentsDir, agentConfig),
    );
  } catch {
    return UNKNOWN_CAPABILITIES;
  }
}

export function parseAgyModels(text: string): ModelOption[] {
  const models: ModelOption[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const tab = raw.indexOf("\t");
    if (tab <= 0) continue;
    const id = raw.slice(0, tab).trim();
    const name = raw.slice(tab + 1).trim();
    if (!/^[\w.-]+$/.test(id)) continue;
    models.push({ id, displayName: name || id, description: "" });
  }
  return models;
}

const MODELS_TIMEOUT_MS = 20_000;

export async function listAgyModels(
  binaryPath: string,
  env: Record<string, string>,
  cwd: string,
): Promise<ModelOption[]> {
  const raw = await runCli(binaryPath, ["models"], cwd, env, MODELS_TIMEOUT_MS);
  const models = collapseEffortVariants(parseAgyModels(raw));
  if (!models.length) {
    throw new Error("The Antigravity CLI listed no models.");
  }
  return models;
}

const DENIED_PREFIX = "permission check failed";

export function isAgyDenialNotice(text: string): boolean {
  return /permission that headless mode cannot prompt for/.test(text);
}

export function isAgyAuthFailure(text: string): boolean {
  return /not logged in|authentication required|auth.*failed|unauthorized|invalid credentials|sign in/i.test(
    text,
  );
}

export function agyApiError(text: string): ApiError {
  const message = text.trim().replace(/^error:\s*/i, "");
  const errorCode = isAgyAuthFailure(message)
    ? "agy_auth"
    : /invalid model selection|not recognized as a known model/i.test(message)
      ? "agy_invalid_model"
      : isAgyAgentRejection(message)
        ? "agy_agent_rejected"
        : "agy_error";
  return { status: null, message, errorCode, raw: text };
}

function firstString(fallback: string, ...values: unknown[]): string {
  for (const v of values) {
    if (typeof v === "string" && v) return v;
  }
  return fallback;
}

function reportAgyError(cb: StreamCallbacks, text: string): void {
  const err = agyApiError(text);
  if (err.errorCode === "agy_agent_rejected") {
    agentsRejected = true;
  }
  if (cb.onApiError) cb.onApiError(err);
  else cb.onText(`Gemini error: ${err.message}`);
}

export function createAgyStreamHandler(cb: StreamCallbacks) {
  let sessionId: string | undefined;
  let clean = false;
  let errorReported = false;
  let resultSeen = false;
  let rejected = false;

  const stepText = new Map<number, string>();
  const thoughtText = new Map<number, string>();
  const startedTools = new Set<number>();
  const deniedTools: PermissionDenial[] = [];

  const toolId = (index: number) => `${sessionId ?? "agy"}:${index}`;

  const handleStep = (s: Record<string, unknown>) => {
    if (s["subagent_info"]) return;
    const index = s["step_index"] as number;
    const state = s["state"] as string;
    const stepType = s["step_type"] as string;

    if (stepType === "thought") {
      const delta = typeof s["text_delta"] === "string" ? s["text_delta"] : "";
      if (delta) {
        thoughtText.set(index, (thoughtText.get(index) ?? "") + delta);
        cb.onThought?.(delta);
      }
      if (state !== "ACTIVE") thoughtText.delete(index);
      return;
    }

    if (stepType === "agent_response") {
      const delta = typeof s["text_delta"] === "string" ? s["text_delta"] : "";
      const text = (stepText.get(index) ?? "") + delta;
      stepText.set(index, text);

      if (state === "ACTIVE") {
        if (text && cb.onTextPreview) cb.onTextPreview(text);
        return;
      }

      stepText.delete(index);
      cb.onTextPreview?.("");

      if (text.trim()) {
        cb.onRawLine?.(text);
        cb.onText(text);
      }

      const usage = s["usage"] as Record<string, number> | undefined;
      if (usage) {
        cb.onUsage({
          inputTokens: usage["input_tokens"] ?? 0,
          cacheReadTokens: usage["cache_read_tokens"] ?? 0,
          outputTokens: usage["output_tokens"] ?? 0,
        });
      }
      return;
    }

    if (stepType === "tool") {
      const info = (s["tool_info"] ?? {}) as Record<string, unknown>;
      const name = (s["tool_name"] ?? info["name"] ?? "tool") as string;
      if (!startedTools.has(index)) {
        startedTools.add(index);
        cb.onToolCall(name, info["parameters"], toolId(index));
      }
      if (state === "DONE") {
        cb.onToolResult?.(toolId(index), typeof info["output"] === "string" ? info["output"] : "");
      } else if (state === "ERROR") {
        const err = (info["error"] ?? {}) as Record<string, unknown>;
        const message = typeof err["message"] === "string" ? err["message"] : "Tool error";
        cb.onToolResult?.(toolId(index), message);
        if (message.startsWith(DENIED_PREFIX)) {
          deniedTools.push({ tool: name, input: info["parameters"] });
        }
      }
    }
  };

  return {
    handle(msg: Record<string, unknown>): void {
      if (typeof msg["conversation_id"] === "string" && msg["conversation_id"]) {
        sessionId = msg["conversation_id"];
      }
      switch (msg["event"]) {
        case "init":
          break;
        case "step_update":
          handleStep((msg["step_update"] ?? {}) as Record<string, unknown>);
          break;
        case "result": {
          const r = (msg["result"] ?? {}) as Record<string, unknown>;
          resultSeen = true;
          if (typeof r["conversation_id"] === "string" && r["conversation_id"]) {
            sessionId = r["conversation_id"];
          }
          clean = r["status"] === "SUCCESS";
          if (!clean && typeof r["error"] === "string" && r["error"].trim()) {
            reportAgyError(cb, r["error"]);
            errorReported = true;
            if (isAgyAgentRejection(r["error"])) rejected = true;
          }
          const denied = (r["denied_actions"] ?? []) as Array<Record<string, unknown>>;
          if (deniedTools.length) {
            cb.onPermissionDenied([...deniedTools]);
          } else if (denied.length) {
            cb.onPermissionDenied(
              denied.map((d) => ({
                tool: firstString("tool", d["display_name"], d["action"]),
                input: { action: d["action"] },
              })),
            );
          }
          break;
        }
      }
    },
    finish(): {
      sessionId: string | undefined;
      clean: boolean;
      errorReported: boolean;
      resultSeen: boolean;
    } {
      return { sessionId: rejected ? undefined : sessionId, clean, errorReported, resultSeen };
    },
  };
}

export function parseAgyStream(proc: ChildProcess, cb: StreamCallbacks): void {
  const handler = createAgyStreamHandler(cb);
  let buffer = "";
  let heldError = "";

  proc.stdout?.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        handler.handle(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON lines.
      }
    }
  });

  proc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    if (isAgyDenialNotice(text)) return;
    if (/^\s*error:/i.test(text) || heldError) {
      heldError += text;
      return;
    }
    cb.onError(text);
  });

  proc.on("close", () => {
    if (buffer.trim()) {
      try {
        handler.handle(JSON.parse(buffer) as Record<string, unknown>);
      } catch {
        // Ignore trailing non-JSON fragment.
      }
    }
    const { sessionId, clean, errorReported, resultSeen } = handler.finish();
    if (heldError.trim() && !errorReported) {
      if (resultSeen) cb.onError(heldError);
      else reportAgyError(cb, heldError);
    }
    cb.onDone(sessionId, clean);
  });
}

export function spawnAgy(opts: TurnOptions): ChildProcess {
  const args = buildAgySpawnArgs(opts);
  const proc = launchCli(opts.binaryPath, args, opts.cwd, opts.env);
  if (!proc.stdin) {
    throw new Error("The Antigravity CLI started with no stdin pipe — cannot send prompt.");
  }
  proc.stdin.write(agyPromptLine(opts.prompt), "utf8");
  proc.stdin.end();
  return proc;
}
