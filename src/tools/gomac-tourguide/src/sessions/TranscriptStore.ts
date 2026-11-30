/**
 * File-backed continuous transcript & conversation state store.
 * Compensates for `agy`'s private SQLite store (`readableHistory: false`).
 *
 * SECURITY: `permissionMode` is NEVER stored on disk (kept in server memory only
 * by `SessionCoordinator`) so a workspace-writable turn cannot tamper with
 * `current.json` to escalate permissions.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { PermissionMode, TokenUsage } from "../backends/types.js";

export interface StoredToolCall {
  id: string;
  tool: string;
  input: unknown;
  output?: string;
}

export interface StoredLookupStep {
  query: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface TranscriptTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  aborted?: boolean;
  thought?: string;
  toolCalls?: StoredToolCall[];
  lookups?: StoredLookupStep[];
  bridgeActions?: Array<Record<string, unknown>>;
  usage?: TokenUsage;
}

export interface CurrentSessionMeta {
  agyConversationId?: string;
  model?: string;
  updatedAt: string;
}

/**
 * Full access never persists across restarts or context resets (BojuBot pattern).
 */
export function settlePermissionMode(mode?: PermissionMode): PermissionMode {
  if (mode === "readonly") return "readonly";
  return "standard";
}

export class TranscriptStore {
  private readonly sessionsDir: string;
  private readonly metaPath: string;
  private readonly transcriptPath: string;
  private readonly archivedDir: string;

  constructor(workspaceDir: string) {
    this.sessionsDir = join(workspaceDir, "sessions");
    this.metaPath = join(this.sessionsDir, "current.json");
    this.transcriptPath = join(this.sessionsDir, "transcript.jsonl");
    this.archivedDir = join(this.sessionsDir, "archived");
    mkdirSync(this.sessionsDir, { recursive: true });
  }

  getMeta(): CurrentSessionMeta {
    if (!existsSync(this.metaPath)) {
      return { updatedAt: new Date().toISOString() };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.metaPath, "utf8")) as Partial<CurrentSessionMeta>;
      return {
        agyConversationId: parsed.agyConversationId,
        model: parsed.model,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    } catch {
      return { updatedAt: new Date().toISOString() };
    }
  }

  updateMeta(patch: Partial<CurrentSessionMeta>): CurrentSessionMeta {
    const next: CurrentSessionMeta = {
      ...this.getMeta(),
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    writeFileSync(this.metaPath, JSON.stringify(next, null, 2), "utf8");
    return next;
  }

  getTurns(): TranscriptTurn[] {
    if (!existsSync(this.transcriptPath)) return [];
    const raw = readFileSync(this.transcriptPath, "utf8");
    const turns: TranscriptTurn[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        turns.push(JSON.parse(line) as TranscriptTurn);
      } catch {
        // Skip malformed trailing line.
      }
    }
    return turns;
  }

  appendTurn(turn: TranscriptTurn): void {
    appendFileSync(this.transcriptPath, `${JSON.stringify(turn)}\n`, "utf8");
  }

  /**
   * Archive the current transcript and clear `agyConversationId`.
   */
  reset(): CurrentSessionMeta {
    if (existsSync(this.transcriptPath)) {
      mkdirSync(this.archivedDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      renameSync(this.transcriptPath, join(this.archivedDir, `transcript-${stamp}.jsonl`));
    }
    const current = this.getMeta();
    const next: CurrentSessionMeta = {
      model: current.model,
      updatedAt: new Date().toISOString(),
    };
    writeFileSync(this.metaPath, JSON.stringify(next, null, 2), "utf8");
    return next;
  }
}
