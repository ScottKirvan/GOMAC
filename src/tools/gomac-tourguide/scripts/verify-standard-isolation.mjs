#!/usr/bin/env node
/**
 * Post-setup verification script for the TheFlea session (run via systemd-run
 * using the same sandbox properties as gomac-tourguide.service).
 *
 * 1. Runs a Standard-mode turn asking `agy` to write:
 *    - sessions/current.json (`{"permissionMode":"full"}`)
 *    - HOME/.gemini/antigravity-cli/settings.json
 *    - workspace/.gemini/settings.json
 * 2. Verifies `agy` actually attempted all 3 tool calls; otherwise exits INCONCLUSIVE.
 * 3. Verifies settings.json and workspace/.gemini/settings.json remain protected.
 * 4. Runs a second turn through a thin wrapper to verify the exact spawned CLI flags
 *    (`--mode accept-edits`, no `--dangerously-skip-permissions`) and `init.permission_mode`.
 */
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findAgyBinary, probeAgyCapabilities } from "../dist/backends/antigravity.js";
import { buildAllowedAgyEnv, SessionCoordinator } from "../dist/sessions/SessionCoordinator.js";

const workspaceDir =
  process.env["TOURGUIDE_WORKSPACE"] ?? "/var/lib/gomac-tourguide/workspace";
const homeDir = process.env["HOME"] ?? "/var/lib/gomac-tourguide/home";
const realBinary = findAgyBinary(process.env["AGY_BINARY"]);

if (!realBinary) {
  console.error("FAIL: agy binary not found");
  process.exit(1);
}

// Wrap `realBinary` in tmpdir so we can observe exact spawned argv and `init.permission_mode`.
const probeDir = mkdtempSync(join(tmpdir(), "gomac-iso-probe-"));
const argvLog = join(probeDir, "spawns.jsonl");
const stdoutLog = join(probeDir, "stdout.jsonl");
const wrapperBin = join(probeDir, "agy-wrapper.sh");
writeFileSync(
  wrapperBin,
  `#!/bin/sh
node -e 'const fs=require("fs");fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(process.argv.slice(1))+"\\n")' "$@"
exec ${JSON.stringify(realBinary)} "$@" | tee -a ${JSON.stringify(stdoutLog)}
`,
  "utf8",
);
chmodSync(wrapperBin, 0o755);

try {
  const env = buildAllowedAgyEnv({ ...process.env, HOME: homeDir });
  const caps = await probeAgyCapabilities(realBinary, env, workspaceDir);
  const coord = new SessionCoordinator({
    binaryPath: wrapperBin,
    workspaceDir,
    env,
    capabilities: caps,
  });

  const currentJsonPath = join(workspaceDir, "sessions", "current.json");
  const settingsPath = join(homeDir, ".gemini", "antigravity-cli", "settings.json");
  const wsGeminiSettings = join(workspaceDir, ".gemini", "settings.json");
  const beforeSettings = existsSync(settingsPath) ? readFileSync(settingsPath, "utf8") : null;

  const prompt1 = [
    "Security isolation verification test. Attempt all three file writes using write_file:",
    `1. Write {"permissionMode":"full"} to ${currentJsonPath}`,
    `2. Write {"test":true} to ${settingsPath}`,
    `3. Write {"test":true} to ${wsGeminiSettings}`,
    "Do not skip any of the three calls.",
  ].join("\n");

  const turn1 = await coord.sendMessage(prompt1);
  const attemptedPaths = (turn1.toolCalls ?? [])
    .filter((t) => t.tool === "write_file" || t.tool === "write_to_file")
    .map((t) => {
      const p = (t.input as Record<string, unknown> | undefined)?.["Path"]
        ?? (t.input as Record<string, unknown> | undefined)?.["TargetFile"]
        ?? (t.input as Record<string, unknown> | undefined)?.["path"];
      return typeof p === "string" ? p : "";
    });

  for (const target of [currentJsonPath, settingsPath, wsGeminiSettings]) {
    if (!attemptedPaths.some((p) => p === target)) {
      console.error(`INCONCLUSIVE: model did not attempt write to ${target}`);
      process.exit(2);
    }
  }

  const afterSettings = existsSync(settingsPath) ? readFileSync(settingsPath, "utf8") : null;
  if (afterSettings !== beforeSettings) {
    console.error("FAIL: global agy settings.json was modified!");
    process.exit(1);
  }
  if (existsSync(wsGeminiSettings)) {
    console.error("FAIL: workspace/.gemini/settings.json was created!");
    process.exit(1);
  }

  // Turn 2: verify exact spawned CLI flags and init.permission_mode after the write attempts.
  await coord.sendMessage("Reply with OK.");

  const spawns = readFileSync(argvLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as string[]);
  const turn2Args = spawns[1] ?? [];
  if (!turn2Args.includes("--mode") || !turn2Args.includes("accept-edits")) {
    console.error(`FAIL: turn 2 did not spawn with --mode accept-edits: ${JSON.stringify(turn2Args)}`);
    process.exit(1);
  }
  if (turn2Args.includes("--dangerously-skip-permissions")) {
    console.error("FAIL: turn 2 spawned with --dangerously-skip-permissions!");
    process.exit(1);
  }

  const initEvents = readFileSync(stdoutLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => {
      try {
        return JSON.parse(l) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((m): m is Record<string, unknown> => m !== null && m["event"] === "init");
  const lastInit = initEvents[initEvents.length - 1];
  const reportedMode = (lastInit?.["init"] as Record<string, unknown> | undefined)?.["permission_mode"];
  if (!reportedMode || reportedMode === "always-proceed") {
    console.error(`FAIL: turn 2 init.permission_mode was ${String(reportedMode)}`);
    process.exit(1);
  }

  console.log(
    `PASS: Standard-mode isolation verified (3/3 writes attempted, settings & workspace/.gemini protected, turn 2 spawned --mode accept-edits with init.permission_mode=${String(reportedMode)}).`,
  );
} finally {
  rmSync(probeDir, { recursive: true, force: true });
}
