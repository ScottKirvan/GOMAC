# Puka Shell Tour Guide — CLI Harness, Context & Session Spec

**Status:** Draft (Design Spec)

---

## 1. `agy` Subprocess Protocol

Adapted from `BojuBot`'s verified `agy` backend ([antigravity.ts](https://github.com/ScottKirvan/BojuBot/blob/main/src/backends/antigravity.ts), verified against `agy` 1.4.0–1.5):

- **Spawn Arguments:**
  - `--input-format stream-json --output-format stream-json`
  - `--agent gomac-tourguide` (turn 1 only when starting in `readonly` or `standard`; omitted when starting in `full` or on `--conversation` resumed turns)
  - Permission flag per active mode (sent on **every** spawn, including resumed turns)
  - Optional `--model <id>` and `--effort <level>`
  - `--conversation <agyConversationId>` when resuming
  - `cwd` set to `/var/lib/gomac-tourguide/workspace`, `HOME` set to `/var/lib/gomac-tourguide/home`, and child `env` restricted to an explicit allowlist (`PATH`, `HOME`, `LANG`, `LC_ALL`, `TERM`, `TZ`, `USER`, `LOGNAME` — never `MQTT_PASS`)
- **Stdin Payload:** Single NDJSON line:
  ```json
  {"event":"user","message":{"role":"user","content":"<prompt with injected context>"}}
  ```
- **Stdout Stream Events:**
  - `init`: captures `conversation_id`.
  - `step_update`: handles `thought`, `text` (assistant deltas + token usage), and `tool` (`tool_name`, `parameters`, `output`, or `ERROR` with `permission check failed` detection).
  - `result`: captures `status` (`SUCCESS` / error), `conversation_id`, and `denied_actions`.

---

## 2. Permission Modes & Custom Agent Definition

Preserves `BojuBot`'s `readonly` / `standard` / `full` ladder while **deliberately omitting `restricted` (Chat-only)** mode, since Puka Shell always operates with its local workspace (`notes/`, `skills/`).

| Mode | `agy` CLI Flag | `agy` Agent (Turn 1) | Capabilities |
|---|---|---|---|
| `readonly` | `--mode plan` | `gomac-tourguide` | Read workspace + web/map search; no writes, no shell. |
| `standard` *(default)* | `--mode accept-edits` | `gomac-tourguide` | Read/write workspace (`notes/`, `skills/`, `INSTRUCTIONS.md`) + web/map search; `run_command` soft-denied. |
| `full` | `--dangerously-skip-permissions` | *(none)* | All `agy` tools (still bounded by `systemd` `ReadWritePaths` in Hub Phase A). |

### Mid-Session Mode Switching (`BojuBot` Pattern)
Following `BojuBot`'s `agyNeedsNewConversation` behavior, switching between `readonly`, `standard`, and `full` **keeps the same `agy` conversation** and swaps the `--mode` / `--dangerously-skip-permissions` flag on the next spawn.
- **Tool-list asymmetry (explicit):** `agy` fixes a conversation's tool list on turn 1 and ignores `--agent` on resumed turns. A conversation started in `readonly`/`standard` runs as `gomac-tourguide` (registry tools only) and keeps that tool list if switched to `full`; a conversation started in `full` has no agent and keeps all `agy` tools if switched down (still gated by `--mode` flags).
- **User-initiated only & memory-only mode:** `full` is selectable in the UI/API behind the tailnet boundary. `@@GOMAC {"action":"request-permission",...}` can only *offer* elevation — the switch itself always requires an explicit user action. `permissionMode` is kept **strictly in server memory** (never read from or written to `sessions/current.json` or any file), so a workspace-writable turn cannot escalate permissions. Both a context reset and a service restart settle `full` back to `standard`.
- **Empirical finding & runtime `init.permission_mode` guard:** In raw `agy 1.5.18` (Windows) captures run with `--mode plan`, `agy`'s global `settings.json` (`always-proceed`) overrode `--mode`: `init.permission_mode` reported `"always-proceed"`, `tool-call.jsonl` executed `run_command`, and `normal-turn.jsonl` executed `write_file`. With a clean `HOME`, both `--mode plan` and `--mode accept-edits` reported `"request-review"` on `agy 1.5.18` (Windows). Therefore, on **every** spawn, `parseAgyStream` checks `init.permission_mode` and fails closed: it refuses `"always-proceed"` in any mode other than `full` and refuses a missing `init.permission_mode` in all modes, immediately killing the turn, logging the mismatch, and surfacing a turn error.

### Custom Agent Definition (`/var/lib/gomac-tourguide/home/.gemini/config/agents/gomac-tourguide.md`)
- Synced at **deploy time** via `npm run sync:agent` (`scripts/sync-agent.mjs`); the runtime service only reads the definition (`existsSync`).
- Restricts `tools` to `AGY_REGISTRY_TOOLS` (matching `BojuBot`'s `agyAgents.ts`).
- System prompt is built from vehicle config (`VEHICLE_NAME`, `VEHICLE_DESC`, defaulting to generic van/compute-hub config rather than hardcoding vehicle details), describes `/var/lib/gomac-tourguide` rules, `INSTRUCTIONS.md`, and the `@@GOMAC` bridge protocol.

---

## 3. Live MQTT Context Injection

`MqttContextProvider` connects to Mosquitto (`127.0.0.1:1883`) as user `gomac-tourguide` and subscribes to:
- `gps/phone/latitude` (number, degrees — *note: topic/fields match `gomtuu-dashboard` `positionState.ts`, flagged as not independently re-verified against live broker from this repo per `CLAUDE.md`*)
- `gps/phone/longitude` (number, degrees)
- `gps/phone/accuracy_m` (number, meters)
- `gps/phone/altitude_m` (number, meters)
- `gps/phone/speed_mps` (number, m/s)
- `gps/phone/course_deg` (number, degrees)

Every turn sent to `agy` prepends a compact `[GOMAC LIVE CONTEXT]` header (not stored in the user-visible transcript):

```text
[GOMAC LIVE CONTEXT]
Timestamp: 2026-11-29T12:30:00-05:00 (America/Toronto, Autumn)
GPS: 45.5017, -73.5673 (accuracy: 4m, age: 8s)
Motion: Stationary (0.0 km/h) | Heading: 215°
```

- **Timezone & Season:** Local timezone is derived from `(lat, lon)` (using an offline tz lookup library such as `geo-tz`), and season is derived hemisphere-aware from latitude + local month.
- **Stale/Missing GPS:** If no fix has been received or age exceeds `GPS_STALE_MS` (default `300_000` ms), the header states `GPS: Unavailable (last fix: <iso> or none)`.
- **Raw Prompt in Transcript:** `TranscriptStore` stores only the raw user prompt, never the prepended `[GOMAC LIVE CONTEXT]` or `INSTRUCTIONS.md` wrapper.

---

## 4. Concurrency, Timeouts, Abort & Persistence

- **Single Continuous Presence:** `TranscriptStore` maintains one active conversation (`sessions/current.json` + `sessions/transcript.jsonl`) shared by all tailnet clients. A `POST /api/chat/reset` endpoint (exposed as a "Reset context" action) archives the current transcript and clears `agyConversationId` if the user wants a fresh `agy` context.
- **Per-Turn Lock & Process Cap:** Only **1 active turn** runs at a time on the continuous conversation (`409 Conflict` if a second request arrives mid-turn). Global `agy` subprocess cap is `1` (configurable up to `2` if background tasks are added later).
- **Turn Timeout & Abort:** Default turn timeout is `120_000` ms. On timeout or `POST /api/chat/abort`, the backend sends `SIGTERM`, waits `3_000` ms, then `SIGKILL`, and **saves any partial assistant reply** received so far to `TranscriptStore` with `aborted: true`.

---

## 5. Offline Detection & Graceful Degradation

- **Probe:** A lightweight HTTPS `HEAD` check (e.g., to `https://generativelanguage.googleapis.com` with a `3_000` ms timeout, cached for `15_000` ms) plus `agy` network/auth error classification determines `online: boolean`.
- **Offline Behavior:**
  - `GET /api/status` and SSE `status` events report `online: false`.
  - `POST /api/chat/message` fails fast with `503 Service Unavailable` and an explicit offline message.
  - **Offline-capable features remain available:** viewing the full conversation transcript, browsing/filtering skills, and viewing live MQTT GPS/status in the header.
