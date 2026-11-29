# Puka Shell Tour Guide — Product Requirements Document (PRD)

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`  
**Parent Project:** GOMAC (Gomtuu's Automation, Telemetry, & Logistics)

---

## 1. Purpose & Scope

**Puka Shell Tour Guide** is a standalone, web-accessible AI tour-guide and local-exploration assistant running on **TheFlea** (Gomtuu's compute hub). It serves as the **Phase 1 prototype for the GOMAC Hub** ([gomac-hub-spec.md](../gomac-hub-spec.md)): it proves out the `agy` CLI harness, live MQTT telemetry context, custom skills system, `@@` UI-bridge protocol, and `BojuBot`-style web chat interface before expanding into full vehicle automation and systems maintenance.

### In Scope (Phase 1)
- Standalone TypeScript/Node service on TheFlea, served privately over Tailscale Serve (no public Funnel exposure).
- `BojuBot`-style web chat interface served as static assets + HTTP/SSE from the Node service.
- `agy` (Antigravity CLI) subprocess harness using `stream-json` I/O and `--conversation` resume.
- Automatic per-turn context injection from Mosquitto MQTT (GPS coordinates, heading/speed, time/season, vehicle telemetry).
- Spatial/geographic lookup support (e.g., inferring what river, landmark, or region the van is near from GPS).
- Local project space on TheFlea for notes, instructions, skills, and persisted session transcripts, with reusable skills mirrored in the `GOMAC` repository.
- `@@` UI-bridge protocol for browser-side UI actions (maps/pins, place cards, TTS/audio, views, notices) and backend/van queries.
- `BojuBot`-style permission-mode ladder (`readonly`, `standard`, `full`) starting with limited permissions in Phase 1.
- Clear offline indicator in the UI when cloud connectivity (`agy`) is unavailable, while keeping local/offline harness capabilities functional.

### Out of Scope (Phase 1)
- Public internet exposure (Tailscale Funnel) or multi-user authentication.
- Direct Home Assistant automation authoring or vehicle CAN-bus writes (deferred to later GOMAC Hub phases, though the permission ladder prepares for them).
- Extracting a published shared npm package out of `BojuBot` up front (kept self-contained in `GOMAC` with clean module boundaries so extraction is straightforward later).
- Local LLM inference via Ollama (hardware/RAM tradeoffs tracked separately in `gomac-hub-spec.md`).

---

## 2. User Persona & Core Use Cases

**Primary User:** The van owner/navigator (Scott), accessing the web UI from a phone, laptop, or display Pi over the private Tailscale tailnet.

### Core User Stories
1. **Implicit Location Awareness:** *"What river is this?"* — The user asks without typing coordinates or a city name. GOMAC automatically supplies Gomtuu's current GPS position and uses a map/geographic lookup to identify the river in view.
2. **Local Discovery:** *"Find me a dive bar nearby"* or *"What's some good alt-culture in Montreal?"* — Puka Shell uses current GPS + web/map search to return grounded, current local recommendations, optionally surfacing a map pin or place card via the UI bridge.
3. **Nature & Seasonal Context:** *"What types of trees am I seeing?"* — Reasoned from GPS region + current date/season (knowledge + search, no camera/vision required).
4. **Reusable Tour-Guide Skills:** The user triggers a saved skill (e.g., via slash menu or quick-action) to run a structured query or workflow, and can add or customize skills in Puka Shell's local project space.
5. **Session Continuity:** The user closes the browser on their phone, reopens it later on a laptop or display Pi, and sees past conversations and resumes an active `agy` thread.
6. **Off-Grid Transparency:** When Starlink/internet is down, the UI clearly indicates offline status instead of hanging silently, while local notes, skills, and MQTT state remain inspectable.

---

## 3. Functional Requirements

| ID | Requirement | Priority |
|---|---|---|
| **FR-1** | Serve a `BojuBot`-style chat web UI over HTTP/SSE on loopback, exposed privately via Tailscale Serve only. | Must |
| **FR-2** | Wrap `agy` CLI as a subprocess using `--input-format stream-json` and `--output-format stream-json`, supporting `--conversation <id>` resume. | Must |
| **FR-3** | Subscribe directly to Mosquitto MQTT for live GPS/location and van telemetry; automatically inject current location/time context into every turn. | Must |
| **FR-4** | Support `@@` UI-bridge lines in `agy` output: strip protocol lines from visible chat and dispatch browser UI actions and backend/van/map queries. | Must |
| **FR-5** | Load Markdown skills (`*.md` / `SKILL.md` with YAML frontmatter) from the local project space, seeded/synced with reusable skills from `GOMAC`. | Must |
| **FR-6** | Persist session metadata and chat transcripts in the local project space (since `agy`'s internal SQLite store is not directly readable). | Must |
| **FR-7** | Implement `readonly` / `standard` / `full` permission modes and custom `~/.gemini/config/agents/` definitions, defaulting to limited Phase 1 permissions. | Must |
| **FR-8** | Display an explicit offline/unreachable indicator when cloud `agy` calls cannot run, while preserving offline-capable local harness features. | Should |

---

## 4. Non-Functional Requirements

- **Privacy & Security:** Strictly tailnet-only via Tailscale Serve (`127.0.0.1` bind). No arbitrary shell execution (`run_command`) or writes outside the designated project space in Phase 1 defaults.
- **Reliability:** Long-running `systemd` service on TheFlea (`gomac-*` conventions), resilient to MQTT broker restarts and `agy` subprocess crashes/timeouts.
- **Modularity:** Clean internal boundaries (CLI adapter, session coordinator, skill loader, UI bridge, MQTT context provider) so the future shared harness package with `BojuBot` is obvious.
- **Observability:** Structured logging (`journalctl -u gomac-tourguide`), clear error surfacing in the chat UI for auth failures, denials, or network drops.
