/**
 * Antigravity CLI (`agy`) backend for `gomac-tourguide` (Linux-only).
 */
import { execSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { logError, logWarn } from "../utils/logger.js";
import { AGY_MAIN_AGENT, agyAgentPath, agyAgentsDir } from "./agyAgents.js";
import { killProcess, launchCli, runCli, runCliCapture } from "./process.js";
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

export function parseCliCapabilities(
  helpText: string,
  versionText = "",
): CliCapabilities {
  const flags = new Set<string>();
  for (const match of helpText.matchAll(/--[a-z0-9-]+/gi)) {
    flags.add(match[0].toLowerCase());
  }
  const versionMatch = versionText.match(/(\d+\.\d+\.\d+)/);
  return {
    version: versionMatch?.[1] ?? (versionText.trim() || null),
    flags,
    agentDefinitions: false,
  };
}

export function hasFlag(caps: CliCapabilities, flag: string): boolean {
  return caps.flags.has(flag.toLowerCase());
}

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
    "resumeSessionId" | "permissionMode" | "model" | "capabilities" | "agent"
  >,
): string[] {
  const args = ["--input-format", "stream-json", "--output-format", "stream-json"];

  if (opts.agent && !opts.resumeSessionId) {
    args.push("--agent", opts.agent);
  }

  args.push(...agyPermissionArgs(opts.permissionMode ?? "standard"));

  if (opts.model) args.push("--model", opts.model);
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
    const first = execSync("which agy", { encoding: "utf8" }).trim().split(/\r?\n/)[0]?.trim();
    if (first && existsSync(first)) return first;
  } catch {
    // Fall back to known Linux install locations.
  }

  const home = os.homedir();
  const candidates = [
    join(home, ".local", "bin", "agy"),
    "/usr/local/bin/agy",
    "/usr/bin/agy",
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Read-only check at runtime: verify the deploy-time agent definition exists
 * without writing into `~/.gemini/config/agents/` from the service process.
 */
export function withAgyAgentDefinitions(
  caps: CliCapabilities,
  agentsDir: string = agyAgentsDir(),
): CliCapabilities {
  if (!hasFlag(caps, "--agent")) return caps;
  const present = existsSync(agyAgentPath(agentsDir, AGY_MAIN_AGENT));
  if (!present) {
    logWarn("agy", "Agent definition missing (run deploy-time sync:agent)", agyAgentPath(agentsDir));
  }
  return { ...caps, agentDefinitions: present };
}

const PROBE_TIMEOUT_MS = 10_000;

export async function probeAgyCapabilities(
  binaryPath: string,
  env: Record<string, string>,
  cwd: string,
  agentsDir?: string,
): Promise<CliCapabilities> {
  try {
    const versionText = await runCli(binaryPath, ["--version"], cwd, env, PROBE_TIMEOUT_MS);
    const help = await runCliCapture(binaryPath, ["--help"], cwd, env, PROBE_TIMEOUT_MS);
    const parsed = parseCliCapabilities(help.stdout + help.stderr, versionText);
    return withAgyAgentDefinitions(parsed, agentsDir);
  } catch (e) {
    logWarn("agy", "Capability probe failed", e instanceof Error ? e.message : String(e));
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
  const models = parseAgyModels(raw);
  if (!models.length) {
    throw new Error("The Antigravity CLI listed no models.");
  }
  return models;
}

const USAGE_TIMEOUT_MS = 30_000;

/**
 * Plain-text report from `agy --print /usage` JSON (ported from BojuBot).
 */
export function formatAgyUsage(
  json: string,
  formatTime: (iso: string) => string = (iso) => new Date(iso).toLocaleString(),
): string {
  const parsed = JSON.parse(json) as Record<string, unknown>;
  if (parsed["status"] !== "SUCCESS") {
    throw new Error(
      typeof parsed["error"] === "string" && parsed["error"]
        ? parsed["error"]
        : "The Antigravity CLI returned no usage information.",
    );
  }
  const data = (parsed["command"] as Record<string, unknown> | undefined)?.["data"] as
    | Record<string, unknown>
    | undefined;
  const groups = (data?.["groups"] ?? []) as Array<Record<string, unknown>>;
  const lines: string[] = [];
  for (const g of groups) {
    lines.push(firstString("Models", g["name"]));
    for (const b of (g["buckets"] ?? []) as Array<Record<string, unknown>>) {
      const name = firstString("Limit", b["name"], b["window"]);
      const left = /remaining/i.test(name) ? "" : " left";
      const pct =
        typeof b["remaining_fraction"] === "number"
          ? `${Math.round(b["remaining_fraction"] * 100)}%${left}`
          : "unknown";
      const rawReset = typeof b["reset_time"] === "string" ? b["reset_time"] : "";
      const resetMs = rawReset ? Date.parse(rawReset) : NaN;
      // Unused buckets (e.g. Claude/GPT on Gemini-only plans) return the Unix epoch (1970-01-01).
      const reset =
        Number.isFinite(resetMs) && resetMs > 0 ? `, resets ${formatTime(rawReset)}` : "";
      lines.push(`  ${name}: ${pct}${reset}`);
    }
  }
  if (!lines.length) {
    const text = typeof parsed["response"] === "string" ? parsed["response"].trim() : "";
    if (!text) throw new Error("The Antigravity CLI returned no usage information.");
    return text;
  }
  return lines.join("\n");
}

export async function fetchAgyPlanUsage(
  binaryPath: string,
  env: Record<string, string>,
  cwd: string,
): Promise<string> {
  const out = await runCli(
    binaryPath,
    ["--output-format", "json", "--print", "/usage"],
    cwd,
    env,
    USAGE_TIMEOUT_MS,
  );
  // Keep raw ISO timestamps so the browser formats reset times in the user's local timezone.
  return formatAgyUsage(out, (iso) => iso);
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

/**
 * Fail-closed check on `init.permission_mode` reported by `agy`.
 * Refuses `"always-proceed"` in any mode other than `full`, and refuses missing/empty values.
 */
export function isAgyPermissionModeAllowed(
  requested: PermissionMode,
  reported: unknown,
): boolean {
  if (typeof reported !== "string" || !reported) return false;
  switch (requested) {
    case "full":
      return (
        reported === "always-proceed" ||
        reported === "request-review" ||
        reported === "accept-edits"
      );
    case "readonly":
      return reported === "request-review" || reported === "plan";
    case "standard":
      return reported === "request-review" || reported === "accept-edits";
  }
}

export function createAgyStreamHandler(
  cb: StreamCallbacks,
  expectedPermissionMode?: PermissionMode,
  onMismatch?: () => void,
) {
  let sessionId: string | undefined;
  let clean = false;
  let errorReported = false;
  let resultSeen = false;
  let rejected = false;
  let permissionMismatch = false;

  const stepText = new Map<number, string>();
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
      if (delta) cb.onThought?.(delta);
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
      if (permissionMismatch) return;
      switch (msg["event"]) {
        case "init": {
          if (expectedPermissionMode) {
            const initObj = (msg["init"] ?? {}) as Record<string, unknown>;
            const reported = initObj["permission_mode"];
            if (!isAgyPermissionModeAllowed(expectedPermissionMode, reported)) {
              permissionMismatch = true;
              clean = false;
              errorReported = true;
              const detail = {
                requested: expectedPermissionMode,
                reported: typeof reported === "string" ? reported : null,
              };
              logError("agy", "Permission mode mismatch — killing turn", detail);
              cb.onError(
                `Permission mode mismatch: requested ${expectedPermissionMode}, agy reported ${String(reported ?? "missing")}`,
              );
              onMismatch?.();
            }
          }
          break;
        }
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
      permissionMismatch: boolean;
    } {
      return {
        sessionId: rejected || permissionMismatch ? undefined : sessionId,
        clean: permissionMismatch ? false : clean,
        errorReported,
        resultSeen,
        permissionMismatch,
      };
    },
  };
}

export function parseAgyStream(
  proc: ChildProcess,
  cb: StreamCallbacks,
  expectedPermissionMode?: PermissionMode,
): void {
  let killedForMismatch = false;
  const handler = createAgyStreamHandler(cb, expectedPermissionMode, () => {
    if (killedForMismatch) return;
    killedForMismatch = true;
    killProcess(proc, "SIGTERM");
    setTimeout(() => killProcess(proc, "SIGKILL"), 1_000);
  });
  let buffer = "";
  let heldError = "";

  const processLine = (line: string) => {
    if (!line.trim()) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return; // Ignore non-JSON stdout lines.
    }
    try {
      handler.handle(parsed);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logError("agy", "Stream handler error", msg);
      cb.onError(msg);
    }
  };

  proc.stdout?.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      processLine(line);
    }
  });

  proc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    if (isAgyDenialNotice(text)) return;
    if (/^\s*error:/i.test(text) || heldError) {
      heldError += text;
      return;
    }
    logWarn("agy", "stderr", text.trim());
    cb.onError(text);
  });

  proc.on("close", () => {
    if (buffer.trim()) {
      processLine(buffer);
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
  try {
    const proc = launchCli(opts.binaryPath, args, opts.cwd, opts.env);
    if (!proc.stdin) {
      throw new Error("The Antigravity CLI started with no stdin pipe — cannot send prompt.");
    }
    proc.stdin.write(agyPromptLine(opts.prompt), "utf8");
    proc.stdin.end();
    return proc;
  } catch (e) {
    logError("agy", "Failed to spawn agy", e instanceof Error ? e.message : String(e));
    throw e;
  }
}
