/**
 * Scans `*.md` and `<name>/SKILL.md` skills with BojuBot-style YAML frontmatter
 * and safely renders `{{param}}` placeholders.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export interface SkillParam {
  id: string;
  type: "input" | "textarea";
  label: string;
  required?: boolean;
  placeholder?: string;
}

export interface SkillDef {
  filePath: string;
  name: string;
  body: string;
  category: string;
  description?: string;
  autorun: boolean;
  params?: SkillParam[];
}

export function scanSkillFolder(folder: string): Array<{ filePath: string; name: string }> {
  if (!existsSync(folder)) return [];
  const entries: Array<{ filePath: string; name: string }> = [];
  try {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        entries.push({
          filePath: join(folder, entry.name),
          name: entry.name.replace(/\.md$/, ""),
        });
      } else if (entry.isDirectory()) {
        const skillMd = join(folder, entry.name, "SKILL.md");
        if (existsSync(skillMd)) {
          entries.push({ filePath: skillMd, name: entry.name });
        }
      }
    }
  } catch {
    // Folder unreadable.
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export function parseSkillFile(filePath: string, name: string): SkillDef {
  const raw = readFileSync(filePath, "utf8");
  let body = raw.trim();
  let category = "Exploration";
  let description: string | undefined;
  let params: SkillParam[] | undefined;
  let autorun = false;

  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch && fmMatch[1] !== undefined && fmMatch[2] !== undefined) {
    body = fmMatch[2].trim();
    try {
      const fm = parseYaml(fmMatch[1]) as Record<string, unknown> | null;
      if (fm && typeof fm === "object") {
        if (typeof fm["category"] === "string") category = fm["category"];
        if (typeof fm["description"] === "string") description = fm["description"];
        if (fm["autorun"] === true) autorun = true;
        if (Array.isArray(fm["params"])) {
          params = fm["params"] as SkillParam[];
        }
      }
    } catch {
      // Malformed frontmatter; keep defaults.
    }
  }

  return { filePath, name, body, category, description, autorun, params };
}

export function loadSkills(folder: string): SkillDef[] {
  return scanSkillFolder(folder).flatMap(({ filePath, name }) => {
    try {
      return [parseSkillFile(filePath, name)];
    } catch {
      return [];
    }
  });
}

/**
 * Strip any leading `@@<TAG>` directive prefix from user-supplied param values
 * so parameter input cannot inject UI-bridge directives.
 */
export function escapeSkillParamValue(value: string, directiveTag = "GOMAC"): string {
  const escapedTag = directiveTag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^\\s*@@${escapedTag}\\b`, "gi");
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(pattern, `[${directiveTag}]`))
    .join(" ")
    .trim();
}

export function renderSkillPrompt(
  skill: SkillDef,
  values: Record<string, string> = {},
  directiveTag = "GOMAC",
): string {
  for (const param of skill.params ?? []) {
    if (param.required && !(values[param.id] ?? "").trim()) {
      throw new Error(`Missing required skill parameter: ${param.label || param.id}`);
    }
  }

  return skill.body.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    const raw = values[key] ?? "";
    return escapeSkillParamValue(raw, directiveTag);
  });
}
