# GOMAC Dashboard (As-Built)

The GOMAC Dashboard (`src/tools/gomtuu-dashboard/`) is a lightweight, read-only Node.js telemetry server and static Progressive Web App (PWA) for **Gomtuu**. The server runs on **TheFlea** (the van's Raspberry Pi 5 compute hub), aggregates live readings from Mosquitto MQTT and Open-Meteo, and exposes redacted and unredacted HTTP/SSE endpoints over Tailscale.

> **Open the live dashboard:** <a href="/GOMAC/dashboard/" target="_blank" rel="noopener noreferrer">Launch Dashboard</a>

---

## System Architecture

```mermaid
flowchart LR
  subgraph TheFlea["TheFlea (Raspberry Pi 5)"]
    Victron["victron-ble-monitor.py\n(continuous BLE scan)"]
    GPS["Phone GPS Bridge\n(via Home Assistant)"]
    Ping["ping-monitor\n(1 min RTT / success)"]
    Pandora["pianobar integration\n(Now Playing)"]
    Starlink["Starlink telemetry"]

    MQTT["Mosquitto Broker\n127.0.0.1:1883"]

    Victron -->|"victron-ble/#"| MQTT
    GPS -->|"gps/phone/#"| MQTT
    Ping -->|"ping-monitor/#"| MQTT
    Pandora -->|"gomac/pandora/state/#"| MQTT
    Starlink -->|"starlink/power_w\nstarlink/availability"| MQTT

    Server["gomac-dashboard (Node.js)\nIn-memory stores + JSON history"]
    MQTT -->|"qos 0 subscribe"| Server
    OpenMeteo["Open-Meteo API\n(15 min poll)"] <-->|"HTTPS"| Server

    PubPort["Public Listener\n127.0.0.1:8090\n(redacted position)"]
    PrivPort["Private Listener\n127.0.0.1:8091\n(full position)"]

    Server --> PubPort
    Server --> PrivPort

    Funnel["Tailscale Funnel\n:8443 (Public Internet)"]
    Serve["Tailscale Serve\n:8091 (Tailnet Only)"]

    PubPort --> Funnel
    PrivPort --> Serve
  end

  Browser["Browser / PWA\n(GitHub Pages /GOMAC/dashboard/)"]
  Funnel -->|"GET /snapshot.json & /stream"| Browser
  Serve -->|"Preferred if on tailnet"| Browser
```

---

## How the Server Hooks Into TheFlea

Because MQTT requires a persistent broker connection and Mosquitto on TheFlea binds strictly to `127.0.0.1`, the dashboard runs as a small Node.js process on TheFlea (`src/tools/gomtuu-dashboard/src/index.ts`) rather than pure static hosting. It is a **read-only consumer** — it never publishes MQTT commands or registers Home Assistant discovery topics.

### 1. Mosquitto MQTT Broker (`mqttClient.ts`)

The server connects to `MQTT_HOST:MQTT_PORT` (default `127.0.0.1:1883`) using a unique per-process client ID (`gomac-dashboard-<hostname>-<random>`) so secondary or preview instances never kick production off the broker. It subscribes (`qos: 0`) to five topic trees:

| Topic Filter | Producer on TheFlea | What the Server Updates |
|---|---|---|
| `victron-ble/#` | `victron-ble-monitor.py` (continuous; publishes on change, about once a second per device) | Per-device readings (`victronState.ts`), `power` summary, 10s-bucketed 48h `powerHistory`, all-time `solarPeak`, and `energyFlows`. |
| `gomac/pandora/state/#` | `src/integrations/pianobar` telemetry adapter | `nowPlaying` state (title, artist, album, station, rating, song duration/played ms). |
| `gps/phone/#` | Phone GPS → MQTT bridge (via Home Assistant) | `position` (`latitude`, `longitude`, `accuracy_m`, `altitude_m`, `speed_mps`, `course_deg`). |
| `ping-monitor/#` | `ping-monitor` (minutely checks to `8.8.8.8`, `1.1.1.1`, gateway) | `connectivity` per-target status and an in-memory RTT / success history ring buffer. |
| `starlink/power_w`, `starlink/availability` | Starlink dish collector | Starlink draw watts (with 2-minute peak tracking) and availability for energy flow balancing. |
| `starlink/state_1m`, `starlink/ping_drop_pct_1m`, `starlink/latency_ms_1m`, `starlink/outages_15m`, `starlink/outages_15m_count`, `starlink/outages_15m_s` | Starlink dish collector (windowed, from the dish's own history) | `snapshot.starlink.state1m`, `pingDropPct1m`, `latencyMs1m`, `outages15mByCause`, `outages15mCount`, `outages15mS`. The latency/drop chart history records the 1-minute values, not the single-sample `latency_ms`/`ping_drop_pct`. |

### 2. Local State Persistence (`history.ts`, `solarPeak.ts`)

To survive server restarts without losing the trend chart or solar peak scale, the server persists two JSON files relative to its working directory:

* **`data/power-history.json`** (`POWER_HISTORY_STATE_FILE`): Stores 10-second power buckets (up to 48 hours) and is flushed every 60 seconds and on `SIGTERM`/`SIGINT`.
* **`data/solar-peak.json`** (`SOLAR_PEAK_STATE_FILE`): Tracks the highest solar wattage ever observed (`watts`, `at`) so the solar gauge ring and chart Y-axis scale consistently.

### 3. Open-Meteo Weather Poller (`weather.ts`)

Once a live GPS fix (`latitude`, `longitude`) arrives from `gps/phone/#`, `startWeatherPoller()` queries `https://api.open-meteo.com/v1/forecast` directly using the van's real coordinates (bypassing Home Assistant's `weather.home` so weather always tracks Gomtuu's actual location without needing an HA long-lived token):

* Polls every **15 minutes** (`WEATHER_POLL_INTERVAL_MS`).
* On failure (e.g., offline), retries with exponential backoff (`1m → 2m → 4m → 8m → 15m`) while preserving the last good forecast and age.

### 4. Dual-Port HTTP Isolation & Tailscale Exposure (`server.ts`)

The Node process starts **two separate HTTP servers**, both bound strictly to loopback (`127.0.0.1`) as required by Tailscale Serve/Funnel:

1. **Public Port (`HTTP_PORT=8090`) → Tailscale Funnel (`:8443`)**:
   * Serves `redactPositionForPublic(snapshot)` and `coarsenPosition(position)`.
   * Rounds `latitude`/`longitude` to 1 decimal place (~11 km), rounds speed and course to whole numbers, flags `"coarse": true`, drops `accuracyM` and `altitudeM`, and strips `weather.sourceLatitude`/`sourceLongitude`.
2. **Private Port (`HTTP_PRIVATE_PORT=8091`) → Tailscale Serve (`:8091`)**:
   * Serves the full, unredacted `DashboardSnapshot` and full-precision `/stream` exclusively to devices authenticated on the Tailscale tailnet.

> **Why two ports instead of two URL paths?** Tailscale's `serve` and `funnel` do not reliably mix per-path rules on a single backend port (the last command wins for the port), so port-level separation is the load-bearing privacy boundary.

### 5. HTTP Endpoints & Live SSE Stream (`server.ts`, `liveStream.ts`)

Both listeners expose the same routes (with `Access-Control-Allow-Origin: *` on `/snapshot.json` so the GitHub Pages frontend can fetch cross-origin):

* **`GET /snapshot.json`** (`Cache-Control: no-store`): Full JSON snapshot polled by the frontend every 10 seconds.
* **`GET /stream`** (`text/event-stream`): One-way Server-Sent Events stream emitting `event: live` (`v: 1`) whenever `power`, `position`, or `flows` change, sampled at up to `LIVE_STREAM_HZ` (default `4 Hz`) with 15-second keep-alive comments. Capped at `LIVE_STREAM_MAX_CLIENTS` (default `20`) per port; excess clients receive `503` and fall back to 10-second polling.
* **`GET /*`**: Static frontend assets from `public/` (with content-hashed `?v=...` cache-busting stamps managed by `assetStamps.ts`).

---

## Frontend Hosting & Client Behavior

* **Deployment**: The VitePress docs build includes `docs/public/dashboard` (a symlink to `src/tools/gomtuu-dashboard/public/`), publishing the PWA at `https://www.scottkirvan.com/GOMAC/dashboard/`.
* **Dual-Endpoint Auto-Discovery (`config.js`, `app.js`)**: At startup, the browser probes the private tailnet URL (`:8091`, 3s timeout) first; if unreachable, it falls back to the public Funnel URL (`:8443`) and keeps retrying the tailnet in the background.
* **Client-Side Geocoding & Solar Math (`location.js`, `render.js`)**: Resolves human-readable location labels and IANA timezones via BigDataCloud (cached per `0.1°` cell) and computes solar azimuth/inclination client-side.
* **Offline Snapshot Cache (`snapshotCache.js`)**: Saves the latest valid snapshot and resolved location to `localStorage` so reopening the dashboard when Gomtuu is offline displays the last recorded readings (`offline · cached · <age>`) instead of blank cards.

---

## Server Environment Variables (`config.ts`)

| Variable | Default | Description |
|---|---|---|
| `MQTT_HOST` | `127.0.0.1` | Mosquitto broker hostname |
| `MQTT_PORT` | `1883` | Mosquitto broker port |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | *unset* | Optional MQTT broker credentials |
| `MQTT_CLIENT_ID` | `gomac-dashboard-<host>-<hex>` | Unique MQTT session ID |
| `VICTRON_TOPIC_FILTER` | `victron-ble/#` | Victron BLE topic subscription |
| `PANDORA_TOPIC_PREFIX` | `gomac/pandora/state` | Pandora Now Playing prefix |
| `POSITION_TOPIC_PREFIX` | `gps/phone` | Phone GPS topic prefix |
| `CONNECTIVITY_TOPIC_FILTER` | `ping-monitor/#` | Ping monitor topic subscription |
| `HTTP_HOST` | `127.0.0.1` | Bind address for both HTTP listeners |
| `HTTP_PORT` | `8090` | Public (redacted) HTTP port for Tailscale Funnel |
| `HTTP_PRIVATE_PORT` | `8091` | Private (full) HTTP port for Tailscale Serve |
| `WEATHER_POLL_INTERVAL_MS` | `900000` (15 min) | Open-Meteo poll interval |
| `SOLAR_PEAK_STATE_FILE` | `data/solar-peak.json` | Persisted all-time solar peak file |
| `POWER_HISTORY_STATE_FILE` | `data/power-history.json` | Persisted 48h power history file |
| `LIVE_STREAM_HZ` | `4` | Max SSE sample rate (Hz) |
| `LIVE_STREAM_MAX_CLIENTS` | `20` | Max concurrent SSE clients per port |
