# Puka Shell Tour Guide — Web UI & HTTP/SSE API Spec

**Status:** Draft (Design Spec)

---

## 1. Web UI Design (Phone-First Continuous Chat)

The frontend is served as static HTML/CSS/JS from `public/` (with `marked`, `DOMPurify`, and `leaflet` bundled locally — zero external CDN dependency) and provides a **single continuous chat panel** shared across anyone on the tailnet (Scott and Wendy). Visual implementation requires a rendered mockup approved by the navigator before shipping (per `CLAUDE.md` rule 11).

### Phone-First Layout & Ergonomics
- **Single-Column Responsive Chat:** Designed primarily for mobile portrait screens, scaling cleanly to tablet/desktop. All interactive controls use ≥44px tap targets, with **no hover-only** information or actions.
- **Header Bar:**
  - Title (*Puka Shell*), live **GPS / Location pill** (from MQTT), and **Online / Offline status pill** (prominent offline banner when upstream cloud AI is unreachable).
  - **Reset Context** button (archives current transcript and starts a fresh `agy` `conversation_id`).
- **Message Stream:**
  - Continuous user/assistant bubbles; assistant Markdown is parsed by `marked` and sanitized by `DOMPurify`.
  - Collapsible **Thought / Tool / Lookup** indicators (`agy` tool calls and `"mode":"inject"` query steps).
  - Inline **`@@GOMAC` Bridge Cards:** Leaflet map (`show-map-pin`, with coordinate/link fallback offline) and escaped place cards (`show-place-card`), plus toast notices (`show-notice`).
- **Composer & Controls:**
  - Multiline input with `/` **Slash Menu** skill picker and one-tap `autorun` chips.
  - **Permission Mode** (`Read-only`, `Standard`, `Full access`) and **Model** selector.
  - **Send / Stop** button (aborts the active turn).

---

## 2. HTTP & SSE API Contract (`127.0.0.1:8092`)

### Read / Status Endpoints
- `GET /` — Serves `public/index.html` and locally bundled static assets.
- `GET /api/status` — `{ online, mqttConnected, gps, permissionMode, activeModel, turnActive, version }`.
- `GET /api/skills` — Parsed `SkillDef[]` from `/var/lib/gomac-tourguide/workspace/skills/`.
- `GET /api/models` — Available `agy` models (cached from `agy models`).
- `GET /api/chat` — Current continuous conversation metadata (`permissionMode`, `model`, `turnActive`) and transcript turns.

### Action / Turn Endpoints
- `POST /api/chat/message` — Starts an `agy` turn (`{ prompt, skillName?, params? }`). Returns `409 Conflict` if a turn is already active, or `503 Service Unavailable` immediately when offline.
- `POST /api/chat/abort` — Sends `SIGTERM` (then `SIGKILL` after 3s) to the active `agy` process and persists any partial reply.
- `POST /api/chat/reset` — Archives the current transcript and clears `agyConversationId`.
- `PATCH /api/chat/settings` — Updates `{ permissionMode?, model? }` (server-validated; `full` is only settable via this explicit user-initiated endpoint).

### Live Event Stream (`GET /api/stream`)
Server-Sent Events (SSE) pushing live updates:
- `status`: `{ online, mqttConnected, gps }`
- `turn_start` / `turn_done` / `turn_error`
- `thought_delta` / `text_delta`
- `tool_call` / `tool_result` / `lookup_result`
- `bridge_action` (`show-map-pin`, `show-place-card`, `show-notice`, `speak`, `request-permission`)
- `usage`: `{ inputTokens, cacheReadTokens, outputTokens }`

**Reconnect Recovery:** When a phone sleeps and SSE reconnects, the client re-fetches `GET /api/chat` to reconcile any missed deltas/turns before resuming live SSE rendering.
