# Puka Shell Tour Guide — System Architecture & Module Design

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. High-Level Architecture

Puka Shell Tour Guide is a standalone TypeScript/Node daemon (`src/tools/gomtuu-tourguide/` or equivalent package under `src/`) running on **TheFlea**. It follows the same deployment model as `gomtuu-dashboard` (loopback HTTP server + `systemd` unit + Tailscale Serve), while introducing the `BojuBot`-derived `agy` CLI harness, MQTT context subscriber, skills loader, and `@@` UI bridge.

```mermaid
flowchart LR
    Browser["Web Browser (Phone / Display Pi / Laptop)"]
    TS["Tailscale Serve (Tailnet-Only HTTPS)"]
    HTTP["Node HTTP + SSE Server (127.0.0.1)"]
    Coord["Session Coordinator"]
    Bridge["UI Bridge & Query Engine"]
    Skills["Skill Loader"]
    Context["MQTT Context Provider"]
    Agy["agy CLI Subprocess (stream-json)"]
    MQTT["Mosquitto MQTT Broker"]
    Space["Local Project Space (Notes, Skills, Transcripts)"]

    Browser <-->|"HTTPS / SSE"| TS
    TS <-->|"Loopback HTTP"| HTTP
    HTTP <--> Coord
    Coord <--> Agy
    Coord <--> Bridge
    Coord <--> Skills
    Coord <--> Context
    Coord <--> Space
    Skills <--> Space
    Bridge <--> Context
    Context <-->|"MQTT Subscribe"| MQTT
```

---

## 2. Deployment Topology on TheFlea

- **Process Model:** Single Node.js process managed by `systemd` (e.g., `gomac-tourguide.service`), running as `scott` out of `/home/scott/gomac-deploy` (matching `CLAUDE.md` / `gomtuu-dashboard` conventions).
- **Network Exposure:**
  - Binds **only** to `127.0.0.1:<port>`.
  - Exposed exclusively to the private Tailscale tailnet via `tailscale serve`.
  - **No** Tailscale Funnel / public port.
- **Dependencies on TheFlea:**
  - `agy` binary installed and authenticated on TheFlea.
  - Local Mosquitto MQTT broker (`127.0.0.1:1883`).
  - Local project space directory (e.g., `/var/lib/gomac/tourguide` or `/home/scott/gomac-tourguide-space`, configurable via env/config).

---

## 3. Module Boundaries (Future Shared Package Shape)

To keep Phase 1 self-contained in `GOMAC` while making the eventual shared extraction with `BojuBot` obvious, the codebase is partitioned into two clear layers:

### Layer A — Reusable Harness Core (Candidate for Shared Package)
Domain-agnostic modules adapted from `BojuBot`:
- **`backends/antigravity.ts`**: `agy` binary discovery, capability probing, `buildAgySpawnArgs`, `stream-json` parser (`init`, `step_update`, `result`), error/denial classification, and `agyAgents` definition sync.
- **`backends/types.ts`**: `AgentBackend`, `PermissionMode` (`readonly` | `standard` | `full`), `StreamCallbacks`, `TurnOptions`.
- **`skills/SkillLoader.ts`**: Folder scanner (`*.md` and `<name>/SKILL.md`), YAML frontmatter parser (`category`, `description`, `autorun`, `params`).
- **`bridge/actionParser.ts`**: Line-oriented `@@<PREFIX> {...}` extractor that strips protocol lines from visible assistant output and emits typed action/query objects.
- **`sessions/TranscriptStore.ts`**: File-backed session metadata + Markdown/JSON transcript persistence (compensating for `agy`'s private SQLite store).

### Layer B — GOMAC / Puka Shell Specific
- **`mqtt/MqttContextProvider.ts`**: Subscribes to Mosquitto topics (GPS lat/lon/speed/heading, telemetry, availability) and builds the per-turn live context block.
- **`bridge/TourGuideBridge.ts`**: Executes Puka Shell-specific `@@GOMAC` actions (pushing map pins, place cards, TTS/audio, view switches over SSE to the browser) and backend queries (live telemetry, map/geographic reverse-lookup).
- **`server/HttpServer.ts`**: Static asset server (`public/`), REST endpoints (sessions, skills, status), and SSE stream (`/stream`) for live assistant deltas and UI-bridge events.
- **`public/`**: `BojuBot`-style web chat frontend (vanilla TS/JS + CSS, matching `gomtuu-dashboard`'s zero-framework static approach).

---

## 4. Data Flow: A Single Turn

1. User submits a message (or triggers a skill) in the web UI → `POST /api/sessions/:id/message`.
2. `SessionCoordinator` appends the user message to the local transcript, fetches the latest `MqttContextProvider` snapshot (GPS, time, weather/van state), and prepends the context block (plus orientation on turn 1).
3. `antigravity.ts` spawns `agy` with `--input-format stream-json --output-format stream-json`, `--agent <name>` (on turn 1), permission mode flags, and `--conversation <id>` (on resumed turns).
4. As `agy` streams `step_update` events on stdout:
   - `actionParser` intercepts `@@GOMAC` lines, strips them from the visible text, and routes them to `TourGuideBridge`.
   - Browser-targeted actions are pushed immediately over SSE (`bridge_action` events).
   - Backend/map queries execute on the server and either return results into the UI or inject context for follow-up.
   - Visible text deltas, tool-call indicators, and token usage stream to the browser over SSE.
5. On `result`, `SessionCoordinator` saves the assistant reply, `conversation_id`, and usage to `TranscriptStore` and emits `turn_done` over SSE.
