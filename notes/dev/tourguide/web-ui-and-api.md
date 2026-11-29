# Puka Shell Tour Guide — Web UI & HTTP/SSE API Spec

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. Web UI Design (`BojuBot` Chat Window Parity)

The frontend is served as static HTML/CSS/JS from `public/` (matching `gomtuu-dashboard`'s zero-framework Node static pattern) and replicates `BojuBot`'s chat window ergonomics, adapted for mobile/tablet/desktop browsers over Tailscale:

### Core UI Elements
- **Header Bar:**
  - Service title (*Puka Shell Tour Guide*) + live **GPS / Location pill** (from MQTT, e.g., `45.50°N, 73.57°W`) + **Connectivity indicator** (`Online` vs. `Offline — cloud AI unavailable`).
  - **Session Drawer toggle** (switch between past conversations, start a new chat).
- **Message Stream:**
  - User and assistant message bubbles with Markdown rendering.
  - Collapsible **Thought / Tool-Call indicators** showing `agy` tool activity (`search_web`, `read_file`, etc.) in real time.
  - Inline **UI-Bridge Cards** rendered from `@@GOMAC` actions (`show-map-pin`, `show-place-card`) and non-blocking toast **Notices** (`show-notice`).
- **Composer & Controls:**
  - Multiline prompt input with `/` **Slash Menu** autocomplete for skills.
  - **Permission Mode selector** (`Read-only`, `Standard`, `Full access`) and **Model selector** (populated from `agy models`).
  - **Send / Stop** button (aborts the active `agy` turn).

---

## 2. HTTP & SSE API Contract

All endpoints bind to `127.0.0.1:<port>` and are exposed only via Tailscale Serve.

### Read / Status Endpoints
- `GET /` — Serves `public/index.html` and static assets.
- `GET /api/status` — Returns `{ online, mqttConnected, gps, permissionMode, activeModel, version }`.
- `GET /api/skills` — Returns parsed `SkillDef[]` from `<TOURGUIDE_WORKSPACE>/skills/`.
- `GET /api/models` — Returns available `agy` models (cached from `agy models`).
- `GET /api/sessions` — Lists persisted sessions from `sessions/index.json`.
- `GET /api/sessions/:id` — Returns full session metadata + transcript turns.

### Action / Turn Endpoints
- `POST /api/sessions` — Creates a new session (`{ permissionMode?, model? }`).
- `POST /api/sessions/:id/message` — Starts an `agy` turn (`{ prompt, skillName?, permissionMode?, model? }`). Rejects immediately with `503` + structured offline error if cloud connectivity is unavailable.
- `POST /api/sessions/:id/abort` — Terminates the active `agy` subprocess for that session.
- `PATCH /api/sessions/:id` — Updates session settings (`permissionMode`, `model`, `title`).

### Live Event Stream (`GET /api/stream`)
Server-Sent Events (SSE) pushing real-time updates to connected browsers:
- `status`: `{ online, mqttConnected, gps }`
- `turn_start`: `{ sessionId, turnId }`
- `thought_delta` / `text_delta`: `{ sessionId, text }`
- `tool_call` / `tool_result`: `{ sessionId, toolId, name, parameters?, output?, denied? }`
- `bridge_action`: `{ sessionId, action }` (e.g., `show-map-pin`, `show-place-card`, `show-notice`, `speak`)
- `usage`: `{ sessionId, inputTokens, cacheReadTokens, outputTokens }`
- `turn_error`: `{ sessionId, errorCode, message }`
- `turn_done`: `{ sessionId, agyConversationId, clean }`
