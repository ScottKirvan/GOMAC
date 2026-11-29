# Puka Shell Tour Guide — Verification & Test Plan

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. Testing Strategy

Following `GOMAC` conventions (Vitest + TypeScript, matching `src/tools/gomtuu-dashboard/`), tests are layered so every core module is verified deterministically without requiring live `agy` cloud calls or a live Mosquitto broker during CI.

---

## 2. Unit Tests

- **`agy` Stream & Spawn Args (`antigravity.test.ts`):**
  - Verify `buildAgySpawnArgs` for `readonly`, `standard`, and `full` modes, `--agent` on turn 1 vs. omitted on `--conversation` resume, and `--effort` / model handling.
  - Verify `parseAgyStream` handles `init`, `step_update` (`thought`, `text`, `tool`, `permission check failed` denials), and `result` (`SUCCESS`, errors, `denied_actions`).
- **`@@GOMAC` Action Parser (`actionParser.test.ts`):**
  - Verify `@@GOMAC {...}` lines are extracted and stripped from visible markdown, malformed lines don't crash or leak, and partial streaming chunks don't split lines prematurely.
- **Skill Loader (`SkillLoader.test.ts`):**
  - Verify scanning `*.md` and `<name>/SKILL.md`, YAML frontmatter parsing (`category`, `description`, `autorun`, `params`), and local-over-repo precedence.
- **MQTT Context Builder (`MqttContextProvider.test.ts`):**
  - Verify live GPS/heading/availability formatting, stale/missing GPS fallback text, and reconnect state handling.
- **Transcript Store (`TranscriptStore.test.ts`):**
  - Verify session creation, turn appending, `agyConversationId` persistence, and reload across restarts.

---

## 3. Integration Tests

- **Mock `agy` Subprocess (`harness.integration.test.ts`):**
  - Spawn a Node mock script simulating `agy --input-format stream-json --output-format stream-json` over stdin/stdout, emitting `step_update` deltas and `@@GOMAC` actions, and verify end-to-end SSE output + transcript persistence.
- **HTTP / SSE Server (`server.test.ts`):**
  - Verify loopback-only binding (`127.0.0.1`), `/api/status`, `/api/skills`, `/api/sessions`, `/api/stream` SSE delivery, abort handling, and `503` offline response when connectivity is down.
- **UI Bridge Dispatch (`bridge.integration.test.ts`):**
  - Verify `show-map-pin` / `show-place-card` emit `bridge_action` SSE events, `note-search` searches `<TOURGUIDE_WORKSPACE>/notes/`, and mode-restricted actions are blocked in `readonly` mode.

---

## 4. TheFlea Deployment Verification Checklist

When the implementation is ready to deploy on TheFlea:
1. Build and run full Vitest suite (`npm ci && npm run build && npm test`) — must pass 100%.
2. Verify `agy` binary is installed, authenticated, and `~/.gemini/config/agents/gomac-tourguide.md` syncs cleanly.
3. Verify `systemd` unit (`gomac-tourguide.service`) binds only to `127.0.0.1` and is exposed solely via `tailscale serve` (not Funnel).
4. Verify live MQTT GPS context appears in a test turn (e.g., *"Where am I right now?"*) and `@@GOMAC` actions render in the browser over Tailscale.
5. Verify offline banner appears cleanly when cloud connectivity is disabled, while past sessions and local notes remain accessible.
