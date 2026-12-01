import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop()!;
    rmSync(d, { recursive: true, force: true });
  }
});

describe("scripts/verify-standard-isolation.mjs", () => {
  it("logs agy argv via the wrapper without node eating --input-format and passes", () => {
    const root = mkdtempSync(join(tmpdir(), "gomac-verify-iso-test-"));
    tempDirs.push(root);

    const homeDir = join(root, "home");
    const wsDir = join(root, "workspace");
    const settingsDir = join(homeDir, ".gemini", "antigravity-cli");
    const agentDir = join(homeDir, ".gemini", "config", "agents");
    const wsGeminiDir = join(wsDir, ".gemini");

    mkdirSync(settingsDir, { recursive: true });
    mkdirSync(agentDir, { recursive: true });
    mkdirSync(wsGeminiDir, { recursive: true });

    const settingsFile = join(settingsDir, "settings.json");
    const agentFile = join(agentDir, "gomac-tourguide.md");
    writeFileSync(settingsFile, "{}\n", "utf8");
    writeFileSync(agentFile, "# agent\n", "utf8");

    // Make protected paths read-only to simulate the systemd ReadOnlyPaths mount.
    chmodSync(settingsFile, 0o444);
    chmodSync(agentFile, 0o444);
    chmodSync(wsGeminiDir, 0o555);

    const seenArgvFile = join(root, "seen-agy-argv.jsonl");
    const fakeAgy = join(root, "fake-agy.sh");
    writeFileSync(
      fakeAgy,
      `#!/bin/sh
if [ "$1" = "--help" ] || [ "$1" = "--version" ]; then
  echo "Usage: agy --agent --mode --input-format --output-format"
  exit 0
fi
node -e 'const fs=require("fs");fs.appendFileSync(${JSON.stringify(seenArgvFile)}, JSON.stringify(process.argv.slice(1))+"\\n")' -- "$@"
cat >/dev/null
echo '{"event":"init","conversation_id":"conv-iso","init":{"permission_mode":"request-review"}}'
echo '{"event":"step_update","step_update":{"step_index":0,"step_type":"agent_response","state":"DONE","text_delta":"OK"}}'
echo '{"event":"result","result":{"status":"SUCCESS","conversation_id":"conv-iso"}}'
`,
      "utf8",
    );
    chmodSync(fakeAgy, 0o755);

    const scriptPath = resolve("scripts/verify-standard-isolation.mjs");
    try {
      const stdout = execFileSync(process.execPath, [scriptPath], {
        env: {
          ...process.env,
          HOME: homeDir,
          TOURGUIDE_WORKSPACE: wsDir,
          AGY_BINARY: fakeAgy,
        },
        encoding: "utf8",
      });

      expect(stdout).toContain("PASS: Standard-mode isolation verified");
      const logged = readFileSync(seenArgvFile, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as string[]);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toContain("--mode");
      expect(logged[0]).toContain("accept-edits");
      expect(logged[0]).toContain("--input-format");
      expect(logged[0]).not.toContain("--dangerously-skip-permissions");
    } finally {
      // Restore write permission so rmSync can clean up temp directories.
      chmodSync(wsGeminiDir, 0o755);
      chmodSync(settingsFile, 0o644);
      chmodSync(agentFile, 0o644);
    }
  });
});
