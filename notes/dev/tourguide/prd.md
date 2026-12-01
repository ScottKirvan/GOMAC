# Puka Shell Tour Guide — Product Requirements Document (PRD)

**Status:** Draft (Design Spec)  
**Scope:** Hub Phase A (`gomac-tourguide`) — standalone prototype for the GOMAC Hub ([gomac-hub-spec.md](../gomac-hub-spec.md))

---

## 1. Purpose & Scope

**Puka Shell Tour Guide** (`gomac-tourguide`) is a standalone, web-accessible AI tour-guide and local-exploration assistant running on **TheFlea**. It serves as **Hub Phase A**: proving out the `agy` CLI harness, live MQTT telemetry context, custom skills system, `@@GOMAC` UI bridge, and continuous chat UI before expanding into full vehicle automation and systems maintenance.

### In Scope (Hub Phase A)
- **Same service/client model as `gomtuu-dashboard`** (navigator decision, 2026-12-01): a static client published to GitHub Pages at `https://www.scottkirvan.com/GOMAC/tourguide/`, calling a backend API on TheFlea. The backend is a standalone TypeScript/Node service (`src/tools/gomac-tourguide/`) bound to `127.0.0.1:8092` and exposed privately via `tailscale serve` (never Tailscale Funnel). It also serves the same client same-origin on `:8092`.
- **No public data path:** unlike the dashboard, there is no public (Funnel) backend. A browser that isn't on the tailnet gets no data at all; the Pages page shows a clear **Disconnected** state.
- Shared, single-presence chat web UI (accessed by any traveller on the tailnet, e.g., Scott and Wendy, with no per-user login and no plural chat threads).
- `agy` (Antigravity CLI) subprocess harness using `stream-json` I/O and `--conversation` resume.
- Automatic per-turn context injection from Mosquitto MQTT (live GPS coordinates, motion, and time/season).
- Spatial/geographic lookup support (e.g., inferring what river or landmark the van is near from GPS via `map-lookup`).
- Local workspace on TheFlea (`/var/lib/gomac-tourguide`) for `INSTRUCTIONS.md`, `notes/`, `skills/`, and the persisted transcript, with reusable skills mirrored in the `GOMAC` repo.
- `@@GOMAC` UI-bridge protocol for browser-side UI actions (Leaflet map pins, place cards, TTS/audio, notices) and backend queries (`mqtt-snapshot`, `map-lookup`, `note-search`).
- `BojuBot`-style permission-mode ladder (`readonly`, `standard`, `full`), defaulting to `standard`, with user-initiated `full` access accepted behind the Tailscale boundary.
- Explicit offline indicator when cloud connectivity (`agy`) is unavailable, while keeping local transcript browsing, skills inspection, and live MQTT telemetry functional.

### Out of Scope (Hub Phase A)
- Public internet exposure of the backend (Tailscale Funnel), a redacted public view, or per-user authentication. The Pages client itself is public static code, but it carries no data.
- Multi-thread/plural chat management (GOMAC is one continuous presence).
- Direct Home Assistant automation authoring or vehicle CAN-bus writes (later GOMAC Hub phases).
- Extracting a published shared npm package out of `BojuBot` up front (kept self-contained in `GOMAC` with clean module boundaries so extraction is straightforward later).
- Local LLM inference via Ollama (hardware/RAM tradeoffs tracked in `gomac-hub-spec.md`).

---

## 2. User Persona & Core Use Cases

**Users:** The van's travellers (Scott and Wendy) accessing the shared chat panel from a phone, laptop, or display Pi over Tailscale.

### Core User Stories
1. **Implicit Location Awareness:** *"What river is this?"* — The user asks without typing coordinates or a city name. GOMAC supplies current GPS coordinates automatically and uses `map-lookup` to identify the river in view.
2. **Local Discovery:** *"Find me a dive bar nearby"* or *"What's some good alt-culture in Montreal?"* — Puka Shell uses current GPS + web/map search and surfaces an inline Leaflet map pin or place card via `@@GOMAC`.
3. **Nature & Seasonal Context:** *"What types of trees am I seeing?"* — Reasoned from GPS region + current date/season (knowledge + search, no vision required).
4. **Reusable Skills:** The user triggers a saved skill via `/` slash menu or quick-action chip; the tour guide can also create and edit skills in its workspace.
5. **Continuous Presence:** Opening the UI on a phone and later on a laptop shows the same ongoing conversation and resumes the active `agy` thread transparently.
6. **One Address, Like the Dashboard:** The tour guide opens from the same GitHub Pages site as the dashboard. On a tailnet device it works normally; anywhere else it shows **Disconnected** and no data.
7. **Off-Grid Transparency:** When Starlink/internet is down, the UI displays an offline banner and rejects new cloud turns immediately, while past transcript history, local skills, and live MQTT GPS/status remain usable.

---

## 3. Functional Requirements

| ID | Requirement | Priority |
|---|---|---|
| **FR-1** | Publish the continuous, phone-first chat UI as a static client on GitHub Pages (`https://www.scottkirvan.com/GOMAC/tourguide/`, same model as `gomtuu-dashboard`), calling the backend API at `127.0.0.1:8092`, which is exposed privately via `tailscale serve` only. The backend also serves the same client same-origin on `:8092`. | Must |
| **FR-2** | Wrap `agy` CLI using `--input-format stream-json` and `--output-format stream-json`, resuming via `--conversation <id>`. | Must |
| **FR-3** | Subscribe directly to Mosquitto MQTT (`gomac-tourguide` account) for live GPS and van telemetry; inject current location/time context into every turn. | Must |
| **FR-4** | Intercept and strip `@@GOMAC` lines from `agy` output; dispatch browser UI actions and `"mode":"inject"` backend queries (with automatic follow-up turn). | Must |
| **FR-5** | Load Markdown skills (`*.md` / `SKILL.md` with YAML frontmatter) from `/var/lib/gomac-tourguide/skills/`, synced from repo starter skills without clobbering local edits. | Must |
| **FR-6** | Persist the continuous transcript and `agyConversationId` in `/var/lib/gomac-tourguide/sessions/` (`agy`'s internal SQLite store is not readable). | Must |
| **FR-7** | Implement `readonly` / `standard` / `full` permission modes (defaulting to `standard`, `full` selectable by user action in UI/API only) inside a `systemd` `StateDirectory` sandbox. | Must |
| **FR-8** | Detect upstream cloud unreachability, display an explicit offline indicator in the UI, and keep local transcript/skills/MQTT inspection working. | Must |
| **FR-9** | When the backend API is unreachable (e.g. the browser isn't on the tailnet), show a **Disconnected** state with no data, keep nothing from the conversation in browser storage, and retry in the background. | Must |

---

## 4. Non-Functional Requirements

- **Privacy & Security:** Strictly tailnet-only (`127.0.0.1:8092` + `tailscale serve`, never Funnel). `full` mode (`--dangerously-skip-permissions`) is available on explicit user request behind this tailnet boundary; `request-permission` can only offer elevation, never auto-switch. Workspace isolation is enforced at the OS level via a dedicated unprivileged user and `systemd` sandboxing (`ProtectSystem=strict`, `ProtectHome=yes`, `ReadWritePaths=/var/lib/gomac-tourguide`).
- **Trusted client origin (navigator decision, 2026-12-01):** the API trusts `https://www.scottkirvan.com`, where the Pages client lives, fully, Full mode included. Accepted risk, recorded so it isn't rediscovered later: every GitHub Pages site under the `ScottKirvan` account shares that origin, so any script on any of those sites, opened in a browser on the tailnet, can drive the tour guide, including in Full mode. All other cross-site requests stay rejected.
- **Sanitization:** Browser Markdown rendering (`marked` + `DOMPurify`, bundled locally) and `@@GOMAC` card fields must be sanitized/escaped with an `http:`/`https:` URL scheme allowlist.
- **Phone-First Usability:** Minimum 44px tap targets, no hover-only controls or tooltips, responsive single-column chat layout.
- **Reliability:** Long-running `systemd` unit (`gomac-tourguide.service`), resilient to MQTT reconnects, `agy` timeouts, and browser sleep/reconnects.
- **Modularity:** Clean separation between reusable harness modules and GOMAC-specific modules so a shared package with `BojuBot` is obvious.
