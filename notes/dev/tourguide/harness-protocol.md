# Puka Shell Tour Guide — CLI Harness, Context & Session Spec

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. `agy` Subprocess Protocol

Adapted directly from `BojuBot`'s verified `agy` backend ([antigravity.ts](file:///e:/1/GitRepos/ScottKirvan/BananaPants/07_GitRepos/BojuBot/src/backends/antigravity.ts)):

- **Spawn Arguments:**
  - `--input-format stream-json --output-format stream-json`
  - `--agent <name>` (turn 1 only; `agy` persists the agent for resumed turns)
  - Permission flag per active mode (see Section 2)
  - Optional `--model <id>` and `--effort <level>`
  - `--conversation <sessionId>` when resuming an existing conversation
  - `cwd` set to the local Puka Shell project space on TheFlea
- **Stdin Payload:** Single NDJSON line:
  ```json
  {"event":"user","message":{"role":"user","content":"<prompt with injected context>"}}
  ```
- **Stdout Stream Events:**
  - `init`: captures `conversation_id`.
  - `step_update`: handles `thought`, `text` (assistant deltas + token usage), and `tool` (`tool_name`, `parameters`, `output`, or `ERROR` with `permission check failed` detection).
  - `result`: captures `status` (`SUCCESS` / error), `conversation_id`, and `denied_actions`.

---

## 2. Permission Modes & Custom Agent Definitions

Puka Shell preserves `BojuBot`'s permission-mode ladder so GOMAC can start locked down in Phase 1 and expand into systems/maintenance work in later phases:

| Mode | `agy` CLI Flag | `agy` Agent | Phase 1 Capabilities |
|---|---|---|---|
| `readonly` | `--mode plan` | `gomac-tourguide` | Read project space + web/map search; no file writes, no shell. |
| `standard` *(default)* | `--mode accept-edits` | `gomac-tourguide` | Read/write project space (notes, memory, skills) + web/map search; `run_command` soft-denied. |
| `full` | `--dangerously-skip-permissions` | *(none, or elevated)* | Full tool access (reserved for future GOMAC systems/maintenance phases; gated in UI). |

### Custom Agent Definition (`~/.gemini/config/agents/gomac-tourguide.md`)
- Synced on startup if missing or outdated (same pattern as `syncAgyAgentDefinitions` in `BojuBot`).
- Restricts `tools` to file tools (`view_file`/`read_file`, `write_to_file`/`write_file`, `replace_file_content`/`edit_file`, etc.), `search_web`, `read_url_content`, and `run_command` (gated by `--mode accept-edits` in `standard` mode).
- System prompt establishes:
  - Identity: Puka Shell Tour Guide for Gomtuu (2005 Mercedes T1N Sprinter), running on TheFlea.
  - Project space rules: only read/write inside the configured project space; never touch `/etc`, `systemd`, or `GOMAC` repo internals unless explicitly in a future maintenance mode.
  - `@@GOMAC` UI-bridge usage rules and confirm-first protocol.

---

## 3. Live MQTT Context Injection

The user assumes GOMAC already knows where Gomtuu is. `MqttContextProvider` maintains an in-memory snapshot from Mosquitto MQTT (subscribing to GPS/position, speed/heading, and key van telemetry topics) and injects a concise context header into **every turn**:

```text
[GOMAC LIVE CONTEXT]
Timestamp: 2026-11-29T12:30:00-08:00 (Autumn)
GPS: 45.5017, -73.5673 (accuracy: 4m, fix: 3D, age: 8s)
Motion: Stationary (0.0 km/h) | Heading: 215°
Connectivity: Online (Starlink)
```

- **Stale/Missing GPS:** If no fresh GPS fix is available, the header explicitly states `GPS: Unavailable (last fix: <timestamp> or none)` so the model never hallucinates a location.
- **Spatial / Geographic Queries:** For questions like *"What river is this?"*, the agent uses the injected GPS coordinates together with web/map search or the UI bridge's `map-lookup` query (see `ui-bridge-spec.md`) to resolve nearby geographic features.

---

## 4. Session & Transcript Persistence

Because `agy` stores its own conversation history in a private SQLite database (`readableHistory: false`), the harness persists its own session store inside `<project-space>/sessions/`:
- `index.json`: list of sessions (`id`, `title`, `agyConversationId`, `permissionMode`, `model`, `createdAt`, `updatedAt`).
- `<id>.jsonl` (or `<id>.json`): ordered turn records (`role`, `content`, `timestamp`, `toolCalls`, `bridgeActions`, `usage`) so the web UI can render full history across devices and resume via `--conversation <agyConversationId>`.

---

## 5. Offline Detection & Graceful Degradation

- A lightweight connectivity probe (plus `agy` error classification for network/auth failures) tracks whether cloud `agy` turns can run.
- When offline:
  - The backend marks `online: false` in `/api/status` and pushes a status event over SSE.
  - Past transcripts, local project-space notes, skills browsing, and live MQTT telemetry remain available in the web UI.
  - Sending a prompt while offline returns a clear, immediate offline notice rather than hanging.
