# Puka Shell Tour Guide — Web UI & HTTP/SSE API Spec

**Status:** Draft (Design Spec)

---

## 1. Web UI Design (Phone-First Continuous Chat)

The frontend is static HTML/CSS/JS in `public/` (with `marked`, `DOMPurify`, and `leaflet` bundled locally — zero external CDN dependency) and provides a **single continuous chat panel** shared across anyone on the tailnet (Scott and Wendy). It follows `BojuBot`'s Obsidian stylesheet model (`styles.css` consumes standard Obsidian theme CSS variables such as `--background-primary`, `--text-normal`, `--background-modifier-border`, and `--interactive-accent`), with **GitHubDHC** (`public/themes/github-dhc.css`, supporting both `body.theme-dark` and `body.theme-light` via `Auto` / `Dark` / `Light` theme selection) as the default theme. Visual implementation requires a rendered mockup approved by the navigator before shipping (per `CLAUDE.md` rule 11).

### Hosting: Same Service/Client Model as the Dashboard
- **Primary entry point:** GitHub Pages at `https://www.scottkirvan.com/GOMAC/tourguide/`, published the same way as `gomtuu-dashboard` (a `docs/public/tourguide` symlink to the package's `public/`, deployed by the docs workflow). The Pages copy must include the bundled `marked`, `DOMPurify`, and `leaflet` files; it may not fall back to a CDN.
- **API base:** a committed `public/config.js` sets `GOMAC_TOURGUIDE_API_BASE` (default `https://theflea.tail6388a4.ts.net:8092`). A blank value means same-origin, which is what the copy served by the backend on `:8092` uses. Every `fetch` and the `EventSource` go through this base.
- **No public backend:** there is no Funnel endpoint and no redacted public view. The base always points at the tailnet-only API.
- **Browser permission:** Chrome asks for permission before a public page can reach a tailnet (private-network) address; the first visit on each browser shows that prompt, as with the dashboard.

### Connection States
- **Disconnected** — the API base is unreachable (not on the tailnet, Tailscale off, TheFlea down, or the browser permission not granted). The page shows "Disconnected — connect to the tailnet", renders **no** transcript, skills, GPS, or status, disables the composer, and retries in the background. Nothing from the conversation is cached in browser storage, so nothing appears off the tailnet.
- **Offline** — the API is reachable but upstream cloud AI is not (FR-8). The transcript and local features stay available; new turns are rejected.
- **Online** — normal operation.

### Phone-First Layout & Ergonomics
- **Single-Column Responsive Chat:** Designed primarily for mobile portrait screens, scaling cleanly to tablet/desktop. All interactive controls use ≥44px tap targets, with **no hover-only** information or actions.
- **Header Bar:**
  - Title (*Tour Guide*), live **GPS / Location pill** (from MQTT), and **Online / Offline status pill** (prominent offline banner when upstream cloud AI is unreachable).
  - **Reset Context** button (archives current transcript and starts a fresh `agy` `conversation_id`).
- **Message Stream:**
  - Continuous user/assistant bubbles; assistant Markdown is parsed by `marked` and sanitized by `DOMPurify`.
  - Collapsible **Thought / Tool / Lookup** indicators (`agy` tool calls and `"mode":"inject"` query steps).
  - Inline **`@@GOMAC` Bridge Cards:** Leaflet map (`show-map-pin`, with coordinate/link fallback offline) and escaped place cards (`show-place-card`), plus toast notices (`show-notice`).
- **Composer & Controls:**
  - Multiline input with `/` **Command Palette** (`/` button with dedicated search box, or inline `/` filtering, supporting `ArrowUp`/`ArrowDown`/`Enter`/`Escape`) and one-tap `autorun` skill chips.
  - **Built-in Commands (mirrored from `BojuBot`):**
    - *Working:* `Stop reply` (while a turn is active), `Switch model`, `Switch mode`, `Usage` (queries `GET /api/usage` and renders a `.usage-card` with Antigravity plan limits formatted in browser-local time + session token counts), `New session`, `Copy last response`, `Copy conversation`, `Export session` (Markdown download), `Attach URL`, `Reload skills`, `Audit instructions file` (resets session and audits `INSTRUCTIONS.md`), `Help`.
    - *Stubs (not yet supported or Obsidian-specific):* `Switch effort`, `Show sessions`, `Attach file`, `Open context file`, `Refresh context`, `Open settings`, `Report a problem`.
  - **Permission Mode** (`Read-only`, `Standard`, `Full access`) and **Model** selector.
  - **Send / Stop** button (aborts the active turn).

---

## 2. HTTP & SSE API Contract (`127.0.0.1:8092`)

### Read / Status Endpoints
- `GET /` — Serves `public/index.html` and locally bundled static assets same-origin on `:8092` (the Pages copy is the primary entry point).
- `GET /api/status` — `{ online, mqttConnected, gps, permissionMode, activeModel, turnActive, version }`.
- `GET /api/skills` — Parsed `SkillDef[]` from `/var/lib/gomac-tourguide/workspace/skills/`.
- `GET /api/models` — Available `agy` models (cached from `agy models`).
- `GET /api/usage` — Antigravity plan usage report (`agy --output-format json --print /usage`, epoch `1970-01-01` reset times omitted, ISO timestamps formatted client-side); returns `409 Conflict` while a turn is active.
- `GET /api/chat` — Current continuous conversation metadata (`permissionMode`, `model`, `turnActive`) and transcript turns.

### Action / Turn Endpoints
- `POST /api/chat/message` — Starts an `agy` turn (`{ prompt, skillName?, params?, audioEnabled? }`). When `audioEnabled` is `true`, `[GOMAC SPEAKING MODE]` is included so the agent emits both written Markdown and a `@@GOMAC {"action":"speak",...}` directive. Returns `409 Conflict` if a turn is already active, or `503 Service Unavailable` immediately when offline.
- `POST /api/chat/abort` — Sends `SIGTERM` (then `SIGKILL` after 3s) to the active `agy` process and persists any partial reply.
- `POST /api/chat/reset` — Archives the current transcript and clears `agyConversationId`.
- `PATCH /api/chat/settings` — Updates `{ permissionMode?, model? }` (server-validated; `full` is only settable via this explicit user-initiated endpoint).

### Cross-Origin Access (Pages Client)
- The trusted client origin is configured by `TOURGUIDE_ORIGIN` (default `https://www.scottkirvan.com`).
- Every `/api/*` route, including `/api/stream`, answers requests from that exact origin with `Access-Control-Allow-Origin: <origin>` (never `*`) and `Vary: Origin`. No cookies or credentials are used.
- `OPTIONS` preflights from the trusted origin are answered with the allowed methods (`GET`, `POST`, `PATCH`) and the `content-type` header.
- Mutation checks: a cross-site `POST`/`PATCH` is accepted only when its `Origin` exactly equals `TOURGUIDE_ORIGIN`; every other cross-site request is rejected as before. The JSON content-type requirement still applies.
- Trust level (navigator decision, 2026-12-01): the trusted origin may do everything the same-origin client can, Full mode included. The accepted risk is recorded in the PRD's non-functional requirements.

### Live Event Stream (`GET /api/stream`)
Server-Sent Events (SSE) pushing live updates:
- `status`: `{ online, mqttConnected, gps }`
- `turn_start` / `turn_done` / `turn_error`
- `thought_delta` / `text_delta`
- `tool_call` / `tool_result` / `lookup_result`
- `bridge_action` (`show-map-pin`, `show-place-card`, `show-notice`, `speak`, `request-permission`)
- `usage`: `{ inputTokens, cacheReadTokens, outputTokens }`

**Reconnect Recovery:** When a phone sleeps and SSE reconnects, the client re-fetches `GET /api/chat` to reconcile any missed deltas/turns before resuming live SSE rendering.
