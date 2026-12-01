/**
 * Stream-time extractor for `@@GOMAC {...}` UI-bridge actions and inject queries.
 */
import { logWarn } from "../utils/logger.js";

export const GOMAC_PREFIX = "@@GOMAC ";

export interface GomacAction {
  action: string;
  [key: string]: unknown;
}

export interface GomacQuery {
  query: string;
  mode?: string;
  [key: string]: unknown;
}

export interface ExtractResult {
  clean: string;
  actions: GomacAction[];
  queries: GomacQuery[];
}

export interface ExtractOptions {
  logMalformed?: boolean;
  prefix?: string;
}

export function extractGomacDirectives(
  text: string,
  options?: ExtractOptions,
): ExtractResult {
  const actions: GomacAction[] = [];
  const queries: GomacQuery[] = [];
  const kept: string[] = [];
  const logMalformed = options?.logMalformed !== false;
  const prefix = options?.prefix ?? GOMAC_PREFIX;

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(prefix)) {
      const jsonPart = line.slice(prefix.length).trim();
      try {
        const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
        if (typeof parsed["action"] === "string") {
          actions.push(parsed as GomacAction);
        } else if (typeof parsed["query"] === "string") {
          queries.push(parsed as GomacQuery);
        }
      } catch {
        if (logMalformed) {
          logWarn("bridge", "Malformed @@GOMAC line", line.slice(0, 120));
        }
      }
    } else {
      kept.push(line);
    }
  }

  return { clean: kept.join("\n"), actions, queries };
}
