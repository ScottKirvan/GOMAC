/**
 * Coordinates single-turn execution against `agy`, locking the continuous
 * conversation, keeping `permissionMode` strictly in server memory, enforcing
 * timeouts/abort (SIGTERM -> SIGKILL), allowlisting child env, and persisting
 * transcripts.
 */
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  agyConversationAgent,
  parseAgyStream,
  spawnAgy,
} from "../backends/antigravity.js";
import { killProcess } from "../backends/process.js";
import {
  UNKNOWN_CAPABILITIES,
  type ApiError,
  type CliCapabilities,
  type PermissionDenial,
  type PermissionMode,
  type StreamCallbacks,
  type TokenUsage,
} from "../backends/types.js";
import { logWarn } from "../utils/logger.js";
import {
  settlePermissionMode,
  TranscriptStore,
  type CurrentSessionMeta,
  type StoredToolCall,
  type TranscriptTurn,
} from "./TranscriptStore.js";

export class TurnActiveError extends Error {
  constructor() {
    super("A turn is already in progress.");
    this.name = "TurnActiveError";
  }
}

export interface TurnEventListener {
  onTurnStart?: (turnId: string) => void;
  onThoughtDelta?: (delta: string) => void;
  onTextPreview?: (blockText: string) => void;
  onTextDelta?: (delta: string) => void;
  onToolCall?: (tool: string, input: unknown, id: string) => void;
  onToolResult?: (id: string, content: string) => void;
  onPermissionDenied?: (denials: PermissionDenial[]) => void;
  onUsage?: (usage: TokenUsage) => void;
  onError?: (err: { errorCode?: string; message: string }) => void;
  onTurnDone?: (result: {
    turn: TranscriptTurn;
    agyConversationId?: string;
    clean: boolean;
  }) => void;
}

export interface CoordinatorOptions {
  binaryPath: string;
  workspaceDir: string;
  env?: Record<string, string>;
  capabilities?: CliCapabilities;
  turnTimeoutMs?: number;
  killGraceMs?: number;
  getLiveContextHeader?: () => string | null;
}

const DEFAULT_TURN_TIMEOUT_MS = 120_000;
const DEFAULT_KILL_GRACE_MS = 3_000;
const ALLOWED_ENV_KEYS = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "TERM",
  "TZ",
  "USER",
  "LOGNAME",
] as const;

export function buildAllowedAgyEnv(
  sourceEnv: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ALLOWED_ENV_KEYS) {
    const val = sourceEnv[key];
    if (typeof val === "string" && val.length > 0) {
      out[key] = val;
    }
  }
  return out;
}

interface TurnAccumulator {
  collectedText: string[];
  previewFallback: string;
  thoughtText: string;
  toolCalls: StoredToolCall[];
  finalUsage?: TokenUsage;
  lastError?: { errorCode?: string; message: string };
}

export class SessionCoordinator {
  readonly store: TranscriptStore;
  private readonly binaryPath: string;
  private readonly workspaceDir: string;
  private readonly env: Record<string, string>;
  private readonly capabilities: CliCapabilities;
  private readonly turnTimeoutMs: number;
  private readonly killGraceMs: number;
  private readonly getLiveContextHeader?: () => string | null;

  // Kept strictly in server memory so workspace file writes cannot escalate permissions.
  private permissionMode: PermissionMode = "standard";
  private activeProc: ChildProcess | null = null;
  private activeAbortFlag = false;
  private turnInFlight = false;

  constructor(opts: CoordinatorOptions) {
    this.binaryPath = opts.binaryPath;
    this.workspaceDir = opts.workspaceDir;
    this.env = buildAllowedAgyEnv(opts.env ?? process.env);
    this.capabilities = opts.capabilities ?? UNKNOWN_CAPABILITIES;
    this.turnTimeoutMs = opts.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;
    this.killGraceMs = opts.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    this.getLiveContextHeader = opts.getLiveContextHeader;
    this.store = new TranscriptStore(opts.workspaceDir);
  }

  isTurnActive(): boolean {
    return this.turnInFlight;
  }

  getState(): {
    meta: CurrentSessionMeta & { permissionMode: PermissionMode };
    turns: TranscriptTurn[];
    turnActive: boolean;
  } {
    return {
      meta: { ...this.store.getMeta(), permissionMode: this.permissionMode },
      turns: this.store.getTurns(),
      turnActive: this.turnInFlight,
    };
  }

  updateSettings(patch: {
    permissionMode?: PermissionMode;
    model?: string;
  }): CurrentSessionMeta & { permissionMode: PermissionMode } {
    if (patch.permissionMode) {
      this.permissionMode = patch.permissionMode;
    }
    const next = patch.model !== undefined
      ? this.store.updateMeta({ model: patch.model })
      : this.store.getMeta();
    return { ...next, permissionMode: this.permissionMode };
  }

  reset(): CurrentSessionMeta & { permissionMode: PermissionMode } {
    if (this.turnInFlight) {
      throw new TurnActiveError();
    }
    this.permissionMode = settlePermissionMode(this.permissionMode);
    const next = this.store.reset();
    return { ...next, permissionMode: this.permissionMode };
  }

  abort(): boolean {
    if (!this.turnInFlight || !this.activeProc) return false;
    this.activeAbortFlag = true;
    this.terminateProc(this.activeProc);
    return true;
  }

  private terminateProc(proc: ChildProcess): void {
    killProcess(proc, "SIGTERM");
    setTimeout(() => {
      if (this.activeProc === proc) {
        killProcess(proc, "SIGKILL");
      }
    }, this.killGraceMs);
  }

  async sendMessage(
    rawPrompt: string,
    listener: TurnEventListener = {},
  ): Promise<TranscriptTurn> {
    if (this.turnInFlight) {
      throw new TurnActiveError();
    }

    this.turnInFlight = true;
    this.activeAbortFlag = false;

    const meta = this.store.getMeta();
    const userTurn: TranscriptTurn = {
      id: randomUUID(),
      role: "user",
      content: rawPrompt,
      timestamp: new Date().toISOString(),
    };
    this.store.appendTurn(userTurn);

    const assistantTurnId = randomUUID();
    listener.onTurnStart?.(assistantTurnId);

    const promptForAgy = this.buildPromptForAgy(rawPrompt, !meta.agyConversationId);
    const mode = this.permissionMode;
    const agent = agyConversationAgent(mode, this.capabilities);
    const acc: TurnAccumulator = {
      collectedText: [],
      previewFallback: "",
      thoughtText: "",
      toolCalls: [],
    };

    try {
      const { sessionId, clean } = await this.runSingleAgyTurn(
        {
          binaryPath: this.binaryPath,
          prompt: promptForAgy,
          cwd: this.workspaceDir,
          env: this.env,
          resumeSessionId: meta.agyConversationId,
          permissionMode: mode,
          model: meta.model,
          capabilities: this.capabilities,
          agent,
        },
        this.buildStreamCallbacks(acc, listener),
      );

      if (sessionId) {
        this.store.updateMeta({ agyConversationId: sessionId });
      }

      const assistantTurn = this.buildAssistantTurn(assistantTurnId, acc);
      this.store.appendTurn(assistantTurn);
      listener.onTurnDone?.({
        turn: assistantTurn,
        agyConversationId: sessionId ?? meta.agyConversationId,
        clean: clean && !this.activeAbortFlag,
      });
      return assistantTurn;
    } finally {
      this.activeProc = null;
      this.turnInFlight = false;
      this.activeAbortFlag = false;
    }
  }

  private buildStreamCallbacks(
    acc: TurnAccumulator,
    listener: TurnEventListener,
  ): StreamCallbacks {
    return {
      onThought: (delta) => {
        acc.thoughtText += delta;
        listener.onThoughtDelta?.(delta);
      },
      onTextPreview: (blockText) => {
        if (blockText) acc.previewFallback = blockText;
        listener.onTextPreview?.(blockText);
      },
      onText: (delta) => {
        acc.previewFallback = "";
        acc.collectedText.push(delta);
        listener.onTextDelta?.(delta);
      },
      onToolCall: (tool, input, id) => {
        acc.toolCalls.push({ id, tool, input });
        listener.onToolCall?.(tool, input, id);
      },
      onToolResult: (id, content) => {
        const call = acc.toolCalls.find((c) => c.id === id);
        if (call) call.output = content;
        listener.onToolResult?.(id, content);
      },
      onPermissionDenied: (denials) => {
        listener.onPermissionDenied?.(denials);
      },
      onUsage: (usage) => {
        acc.finalUsage = usage;
        listener.onUsage?.(usage);
      },
      onApiError: (err: ApiError) => {
        acc.lastError = { errorCode: err.errorCode, message: err.message };
        listener.onError?.(acc.lastError);
      },
      onError: (err) => {
        acc.lastError = { message: err };
        listener.onError?.(acc.lastError);
      },
      onDone: () => {
        // Handled by runSingleAgyTurn promise resolution.
      },
    };
  }

  private buildAssistantTurn(id: string, acc: TurnAccumulator): TranscriptTurn {
    const content =
      acc.collectedText.join("") ||
      acc.previewFallback ||
      (acc.lastError ? `Error: ${acc.lastError.message}` : "");

    return {
      id,
      role: "assistant",
      content,
      timestamp: new Date().toISOString(),
      ...(this.activeAbortFlag ? { aborted: true } : {}),
      ...(acc.thoughtText ? { thought: acc.thoughtText } : {}),
      ...(acc.toolCalls.length ? { toolCalls: acc.toolCalls } : {}),
      ...(acc.finalUsage ? { usage: acc.finalUsage } : {}),
    };
  }

  private buildPromptForAgy(rawPrompt: string, isFirstTurn: boolean): string {
    const parts: string[] = [];
    if (isFirstTurn) {
      const instructionsPath = join(this.workspaceDir, "INSTRUCTIONS.md");
      if (existsSync(instructionsPath)) {
        try {
          const instructions = readFileSync(instructionsPath, "utf8").trim();
          if (instructions) {
            parts.push(`[GOMAC WORKSPACE INSTRUCTIONS]\n${instructions}`);
          }
        } catch {
          // Ignore unreadable instructions file.
        }
      }
    }
    const liveContext = this.getLiveContextHeader?.();
    if (liveContext) parts.push(liveContext);
    parts.push(rawPrompt);
    return parts.join("\n\n");
  }

  private runSingleAgyTurn(
    turnOpts: Parameters<typeof spawnAgy>[0],
    callbacks: Parameters<typeof parseAgyStream>[1],
  ): Promise<{ sessionId?: string; clean: boolean }> {
    return new Promise((resolve, reject) => {
      let proc: ChildProcess;
      try {
        proc = spawnAgy(turnOpts);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }

      this.activeProc = proc;
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        logWarn("coordinator", "Turn timed out, terminating agy", { timeoutMs: this.turnTimeoutMs });
        this.activeAbortFlag = true;
        this.terminateProc(proc);
      }, this.turnTimeoutMs);

      const wrapped: typeof callbacks = {
        ...callbacks,
        onDone: (sessionId, clean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (this.activeProc === proc) {
            this.activeProc = null;
          }
          callbacks.onDone(sessionId, clean);
          resolve({ sessionId, clean: Boolean(clean) });
        },
      };

      proc.on("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.activeProc === proc) {
          this.activeProc = null;
        }
        reject(err);
      });

      parseAgyStream(proc, wrapped, turnOpts.permissionMode);
    });
  }
}
