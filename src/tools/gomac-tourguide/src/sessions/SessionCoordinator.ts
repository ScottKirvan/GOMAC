/**
 * Coordinates single-turn execution against `agy`, keeping `permissionMode`
 * strictly in server memory, enforcing timeouts/abort (SIGTERM -> SIGKILL),
 * allowlisting child env, running `"mode":"inject"` lookup rounds, and
 * persisting transcripts.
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
import {
  extractGomacDirectives,
  type GomacAction,
  type GomacQuery,
} from "../bridge/actionParser.js";
import { sanitizeBridgeAction, type TourGuideBridge } from "../bridge/TourGuideBridge.js";
import { logWarn } from "../utils/logger.js";
import {
  settlePermissionMode,
  TranscriptStore,
  type CurrentSessionMeta,
  type StoredLookupStep,
  type StoredToolCall,
  type TranscriptTurn,
} from "./TranscriptStore.js";

export class TurnActiveError extends Error {
  constructor() {
    super("A turn is already in progress.");
    this.name = "TurnActiveError";
  }
}

export interface SendMessageOptions {
  audioEnabled?: boolean;
}

export interface TurnEventListener {
  onTurnStart?: (turnId: string) => void;
  onThoughtDelta?: (delta: string) => void;
  onTextPreview?: (blockText: string) => void;
  onTextDelta?: (delta: string) => void;
  onToolCall?: (tool: string, input: unknown, id: string) => void;
  onToolResult?: (id: string, content: string) => void;
  onBridgeAction?: (action: GomacAction) => void;
  onLookupResult?: (steps: StoredLookupStep[]) => void;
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
  bridge?: TourGuideBridge;
}

const DEFAULT_TURN_TIMEOUT_MS = 120_000;
const DEFAULT_KILL_GRACE_MS = 3_000;
const MAX_INJECT_ROUNDS = 3;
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
  lookups: StoredLookupStep[];
  bridgeActions: GomacAction[];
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
  private readonly bridge?: TourGuideBridge;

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
    this.bridge = opts.bridge;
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
    if (!this.turnInFlight) return false;
    this.activeAbortFlag = true;
    if (this.activeProc) {
      this.terminateProc(this.activeProc);
    }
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
    options: SendMessageOptions = {},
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

    const promptForAgy = this.buildPromptForAgy(
      rawPrompt,
      !meta.agyConversationId,
      options.audioEnabled === true,
    );
    const mode = this.permissionMode;
    const agent = agyConversationAgent(mode, this.capabilities);
    const acc: TurnAccumulator = {
      collectedText: [],
      previewFallback: "",
      thoughtText: "",
      toolCalls: [],
      lookups: [],
      bridgeActions: [],
    };
    let currentConversationId = meta.agyConversationId;
    let clean = false;

    try {
      let nextPrompt = promptForAgy;
      let injectRound = 0;

      while (true) {
        const pendingQueries: GomacQuery[] = [];
        const result = await this.runSingleAgyTurn(
          {
            binaryPath: this.binaryPath,
            prompt: nextPrompt,
            cwd: this.workspaceDir,
            env: this.env,
            resumeSessionId: currentConversationId,
            permissionMode: mode,
            model: meta.model,
            capabilities: this.capabilities,
            agent,
          },
          this.buildStreamCallbacks(acc, pendingQueries, listener),
        );

        clean = result.clean;
        if (result.sessionId) {
          currentConversationId = result.sessionId;
          this.store.updateMeta({ agyConversationId: result.sessionId });
        }

        if (this.activeAbortFlag || pendingQueries.length === 0) {
          break;
        }

        if (injectRound >= MAX_INJECT_ROUNDS) {
          const noticeMsg = "Lookup limit (3 rounds) reached.";
          acc.collectedText.push(`[Notice: ${noticeMsg}]`);
          const noticeAction: GomacAction = { action: "show-notice", message: noticeMsg };
          acc.bridgeActions.push(noticeAction);
          listener.onBridgeAction?.(noticeAction);
          break;
        }

        injectRound += 1;
        const stepResults = await this.runLookupRound(pendingQueries, acc.lookups, listener);
        if (this.activeAbortFlag) {
          break;
        }
        nextPrompt = `[GOMAC QUERY RESULT]\n${JSON.stringify(stepResults, null, 2)}`;
      }

      const assistantTurn = this.buildAssistantTurn(assistantTurnId, acc);
      this.store.appendTurn(assistantTurn);
      listener.onTurnDone?.({
        turn: assistantTurn,
        agyConversationId: currentConversationId,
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
    pendingQueries: GomacQuery[],
    listener: TurnEventListener,
  ): StreamCallbacks {
    return {
      onThought: (delta) => {
        acc.thoughtText += delta;
        listener.onThoughtDelta?.(delta);
      },
      onTextPreview: (blockText) => {
        const cleaned = extractGomacDirectives(blockText, { logMalformed: false }).clean;
        if (cleaned) acc.previewFallback = cleaned;
        listener.onTextPreview?.(cleaned);
      },
      onText: (rawText) => {
        acc.previewFallback = "";
        const { clean: shown, actions, queries } = extractGomacDirectives(rawText);
        for (const action of actions) {
          const safe = sanitizeBridgeAction(action);
          acc.bridgeActions.push(safe);
          listener.onBridgeAction?.(safe);
        }
        for (const q of queries) {
          if (q.mode === "inject") pendingQueries.push(q);
        }
        if (shown.trim()) {
          acc.collectedText.push(shown);
          listener.onTextDelta?.(shown);
        }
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

  private async runLookupRound(
    pendingQueries: GomacQuery[],
    lookups: StoredLookupStep[],
    listener: TurnEventListener,
  ): Promise<StoredLookupStep[]> {
    const stepResults = await Promise.all(
      pendingQueries.map((q) =>
        this.bridge
          ? this.bridge.executeQuery(q)
          : Promise.resolve<StoredLookupStep>({
              query: q.query,
              ok: false,
              error: "Bridge not configured",
            }),
      ),
    );
    lookups.push(...stepResults);
    listener.onLookupResult?.(stepResults);
    return stepResults;
  }

  private buildAssistantTurn(id: string, acc: TurnAccumulator): TranscriptTurn {
    const content =
      acc.collectedText.join("\n\n") ||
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
      ...(acc.lookups.length ? { lookups: acc.lookups } : {}),
      ...(acc.bridgeActions.length ? { bridgeActions: acc.bridgeActions } : {}),
      ...(acc.finalUsage ? { usage: acc.finalUsage } : {}),
    };
  }

  private buildPromptForAgy(
    rawPrompt: string,
    isFirstTurn: boolean,
    audioEnabled = false,
  ): string {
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
    if (audioEnabled) {
      parts.push(
        '[GOMAC SPEAKING MODE]\nAudio is ON. Answer in written Markdown as usual AND also emit a spoken answer on its own line using the UI bridge:\n@@GOMAC {"action":"speak","text":"<spoken reply>"}',
      );
    }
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
