# Puka Shell Tour Guide — Verification & Test Plan

**Status:** Draft (Design Spec)

---

## 1. Testing Strategy

Tests use Vitest + TypeScript (unit & integration) and Playwright (browser E2E), matching `gomtuu-dashboard` conventions so every layer runs deterministically in CI without live `agy` cloud calls or a live Mosquitto broker.

---

## 2. Unit Tests

- **`agy` Stream & Spawn Args (`antigravity.test.ts`):**
  - `buildAgySpawnArgs` for `readonly` / `standard` / `full`, `--agent gomac-tourguide` on turn 1 vs. omitted in `full` and on `--conversation` resume, and mid-session mode switches keeping the same conversation.
  - `parseAgyStream` replaying recorded `stream-json` fixtures from a pinned `agy` version (`agy` 1.5.x), covering `init`, `step_update` (`thought`, `text`, `tool`, `permission check failed`), and `result`.
- **Agent Sync & Permissions (`agyAgents.test.ts`):**
  - Custom agent definition generation (vehicle-agnostic config) and temp-dir sync.
- **`@@GOMAC` Action Parser (`actionParser.test.ts`):**
  - Stream-time extraction of `action` and `query` lines, stripping from visible Markdown, malformed line handling, and chunk-boundary buffering.
- **Skill Loader & Manifest Sync (`SkillLoader.test.ts`):**
  - Scanning `*.md` / `SKILL.md`, `required` params, `{{param}}` `@@GOMAC` prefix escaping, and `.manifest.json` hash sync (updating unmodified repo skills while preserving locally edited skills).
- **MQTT Context Builder (`MqttContextProvider.test.ts`):**
  - Parsing `gps/phone/*` topics, hemisphere-aware season + tz derivation, stale/missing GPS fallback, and raw-prompt-only transcript storage.

---

## 3. Integration & Server Security Tests

- **Mock `agy` Subprocess & `inject` Round-Trip (`harness.integration.test.ts`):**
  - Spawn a Node mock script replaying recorded `agy` 1.5.x `stream-json` output; verify `"mode":"inject"` triggers the follow-up turn with `[GOMAC QUERY RESULT]`, caps at 3 rounds, and handles query errors cleanly.
  - Verify per-turn lock (`409 Conflict` on concurrent message), turn timeout, and `SIGTERM`/`SIGKILL` abort saving partial replies.
- **HTTP / SSE Server (`server.test.ts`):**
  - Assert server binds **only** to `127.0.0.1:8092`.
  - Verify `/api/status`, `/api/chat`, `/api/skills`, `/api/stream`, `503` fast-fail when offline, and server-side permission enforcement (`full` only via explicit `PATCH /api/chat/settings`, never via `request-permission`).
  - Cross-origin: requests from `TOURGUIDE_ORIGIN` get `Access-Control-Allow-Origin` with that exact origin and `Vary: Origin` (including on `/api/stream`); `OPTIONS` preflights return the allowed methods and headers; cross-site `POST`/`PATCH` from the trusted origin succeed; cross-site requests from any other origin are rejected.

---

## 4. Browser E2E Tests (Playwright)

Matching `GOMAC`'s dashboard Playwright conventions (blocking service workers, mocking all external hosts such as OSM tile servers and Overpass):
- **Markdown & Card Sanitization:** Inject `<script>`, `onerror=`, and `javascript:` URLs in assistant Markdown and `@@GOMAC` cards; assert `DOMPurify` and card escaping strip them.
- **SSE Reconnect & Continuous Chat:** Simulate SSE drop/reconnect mid-turn and verify `GET /api/chat` reconciles the full reply.
- **Pages Client Model:** Serve the client from a different origin than the API (as GitHub Pages does) and verify the full chat flow works through the configured API base. With the API unreachable, verify the **Disconnected** state: no transcript, skills, GPS, or status rendered, composer disabled, and nothing from the conversation in `localStorage`.
- **Offline & Mobile Viewport:** Verify offline banner + disabled send state when offline, and phone-viewport layout (≥44px tap targets, no horizontal overflow).

---

## 5. TheFlea Deployment Verification Checklist

1. Build and run unit, integration, and E2E tests (`npm ci && npm run build && npm test`).
2. Verify `gomac-tourguide.service` runs as user `gomac-tourguide` with `ProtectSystem=strict`, `ProtectHome=yes`, and `ReadWritePaths=/var/lib/gomac-tourguide`.
3. Verify `ss -tlnp` shows `127.0.0.1:8092`, `tailscale serve status` exposes it on the tailnet, and **`tailscale funnel status` confirms Funnel does NOT cover port `8092`**.
4. Open `https://www.scottkirvan.com/GOMAC/tourguide/` on a tailnet device and verify it connects to the TheFlea API (granting Chrome's local-network permission once); open it with Tailscale off and verify **Disconnected** with no data.
5. Verify live `gps/phone/*` MQTT context, `"What river is this?"` `map-lookup` inject round-trip, Leaflet map pin rendering, and offline banner behavior.
