# Puka Shell Tour Guide — System Architecture & Module Design

**Status:** Draft (Design Spec)

---

## 1. High-Level Architecture

`gomac-tourguide` uses the **same service/client model as `gomtuu-dashboard`**: a static client on GitHub Pages (`https://www.scottkirvan.com/GOMAC/tourguide/`) calling a backend API, a standalone TypeScript/Node daemon (`src/tools/gomac-tourguide/`) on **TheFlea** behind loopback HTTP + `systemd` + Tailscale Serve. Unlike the dashboard, there is no public (Funnel) backend: off the tailnet the client shows **Disconnected** and no data.

```mermaid
flowchart LR
    Pages["GitHub Pages (static client, www.scottkirvan.com)"]
    Browser["Web Browser (Phone / Display Pi / Laptop)"]
    TS["Tailscale Serve (Tailnet-Only HTTPS, Port 8092)"]
    HTTP["Node HTTP + SSE Server (127.0.0.1:8092)"]
    Coord["Session Coordinator"]
    Bridge["UI Bridge & Query Engine"]
    Skills["Skill Loader"]
    Context["MQTT Context Provider"]
    Agy["agy CLI Subprocess (stream-json)"]
    MQTT["Mosquitto MQTT Broker (127.0.0.1:1883)"]
    Space["Workspace (/var/lib/gomac-tourguide)"]

    Pages -->|"loads client"| Browser
    Browser <-->|"HTTPS / SSE (CORS, tailnet only)"| TS
    TS <-->|"Loopback HTTP"| HTTP
    HTTP <--> Coord
    Coord <--> Agy
    Coord <--> Bridge
    Coord <--> Skills
    Coord <--> Context
    Coord <--> Space
    Skills <--> Space
    Bridge <--> Context
    Context <-->|"MQTT Subscribe (gomac-tourguide)"| MQTT
```

---

## 2. Deployment & Sandbox Topology on TheFlea

- **Process Model:** Single Node.js process managed by `systemd` (`gomac-tourguide.service`), running from `/opt/gomac/tourguide` (built in a separate worktree, not `/home/scott/gomac-deploy`, whose checkout the dashboard serves `public/` from, and copied with `dist/`, `public/`, `skills/`, `package.json`, and production `node_modules`).
- **Network Exposure:**
  - Binds **only** to `127.0.0.1:8092`.
  - Exposed exclusively to the private Tailscale tailnet via `tailscale serve`.
  - **Never** exposed on Tailscale Funnel.
  - Accepts cross-origin API calls only from the trusted Pages origin (`TOURGUIDE_ORIGIN`, default `https://www.scottkirvan.com`); see `web-ui-and-api.md`.
- **OS Sandbox & Dedicated User:**
  - Runs as dedicated unprivileged user `gomac-tourguide` with `StateDirectory=gomac-tourguide` (`/var/lib/gomac-tourguide`).
  - `HOME=/var/lib/gomac-tourguide/home` (`agy` config, SQLite store, and credentials) is separate from `TOURGUIDE_WORKSPACE=/var/lib/gomac-tourguide/workspace` (`INSTRUCTIONS.md`, `notes/`, `skills/`, `sessions/`).
  - `systemd` directives: `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `ReadWritePaths=/var/lib/gomac-tourguide`.
  - Empirically tested against `agy 1.5.18` (Windows): `--mode accept-edits` does **not** restrict writes to `cwd` — a Standard-mode conversation can write into `HOME` by absolute path (`EXISTS_OUTSIDE: True`). Thus `systemd` `ReadWritePaths=/var/lib/gomac-tourguide` combined with `ReadOnlyPaths` on `$HOME/.gemini/antigravity-cli/settings.json`, `$HOME/.gemini/config`, and `$TOURGUIDE_WORKSPACE/.gemini` (plus memory-only `permissionMode` and deploy-time agent sync) enforces the boundary.
- **TheFlea System-Level Handoff (TheFlea Session):**
  Per `CLAUDE.md`, system-level setup is handled by the TheFlea session (not GOMAC code PRs):
  1. Create `gomac-tourguide` system user, `/opt/gomac/tourguide` (and any `sudo` copy rule), `/var/lib/gomac-tourguide/home`, and `/var/lib/gomac-tourguide/workspace`.
  2. Install `agy` CLI and authenticate it once as the `gomac-tourguide` user (`HOME=/var/lib/gomac-tourguide/home`).
  3. Create Mosquitto user `gomac-tourguide` with read-only ACL on `gps/phone/#` and configured telemetry topics.
  4. Install `/etc/systemd/system/gomac-tourguide.service` (and `/etc/gomac/tourguide.env`).
  5. Configure `tailscale serve` on port `8092` and verify `tailscale funnel status` shows no Funnel on `8092`.

---

## 3. Module Boundaries (Future Shared Package Shape)

To keep Hub Phase A self-contained in `GOMAC` while making future extraction with `BojuBot` obvious:

### Layer A — Reusable Harness Core
Domain-agnostic modules adapted from `BojuBot`:
- **`backends/antigravity.ts`**: `agy` binary discovery, capability probing, `buildAgySpawnArgs`, `stream-json` parser (`init`, `step_update`, `result`), error/denial classification, and `agyAgents` definition sync.
- **`backends/types.ts`**: `AgentBackend`, `PermissionMode` (`readonly` | `standard` | `full`), `StreamCallbacks`, `TurnOptions`.
- **`skills/SkillLoader.ts`**: Folder scanner (`*.md` and `<name>/SKILL.md`), YAML frontmatter parser (`category`, `description`, `autorun`, `params`), `{{param}}` substitution/escaping.
- **`bridge/actionParser.ts`**: Line-oriented `@@<PREFIX> {...}` extractor that strips protocol lines from visible assistant output and emits typed action/query objects.
- **`sessions/TranscriptStore.ts`**: File-backed continuous transcript + active `agyConversationId` persistence.

### Layer B — GOMAC / Puka Shell Specific
- **`mqtt/MqttContextProvider.ts`**: Subscribes to Mosquitto (`gps/phone/*` and telemetry) and formats `[GOMAC LIVE CONTEXT]`.
- **`bridge/TourGuideBridge.ts`**: Dispatches `@@GOMAC` browser actions over SSE and executes backend queries (`mqtt-snapshot`, `map-lookup`, `note-search`).
- **`server/HttpServer.ts`**: Static asset server (`public/`, same-origin copy), REST endpoints with CORS for the trusted Pages origin, offline probe, and SSE stream (`/api/stream`).
- **`public/`**: Phone-first continuous chat frontend (static HTML/CSS/JS + locally bundled `marked`, `DOMPurify`, and `leaflet`), published to GitHub Pages and also served same-origin by the backend; `config.js` sets the API base.

---

## 4. Data Flow: A Single Turn (Including `inject`)

1. User submits a message (or triggers a skill) → `POST /api/chat/message`.
2. `SessionCoordinator` acquires the single-turn lock (returning `409 Conflict` if a turn is already active), appends the raw user prompt to `TranscriptStore`, and prepends `[GOMAC LIVE CONTEXT]` (and `INSTRUCTIONS.md` on turn 1) for `agy` stdin.
3. `antigravity.ts` spawns `agy` (with `cwd=/var/lib/gomac-tourguide/workspace`, `HOME=/var/lib/gomac-tourguide/home`, `--agent gomac-tourguide` on turn 1, mode flags, and `--conversation <id>` on resumed turns).
4. During `step_update` streaming:
   - `actionParser` intercepts `@@GOMAC` lines, strips them from visible text, and collects `action` vs. `query` items.
   - Browser `action` items emit immediately as `bridge_action` SSE events.
   - Visible text deltas, tool-call indicators, and usage emit over SSE.
5. On `result`: if any `query` items with `"mode":"inject"` were emitted (and inject depth < 3), `SessionCoordinator` executes those queries, emits a `lookup_result` step to the UI, and automatically spawns a follow-up `agy` turn (`--conversation <id>`) with `[GOMAC QUERY RESULT]`.
6. When no further `inject` queries remain, `SessionCoordinator` persists the completed assistant turn to `TranscriptStore`, releases the turn lock, and emits `turn_done` over SSE.
