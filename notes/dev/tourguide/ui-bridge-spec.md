# Puka Shell Tour Guide — UI Bridge & Special Functions Spec

**Status:** Draft (Design Spec)

---

## 1. Protocol Overview

Adapted from `BojuBot`'s `@@BOJU` bridge ([UIBridge.ts](https://github.com/ScottKirvan/BojuBot/blob/main/src/UIBridge.ts), [actionParser.ts](https://github.com/ScottKirvan/BojuBot/blob/main/src/utils/actionParser.ts)), the agent emits single-line JSON directives prefixed with `@@GOMAC `:

- **UI Action:** `@@GOMAC {"action":"<name>", ...params}`
- **Backend Query:** `@@GOMAC {"query":"<name>", "mode":"inject", ...params}`

**Stream-Time Interception:** `actionParser` buffers incomplete lines during `step_update` streaming and inspects each complete line. Any line starting with `@@GOMAC ` is parsed, stripped from visible Markdown (`clean`), and routed to `TourGuideBridge`. Malformed lines are logged and stripped so raw protocol markers never appear in the chat UI.

---

## 2. Browser-Side UI Actions

| Action | Parameters | Behavior in Web UI |
|---|---|---|
| `show-map-pin` | `lat`, `lon`, `label`, `note?` | Renders an inline **Leaflet** map (bundled locally, OSM tiles) centered on `(lat, lon)` with a marker and tap-to-open external map link; falls back to coordinates + link when offline. |
| `show-place-card` | `name`, `category?`, `summary`, `lat?`, `lon?`, `url?` | Renders a structured card with HTML-escaped text and `url` restricted to `http:` / `https:`. |
| `speak` | `text` | Triggers browser `speechSynthesis` TTS playback when the user has audio enabled. |
| `show-notice` | `message`, `durationMs?` | Displays a non-blocking toast notification. |
| `request-permission` | `tool`, `reason` | Renders an inline prompt offering to switch to `full` mode; the user must explicitly tap to confirm (never auto-switches). |

---

## 3. Backend Queries & `"mode":"inject"` Round-Trip

| Query | Parameters | Backend Execution |
|---|---|---|
| `map-lookup` | `lat`, `lon`, `radiusMeters?`, `featureTypes?` | Queries OpenStreetMap Overpass API around `(lat, lon)` for nearby rivers, roads, parks, and landmarks (timeout `8_000` ms). |
| `mqtt-snapshot` | `topics?` | Returns current cached MQTT state (GPS, motion, telemetry) from `MqttContextProvider`. |
| `note-search` | `text` | Searches `/var/lib/gomac-tourguide/notes/*.md` in-process without needing shell `grep`. |

### Round-Trip Execution Rules
1. During a turn, `actionParser` collects any `{"query":..., "mode":"inject"}` lines emitted by `agy`.
2. When that `agy` turn finishes (`result`), if inject queries were collected and `injectRound < 3` (max **3 rounds** per user prompt):
   - `TourGuideBridge` executes the queries in parallel.
   - Emits a `lookup_result` SSE event so the UI shows a collapsible lookup step inside the same assistant response.
   - `SessionCoordinator` automatically spawns a follow-up `agy` turn (`--conversation <agyConversationId>`) with stdin:
     ```text
     [GOMAC QUERY RESULT]
     <JSON array of { query, ok, data | error }>
     ```
3. If a query fails (e.g., Overpass timeout or offline), `ok: false, error: "<reason>"` is injected so `agy` can explain the gap honestly instead of retrying indefinitely.
4. If `injectRound === 3` is reached, no further auto-turns are spawned and a notice is appended.

---

## 4. Safety & Sanitization

- All `@@GOMAC` card text fields (`label`, `note`, `name`, `category`, `summary`, `message`) are HTML-escaped before DOM insertion.
- `url` fields are validated against `^https?://` (all other schemes, including `javascript:` and `data:`, are dropped).
- `request-permission` only *offers* elevation; mode changes happen strictly via explicit user action on `PATCH /api/chat/settings`.
