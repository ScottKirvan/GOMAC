# Puka Shell Tour Guide — UI Bridge & Special Functions Spec

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. Protocol Overview

Adapted from `BojuBot`'s `@@BOJU` bridge ([UIBridge.ts](file:///e:/1/GitRepos/ScottKirvan/BananaPants/07_GitRepos/BojuBot/src/UIBridge.ts), [actionParser.ts](file:///e:/1/GitRepos/ScottKirvan/BananaPants/07_GitRepos/BojuBot/src/utils/actionParser.ts)), the agent emits single-line JSON directives prefixed with `@@GOMAC `:

```text
@@GOMAC {"action":"show-map-pin","lat":45.5017,"lon":-73.5673,"label":"Saint Lawrence River"}
```

- **Stream-Time Interception:** `actionParser` scans completed lines during `step_update` streaming. Any line starting with `@@GOMAC ` is parsed, stripped from the visible chat markdown (`clean`), and routed to `TourGuideBridge`. Malformed lines are logged and stripped so raw protocol markers never leak into the UI.
- **Two Categories:**
  1. **Browser UI Actions** — forwarded over SSE to the active web client(s) to render rich UI or trigger client behavior.
  2. **Backend / Van Queries** — executed on TheFlea by the Node backend (e.g., MQTT state, map reverse-lookup) and optionally injected back into the conversation.

---

## 2. Browser-Side UI Actions

| Action | Parameters | Behavior in Web UI |
|---|---|---|
| `show-map-pin` | `lat`, `lon`, `label`, `note?` | Renders an interactive map pin / link card inline in the chat or side panel. |
| `show-place-card` | `name`, `category?`, `summary`, `lat?`, `lon?`, `url?` | Renders a structured recommendation card (e.g., dive bar, trailhead, campsite). |
| `speak` | `text` | Triggers browser-side TTS / audio playback (when user audio is enabled). |
| `show-notice` | `message`, `durationMs?` | Displays a non-blocking toast notification. |
| `open-view` | `view` (`"chat" \| "notes" \| "telemetry" \| "skills"`) | Switches or opens a panel in the web UI. |
| `request-permission` | `tool`, `reason` | Prompts the user to elevate permission mode for the next turn (confirm-first). |

---

## 3. Backend / Van Queries & Spatial Lookups

| Query | Parameters | Behavior on Backend |
|---|---|---|
| `mqtt-snapshot` | `topics?` | Reads current cached MQTT values (GPS, battery, tanks, weather) from `MqttContextProvider`. |
| `map-lookup` | `lat`, `lon`, `radiusMeters?`, `featureTypes?` | Queries a geocoding / OpenStreetMap Overpass-style lookup (or local cache) to identify rivers, roads, parks, and landmarks around `(lat, lon)`. |
| `note-search` | `text`, `folder?` | Searches local notes in the Puka Shell project space without needing shell `grep`. |

### Query Execution Pattern (`mode: "inject"`)
Following `BojuBot`'s query pattern:
- When the agent emits a `query` line with `"mode":"inject"`, the backend executes the query and either streams the result card to the UI or injects the structured result into a follow-up turn so the agent can answer accurately (e.g., *"You're looking at the Saint Lawrence River, ~350m south of your current position."*).

---

## 4. Permission Gating & Safety

- **Mode Enforcement:** Any bridge action that mutates state outside the chat UI (future HA/MQTT commands, file deletes/moves) checks `permissionMode` (`readonly` / `standard` / `full`) before executing — matching `BojuBot`'s `bridgeActionAllowed` guard.
- **Confirm-First Protocol:** Destructive or state-changing actions must ask in natural language and wait for explicit user confirmation on the next turn before emitting the action.
- **Allowlist / Denylist:** Future system commands use an explicit allowlist/denylist with user confirmation for unlisted commands.
