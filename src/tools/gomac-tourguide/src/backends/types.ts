/**
 * Layer A harness types for driving the Antigravity CLI (`agy`).
 */

export type PermissionMode = "readonly" | "standard" | "full";

export interface PermissionDenial {
  tool: string;
  input: unknown;
}

export interface TokenUsage {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

export type ApiErrorCode =
  | "agy_auth"
  | "agy_invalid_model"
  | "agy_agent_rejected"
  | "agy_error";

export interface ApiError {
  status: number | null;
  message: string;
  errorCode: ApiErrorCode;
  raw: string;
}

export interface CliCapabilities {
  version: string | null;
  flags: ReadonlySet<string>;
  effortLevels: readonly string[];
  agentDefinitions: boolean;
}

export const UNKNOWN_CAPABILITIES: CliCapabilities = {
  version: null,
  flags: new Set(),
  effortLevels: [],
  agentDefinitions: false,
};

export interface ModelOption {
  id: string;
  displayName: string;
  description: string;
  effortLevels?: string[];
}

export interface StreamCallbacks {
  onText: (delta: string) => void;
  onTextPreview?: (blockText: string) => void;
  onThought?: (delta: string) => void;
  onRawLine?: (line: string) => void;
  onToolCall: (tool: string, input: unknown, toolUseId: string) => void;
  onToolResult?: (toolUseId: string, content: string) => void;
  onApiError?: (err: ApiError) => void;
  onPermissionDenied: (denials: PermissionDenial[]) => void;
  onUsage: (usage: TokenUsage) => void;
  onDone: (sessionId?: string, clean?: boolean) => void;
  onError: (err: string) => void;
}

export interface TurnOptions {
  binaryPath: string;
  prompt: string;
  cwd: string;
  env: Record<string, string>;
  resumeSessionId?: string;
  permissionMode?: PermissionMode;
  model?: string;
  effort?: string;
  capabilities?: CliCapabilities;
  agent?: string;
}
