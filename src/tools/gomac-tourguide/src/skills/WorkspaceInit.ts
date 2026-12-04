/**
 * Initializes `/var/lib/gomac-tourguide` workspace directories and syncs
 * repo-bundled starter skills using a SHA-256 `.manifest.json` so unmodified
 * skills update cleanly while local edits are preserved.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const DEFAULT_INSTRUCTIONS = `# GOMAC Tour Guide Instructions

- Keep answers concise, practical, and tailored for mobile reading while travelling.
- Use live GPS coordinates from [GOMAC LIVE CONTEXT] automatically without asking the user where they are.
- For geographic features in view (rivers, peaks, landmarks), use \`@@GOMAC {"query":"map-lookup",...,"mode":"inject"}\` before answering.
- For live telemetry on the MQTT broker (battery, solar, tanks, Starlink, weather, etc.), use \`@@GOMAC {"query":"mqtt-snapshot","mode":"inject"}\` to list available topic prefixes, or pass \`"prefix":"..."\` / \`"pattern":"..."\` to read cached values.
- When recommending a specific spot, emit \`@@GOMAC {"action":"show-map-pin",...}\` or \`@@GOMAC {"action":"show-place-card",...}\` when helpful.
`;

type SkillManifest = Record<string, string>;

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function readManifest(path: string): SkillManifest {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as SkillManifest;
  } catch {
    return {};
  }
}

export interface WorkspaceInitResult {
  createdInstructions: boolean;
  syncedSkills: string[];
  skippedModifiedSkills: string[];
}

export function initWorkspace(
  workspaceDir: string,
  bundledSkillsDir?: string,
): WorkspaceInitResult {
  const notesDir = join(workspaceDir, "notes");
  const skillsDir = join(workspaceDir, "skills");
  const sessionsDir = join(workspaceDir, "sessions");

  mkdirSync(notesDir, { recursive: true });
  mkdirSync(skillsDir, { recursive: true });
  mkdirSync(sessionsDir, { recursive: true });

  let createdInstructions = false;
  const instructionsPath = join(workspaceDir, "INSTRUCTIONS.md");
  if (!existsSync(instructionsPath)) {
    writeFileSync(instructionsPath, DEFAULT_INSTRUCTIONS, "utf8");
    createdInstructions = true;
  }

  const syncedSkills: string[] = [];
  const skippedModifiedSkills: string[] = [];

  if (bundledSkillsDir && existsSync(bundledSkillsDir)) {
    const manifestPath = join(skillsDir, ".manifest.json");
    const manifest = readManifest(manifestPath);

    const bundledEntries: Array<{ key: string; srcPath: string; dstPath: string }> = [];
    for (const entry of readdirSync(bundledSkillsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        bundledEntries.push({
          key: entry.name,
          srcPath: join(bundledSkillsDir, entry.name),
          dstPath: join(skillsDir, entry.name),
        });
      } else if (entry.isDirectory()) {
        const srcSkillMd = join(bundledSkillsDir, entry.name, "SKILL.md");
        if (existsSync(srcSkillMd)) {
          bundledEntries.push({
            key: `${entry.name}/SKILL.md`,
            srcPath: srcSkillMd,
            dstPath: join(skillsDir, entry.name, "SKILL.md"),
          });
        }
      }
    }

    for (const { key, srcPath, dstPath } of bundledEntries) {
      const bundledContent = readFileSync(srcPath, "utf8");
      const bundledHash = sha256(bundledContent);

      if (!existsSync(dstPath)) {
        mkdirSync(join(dstPath, ".."), { recursive: true });
        writeFileSync(dstPath, bundledContent, "utf8");
        manifest[key] = bundledHash;
        syncedSkills.push(key);
        continue;
      }

      const localContent = readFileSync(dstPath, "utf8");
      const localHash = sha256(localContent);
      const recordedHash = manifest[key];

      if (recordedHash && localHash === recordedHash && bundledHash !== localHash) {
        writeFileSync(dstPath, bundledContent, "utf8");
        manifest[key] = bundledHash;
        syncedSkills.push(key);
      } else if (!recordedHash || localHash !== recordedHash) {
        skippedModifiedSkills.push(key);
      }
    }

    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  }

  return { createdInstructions, syncedSkills, skippedModifiedSkills };
}
