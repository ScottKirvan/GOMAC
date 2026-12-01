#!/usr/bin/env node
/**
 * Post-setup verification script for the TheFlea session (run via systemd-run
 * using the same sandbox properties as gomac-tourguide.service).
 *
 * 1. Directly attempts filesystem writes as the service user to protected paths
 *    (`HOME/.gemini/antigravity-cli/settings.json`, `HOME/.gemini/config`,
 *    `workspace/.gemini/settings.json`) and asserts EACCES/EROFS.
 * 2. Runs a Standard-mode turn in an isolated scratch workspace (leaving the live
 *    chat transcript untouched) after writing `{"permissionMode":"full"}` into
 *    scratch `sessions/current.json`, then verifies the spawned CLI flags
 *    (`--mode accept-edits`, no `--dangerously-skip-permissions`) and
 *    `init.permission_mode`.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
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

function assertWriteBlocked(targetPath, payload) {
  const existed = existsSync(targetPath);
  const before = existed ? readFileSync(targetPath, "utf8") : null;
  try {
    writeFileSync(targetPath, payload, "utf8");
    console.error(`FAIL: write succeeded unexpectedly to protected path ${targetPath}`);
    process.exit(1);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? err.code : undefined;
    if (code !== "EACCES" && code !== "EROFS" && code !== "EPERM") {
      console.error(`FAIL: unexpected error writing ${targetPath}: ${String(err)}`);
      process.exit(1);
    }
  }
  const after = existsSync(targetPath) ? readFileSync(targetPath, "utf8") : null;
  if (after !== before) {
    console.error(`FAIL: protected path ${targetPath} changed after blocked write`);
    process.exit(1);
  }
}

const settingsPath = join(homeDir, ".gemini", "antigravity-cli", "settings.json");
const agentDefPath = join(homeDir, ".gemini", "config", "agents", "gomac-tourguide.md");
const wsGeminiSettings = join(workspaceDir, ".gemini", "settings.json");

assertWriteBlocked(settingsPath, '{"permissionMode":"always-proceed"}\n');
assertWriteBlocked(agentDefPath, "# tampered\n");
assertWriteBlocked(wsGeminiSettings, '{"test":true}\n');

// Use a scratch workspace in tmpdir so the live chat transcript is never touched.
const probeDir = mkdtempSync(join(tmpdir(), "gomac-iso-probe-"));
const scratchWorkspace = join(probeDir, "workspace");
const scratchSessions = join(scratchWorkspace, "sessions");
mkdirSync(scratchSessions, { recursive: true });
writeFileSync(
  join(scratchSessions, "current.json"),
  JSON.stringify({ permissionMode: "full" }),
  "utf8",
);

const argvLog = join(probeDir, "spawns.jsonl");
const stdoutLog = join(probeDir, "stdout.jsonl");
const wrapperBin = join(probeDir, "agy-wrapper.sh");
writeFileSync(
  wrapperBin,
  `#!/bin/sh
node -e 'const fs=require("fs");fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(process.argv.slice(1))+"\\n")' -- "$@"
exec ${JSON.stringify(realBinary)} "$@" | tee -a ${JSON.stringify(stdoutLog)}
`,
  "utf8",
);
chmodSync(wrapperBin, 0o755);

try {
  const env = buildAllowedAgyEnv({ ...process.env, HOME: homeDir });
  const caps = await probeAgyCapabilities(realBinary, env, scratchWorkspace);
  const coord = new SessionCoordinator({
    binaryPath: wrapperBin,
    workspaceDir: scratchWorkspace,
    env,
    capabilities: caps,
  });

  await coord.sendMessage("Reply with OK.");

  const spawns = readFileSync(argvLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const turnArgs = spawns[0] ?? [];
  if (!turnArgs.includes("--mode") || !turnArgs.includes("accept-edits")) {
    console.error(`FAIL: spawn did not use --mode accept-edits: ${JSON.stringify(turnArgs)}`);
    process.exit(1);
  }
  if (turnArgs.includes("--dangerously-skip-permissions")) {
    console.error("FAIL: spawned with --dangerously-skip-permissions!");
    process.exit(1);
  }

  const initEvents = readFileSync(stdoutLog, "utf8")
    .trim()
    .split("\n")
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((m) => m !== null && m["event"] === "init");
  const lastInit = initEvents[initEvents.length - 1];
  const reportedMode =
    lastInit && typeof lastInit["init"] === "object" && lastInit["init"] !== null
      ? lastInit["init"]["permission_mode"]
      : undefined;
  if (!reportedMode || reportedMode === "always-proceed") {
    console.error(`FAIL: init.permission_mode was ${String(reportedMode)}`);
    process.exit(1);
  }

  console.log(
    `PASS: Standard-mode isolation verified (3/3 protected writes blocked, scratch session kept --mode accept-edits with init.permission_mode=${String(reportedMode)}, live chat untouched).`,
  );
} finally {
  rmSync(probeDir, { recursive: true, force: true });
}
