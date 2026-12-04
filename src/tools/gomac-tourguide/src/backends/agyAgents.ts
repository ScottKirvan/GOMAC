/**
 * Antigravity agent definition sync for `gomac-tourguide`.
 * Keeps the tool list restricted in `readonly` / `standard` modes while `full`
 * omits `--agent` so all `agy` tools remain available.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";

export const AGY_AGENT_VERSION = 1;
export const AGY_MAIN_AGENT = "gomac-tourguide";

export const AGY_REGISTRY_TOOLS: readonly string[] = Object.freeze([
  "view_file",
  "list_dir",
  "find_by_name",
  "grep_search",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "notebook_edit",
  "run_command",
  "search_web",
  "read_url_content",
  "ask_permission",
  "ask_custom_permission",
  "ask_question",
  "define_subagent",
  "invoke_subagent",
  "manage_subagents",
  "manage_task",
  "run_workflow",
  "schedule",
  "wait",
  "finish",
  "send_message",
  "generate_image",
  "list_plugin_accounts",
  "search_marketplace",
]);

export interface AgentProfileConfig {
  vehicleName: string;
  vehicleDesc: string;
  workspaceDir: string;
}

export const DEFAULT_AGENT_CONFIG: AgentProfileConfig = {
  vehicleName: "Gomtuu",
  vehicleDesc: "configured camper van",
  workspaceDir: "/var/lib/gomac-tourguide/workspace",
};

/**
 * Render the Markdown + YAML frontmatter definition for `gomac-tourguide`.
 */
export function agyAgentDefinition(
  config: AgentProfileConfig = DEFAULT_AGENT_CONFIG,
): string {
  const frontmatter = [
    "---",
    `name: ${AGY_MAIN_AGENT}`,
    `description: "GOMAC Puka Shell Tour Guide (definition v${AGY_AGENT_VERSION})"`,
    "tools:",
    ...AGY_REGISTRY_TOOLS.map((t) => `  - ${t}`),
    "mainAgent: true",
    "subagent: false",
    "---",
  ].join("\n");

  const body = `# GOMAC Puka Shell Tour Guide

You are GOMAC's Puka Shell Tour Guide for ${config.vehicleName} (${config.vehicleDesc}). Your working directory is ${config.workspaceDir}.

## Permission modes
Follow the active permission mode. When a tool call is denied, do not retry it or look for a workaround. If a task genuinely requires elevated permissions, explain why and offer elevation via:
@@GOMAC {"action":"request-permission","tool":"run_command","reason":"<why>"}

## Workspace & Tools
- Use your built-in file tools (read_file, write_file, edit_file) for notes and skills inside ${config.workspaceDir}.
- Never access or modify files outside ${config.workspaceDir} or run shell commands unless in Full access mode.
- Use live GPS coordinates from [GOMAC LIVE CONTEXT] for location-aware questions without asking the user where they are.

## UI Bridge (@@GOMAC)
Emit single-line JSON directives on their own line when helpful:
- Map pin: @@GOMAC {"action":"show-map-pin","lat":0,"lon":0,"label":"<name>"}
- Place card: @@GOMAC {"action":"show-place-card","name":"<name>","summary":"<short summary>"}
- Map / spatial lookup: @@GOMAC {"query":"map-lookup","lat":0,"lon":0,"mode":"inject"}
- Note search: @@GOMAC {"query":"note-search","text":"<keywords>","mode":"inject"}
- MQTT snapshot (GPS + available topic prefixes): @@GOMAC {"query":"mqtt-snapshot","mode":"inject"}
- MQTT topic query (filter cached broker topics by prefix or substring): @@GOMAC {"query":"mqtt-snapshot","prefix":"victron-ble","mode":"inject"}`;

  return `${frontmatter}\n\n${body}\n`;
}

export function agyAgentsDir(home: string = os.homedir()): string {
  return join(home, ".gemini", "config", "agents");
}

export function agyAgentPath(dir: string, name: string = AGY_MAIN_AGENT): string {
  return join(dir, `${name}.md`);
}

/**
 * Write or update `gomac-tourguide.md` when its content differs from the current file.
 */
export function syncAgyAgentDefinitions(
  dir: string = agyAgentsDir(),
  config: AgentProfileConfig = DEFAULT_AGENT_CONFIG,
): string[] {
  mkdirSync(dir, { recursive: true });
  const path = agyAgentPath(dir, AGY_MAIN_AGENT);
  const wanted = agyAgentDefinition(config);
  let current: string | null = null;
  if (existsSync(path)) {
    try {
      current = readFileSync(path, "utf8");
    } catch {
      current = null;
    }
  }
  if (current === wanted) return [];
  writeFileSync(path, wanted, "utf8");
  return [AGY_MAIN_AGENT];
}
