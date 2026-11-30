# GOMAC Dashboard

A small web dashboard for Gomtuu's live telemetry: subscribes to Mosquitto,
polls Open-Meteo, and serves a plain JSON snapshot (`GET /snapshot.json`)
that the static frontend polls every 10s and re-renders. The fast-changing
readings (battery current, solar power, voltage, GPS speed and heading) also
stream live over Server-Sent Events (`GET /stream`, see "Live stream"
below), a one-way push. There's no WebSocket: the viewer is read-only, so
nothing needs to travel back to the server. Something still has to hold the live MQTT
connection (that's inherent to MQTT, not a choice), so this remains a small
Node process, not something GitHub Pages could serve on its own end to end.

Not a bridge daemon in the `src/integrations/<adapter>/` sense (it doesn't
publish anything or expose Home Assistant MQTT discovery) — it's a
read-only consumer of what those adapters already publish, so it lives
under `src/tools/` instead.

## PWA

The frontend is installable: `manifest.webmanifest` and `sw.js` (a
shell-only service worker) make it addable to a phone's home screen and
launchable like an app. The service worker never caches `/snapshot.json`
or `/stream` — those always hit the network, or fail outright offline,
rather than ever serving stale telemetry as if it were current. Static
files (HTML/CSS/JS/icons) are cached network-first as they're visited, so
the shell still opens offline after at least one successful load.

Icons live in `public/img/icons/`, generated from `assets/media/gomac-logo.png`
(the GOMAC wordmark). The large PWA icons (192/512/apple-touch) use the
full illustration; the small favicon sizes (16/32/48, `favicon.ico`) use a
tighter crop on just part of the oval badge instead — the full illustration's
fine linework turns to an illegible blur below about 48px, where a bolder,
closer-cropped mark still reads as *something*. `favicon.ico` is a single
file combining the 16/32/48 PNGs, for browsers that request it by convention
rather than reading the `<link rel="icon">` tags.

`icon-maskable-{192,512}.png` are separate from the regular `icon-{192,512}.png`
files, per the manifest `purpose: "maskable"` spec: Android/Chrome crops an
installed icon to whatever mask shape the launcher uses (circle, squircle,
etc.), and without a maskable icon it shrinks the regular one defensively to
guess at a safe margin — which is what made the icon look oddly small and
padded once actually installed, even though the underlying file filled its
canvas edge to edge. The maskable files are the same logo scaled down and
centered on an opaque white background so the artwork stays within the
spec's safe zone (a circle at 40% of the icon's width as radius) — content
outside that circle is fair game for any mask shape to crop. The scale
factor (0.65x of the logo's actual content bounds) is chosen deliberately
tighter than a strict diagonal-safe fit: at the small sizes these icons
actually render, filling more of the circle reads better than guaranteeing
zero clipping under every possible mask shape, so the tube's tip and pins
can brush the edge of the safe zone. Regenerate both together if the logo
changes.

## Running it

```
npm install
npm run dev           # tsx, reads MQTT_HOST/MQTT_PORT/HTTP_PORT from env, defaults to 127.0.0.1:1883 / :8090
npm run dev:mock      # local mock server on :8190 / :8191 with same-origin config.js (no MQTT needed)
npm run typecheck     # tsc --noEmit (src/)
npm run typecheck:e2e # tsc -p tsconfig.e2e.json --noEmit (dev/ + e2e/)
npm test              # vitest unit/integration suite
npx playwright install --only-shell chromium
npm run test:e2e      # Playwright Chromium E2E suite (desktop + mobile viewports)
```

Mosquitto on TheFlea is currently bound to `127.0.0.1` only (see
`notes/dev/compute-hub-current-state.md`), so this only sees real data when
it's actually running on TheFlea itself. Locally it'll start fine and show
empty state until it can reach a broker with real traffic.

## What's actually live vs. not

| Panel | Status | Source |
|---|---|---|
| Power Gauge: Battery gauge | **live** | `victron-ble/<mac>/<metric>`. Rings: battery power (outer; current × voltage, 0 W at the top, charge clockwise in green, draw counter-clockwise in red, full ring ±`BATTERY_POWER_FULL_SCALE_W` = 400 W), state of charge (middle), and energy produced by all charge sources since an hour before sunrise (inner, full ring `PRODUCED_FULL_SCALE_WH` = 1 kWh; summed from the chart's `producedWh`). Centre: Wh remaining (Ah remaining × `BATTERY_NOMINAL_V` = 12.8 V, the LiFePO4 bank's nominal voltage), produced Wh, battery watts. |
| Power Gauge: Charge and Draw gauges | **live** | `snapshot.victron.flows` / the live stream's `flows`, worked out in `src/energyFlows.ts`. Charge rings: solar (battery side), alternator, shore. Draw rings: Starlink (`starlink/power_w`, with its 2-minute peak as a dot), the solar charger's load output, and the ghost load. Each ring is full at its device's rated maximum (`FLOW_RINGS` in `public/app.js`); the watts are in each key entry's tooltip. All rings are gradient arcs: each ring's soft-to-vivid colour pair comes from its base colour in `style.css` via `gradientPair` in `public/color.js`. |
| SOC ring center readout (Ah remaining) | **live** | `power.consumedAh` (BMV-712's `consumed_ah`, newly captured in `victronState.ts`) against a `BATTERY_CAPACITY_AH` (200Ah) nominal pack assumption in `public/app.js` -- deliberately not derived from `soc`%, since the two don't necessarily agree (the BMV-712's own internally configured capacity setting may differ from 200Ah). Falls back to a soc%-derived estimate, flagged as such in the number's tooltip, only if `consumed_ah` itself isn't being reported. The ring's fill is unchanged and still driven by `soc`% directly. |
| Solar input & energy banked chart | **live** | Spans an hour before sunrise to now, stopping an hour after sunset. Until an hour before sunrise, it shows the previous day's span (sun times from Open-Meteo, `past_days=1`; without them, the last 12 hours). Solar power (W) on the left scale; energy charged into the battery since the span started (Wh, charging only, not net of draw) on the right. The snapshot carries the span as `victron.chart` (`start`, `end`, and 1-minute points). Readings are merged into 10-second buckets. 48 hours are kept and saved to `POWER_HISTORY_STATE_FILE` (default `data/power-history.json`, relative to the working directory, gitignored) every minute and on shutdown, so restarts don't blank the chart. Battery power is voltage × current, since the BMV-712 shunt doesn't report power itself. Each bucket also records the energy charged into the battery during it (`chargedWh`, charging only), counted by elapsed time at the latest battery power while the battery monitor is online (gaps of over 60s with no Victron messages at all aren't counted). |
| Device cards | **live** | same, one VictronConnect-style card per device: photo, name, model, online/offline, key readings as tiles, every other metric behind an expand arrow |
| Now Playing | **live** | `gomac/pandora/state/<metric>` (verified against `src/integrations/pianobar/src/telemetry.ts`) |
| Position (speed, heading, coords) | **live** | `gps/phone/<metric>` (phone GPS, rides HA's MQTT connection) |
| Connectivity (ping success, RTT) | **live** | `ping-monitor/<target>/<metric>`, sampled into an in-memory ring buffer |
| Weather & Sun (conditions, wind, 4-day forecast) | **live** | Open-Meteo, polled against the live `gps/phone` coordinates |

Every panel is live now. Position and Connectivity were confirmed live by
the IT-side agent handling TheFlea; Weather uses Open-Meteo (Scott's call
over HA's `weather.home` — see below for why) polled every 15 minutes by
default (`WEATHER_POLL_INTERVAL_MS`) once a GPS fix is known. After a
restart, the first fetch happens within about 10 seconds of the first
fix. When a fetch fails (for example, no internet), it retries after 1,
2, 4, 8, then 15 minutes, and the panel keeps the last good weather with
its age. The journal logs only when fetching starts failing and when it
recovers.

## Live stream

`GET /stream` on both ports is a Server-Sent Events stream of `live` events,
whose `data` is JSON:

```json
{ "v": 1, "t": 1792243397203,
  "power": { "current": -4.3, "solarPower": 59, "voltage": 13.29 },
  "position": { "latitude": 44.37, "longitude": -64.32, "speedMps": 5.4, "courseDeg": 271 } }
```

- `v` is the format version, bumped on any incompatible change. Consumers
  should ignore fields they don't know. Missing values are omitted.
- `t` is the server time the event was sent, in ms since the epoch. The
  page's header clock shows the newest `t` or snapshot `serverTime` it has
  received, so it updates as often as any data does.
- On the public port, `position` is approximate: coordinates rounded to 1
  decimal place (about 11 km), speed and heading to whole numbers, and
  `"coarse": true`. `/snapshot.json` on that port uses the same rounding.
- Values are sampled at up to `LIVE_STREAM_HZ` times a second (default 4)
  and sent only when something changed. A new connection gets the current
  values right away. Keep-alive comments go out every 15s.
- Each port accepts up to `LIVE_STREAM_MAX_CLIENTS` streams (default 20).
  Past that it answers 503, and those viewers keep updating by polling.
- The frontend opens the stream after its first snapshot, eases the live
  values smoothly between updates, and closes the stream while the page
  isn't visible, to save the van's uplink. Polling continues throughout, so
  if the stream drops or is refused, the page still updates every 10s. The
  header badge reads "live · streaming" while the stream is connected.

## Open questions / known caveats

1. **Why Open-Meteo over `weather.home`**: HA's weather entity would need
   a long-lived access token and is only as accurate as whatever location
   it actually tracks — worth confirming separately whether it follows a
   moving `device_tracker` or just a static home zone. Open-Meteo called
   directly against live GPS needs no HA dependency and is guaranteed to
   track Gomtuu's real position, so that's what's wired up. Revisit if
   Scott wants HA-integration parity (e.g. showing the same forecast HA's
   own dashboards use) badly enough to deal with the token.
2. **Open-Meteo's sunrise/sunset times are naive local-time strings for the
   queried location** (`timezone=auto`); the browser parses them in ITS
   OWN timezone, so the daylight bar drifts if the dashboard is viewed from
   a different timezone than Gomtuu is currently in. Fine for the common
   case (same person, near the van); not fixed with extra timezone
   handling yet.
3. **The solar dial and trend chart scale to the all-time peak solar
   reading.** `src/solarPeak.ts` keeps the highest solar power ever seen
   and sends it as `victron.solarPeak` (`watts`, `at`) in `/snapshot.json`.
   The solar ring fills relative to it, the trend chart's top is pinned to
   it so the scale stays stable, and the solar watts reading in the dial
   center shows it as a tooltip.
   It's saved whenever a new peak is set to `SOLAR_PEAK_STATE_FILE`
   (default `data/solar-peak.json`, relative to the working directory,
   gitignored), so restarts don't reset it. To seed it from older logs,
   write `{"watts": <W>}` to that file before starting the server.

4. **Field names for `gps/phone/#` and `ping-monitor/#` are per the IT
   agent's report, not independently re-verified against the live broker
   from this repo** — same posture as the Victron metric names below.
   `ping-monitor`'s `success` payload encoding in particular wasn't
   specified, so `src/connectivityState.ts` parses it leniently (numeric
   non-zero, or "true"/"1"/"up"/"ok") rather than assuming one exact
   string. Worth a `mosquitto_sub -h 127.0.0.1 -t 'gps/phone/#' -v` /
   `-t 'ping-monitor/#' -v` check before relying on these for anything
   real.

## Victron metric names are a best-effort guess, not verified

`notes/dev/compute-hub-current-state.md` confirms the topic shape
(`victron-ble/<mac>/<metric>`) but not a full field list — only one example
HA entity name. `src/victronState.ts` matches metric names by keyword
(`soc`, `voltage`, `current`, `power`, `solar_power`, etc.) rather than
hardcoding exact strings, specifically so the Power Gauge widget degrades
gracefully instead of silently being wrong if a guess is off. The device
cards show every metric regardless of whether the Power Gauge recognized
it (key readings as tiles, the rest behind the expand arrow), so nothing
is hidden either way.

**Device availability:** `victron-ble/<mac>/availability` (retained,
`online`/`offline`) is reserved too and never shown as a metric. The
collector marks a device offline after 30s with no BLE reading (e.g. the AC
charger when shore power is unplugged). Offline devices' cards are greyed
out and labelled, keeping their last values, and the Power Gauge header
says when the battery monitor is offline. The collector publishes on change
only, so a metric's `updatedAt` (the "ago" times behind a card's expand arrow,
and a tile's tooltip) is when the
value last changed, not when the device was last heard. Availability is
the freshness signal: the energy-banked count only adds time while the
battery monitor is online.

**Device names:** `victron-ble/<mac>/name` (retained) is reserved for the
device's own BLE advertised name: the custom name set in VictronConnect,
or its factory default (model + serial). It's shown in place of the MAC in
the device card headers and the Power Gauge header, and never as a
metric. Until that topic is published, the dashboard falls back to MACs.

**Device models:** `victron-ble/<mac>/model` (retained) is reserved for
victron_ble's model name for the device (e.g. `BMV-712 Smart`). It's the
line under the name on each device card, and never a metric. Until it's
published for a device, the card leaves the line out.

**Device photos** (`public/img/victron/`) are the device photos from
VictronConnect's device list, cropped from a screenshot with the background
removed. A card picks its photo by what the device
reports (`soc` → BMV-712, `solar_power` → SmartSolar MPPT, `input_voltage`
or `off_reason` → Orion Smart, `output_voltage1` → Blue Smart IP22), since
each reading set belongs to exactly one of Gomtuu's devices; a device that
matches none gets no photo. Swapping hardware means revisiting that mapping.

**Energy flows (`src/energyFlows.ts`):** solar, shore, the load output
and Starlink are measured. The Orion doesn't report its current over BLE,
so the alternator can't be measured, and the shunt only sees the battery's
net flow: whatever the measured flows don't account for is either the
ghost load (unmeasured consumers) or the alternator. While the Orion is
off, it's all ghost load. While the MPPT is offline (unheard: it runs
from the battery, so it's never really off), solar, the load output and
everything inferred are unknown and the gauges show "—"; an offline shore
charger is unplugged, so it counts as 0 W. While it charges (any state but `OFF`, `FAULT`,
`NOT_AVAILABLE`, `LOW_POWER`), the ghost load is held at its last value
from before (taken as 0 after an hour) and marked as an estimate, and the
alternator gets the rest. Solar is battery-side watts
(`battery_charging_current` × `battery_voltage`), not PV watts, so it
balances against the shunt. Unverified: whether the MPPT's
`battery_charging_current` already excludes its load output. If it does,
the load output is subtracted twice; it reads 0 W today, so this hasn't
mattered yet.

**Before relying on the Power Gauge for anything real**, verify the actual
metric names against the live broker:

```
mosquitto_sub -h 127.0.0.1 -t 'victron-ble/#' -v
```

and adjust the patterns in `src/victronState.ts` if they don't match.

## Deployment

Two halves, deployed separately:

### Backend (Node server) — TheFlea

Runs as `gomac-dashboard.service` (system unit, `User=scott`) from a
dedicated checkout at `/home/scott/gomac-deploy`, working directory
`src/tools/gomtuu-dashboard`, with MQTT credentials from
`/etc/gomac-dashboard/env`. Its MQTT client ID defaults to
`gomac-dashboard-<hostname>-<random>`, unique per process, so a second
instance (a preview, or `npm run dev`) never takes over the production
instance's broker session. Set `MQTT_CLIENT_ID` to pin one. Each connection
logs one line; if the broker keeps closing the connection right after
connecting, it logs a warning naming the likely cause. Two ports, both
bound to `127.0.0.1` and published by Tailscale:

| Port | Snapshot | Published as |
|---|---|---|
| `8090` (`HTTP_PORT`) | approximate position (coordinates to 1 decimal place, about 11 km) | `tailscale funnel` → `https://theflea.tail6388a4.ts.net:8443` (public) |
| `8091` (`HTTP_PRIVATE_PORT`) | full, incl. position | `tailscale serve` → `https://theflea.tail6388a4.ts.net:8091` (tailnet only) |

To deploy a merged change (on TheFlea):

```sh
cd /home/scott/gomac-deploy
git fetch origin && git switch --detach origin/main
cd src/tools/gomtuu-dashboard && npm ci && npm run build && npm test
sudo systemctl restart gomac-dashboard
```

Keep `/home/scott/gomac-deploy` on `main`; do feature work in a separate
worktree, since this checkout is what production runs from.
`data/solar-peak.json` (gitignored) holds the persisted all-time solar
peak. The server writes it on each new peak, so to hand-edit it, stop the
service first.

This can't be done from a GOMAC Claude Code Remote (cloud) session: that
sandbox has no network path to TheFlea.

### Frontend (static files) — GitHub Pages

`docs/public/dashboard` is a symlink to this package's `public/`
directory, so the docs build (`docs.yml`) publishes it at
`https://www.scottkirvan.com/GOMAC/dashboard/`. `public/config.js` points
it at the backend: `GOMAC_API_BASE_PRIVATE` (the tailnet URL, tried first
with a short timeout) and `GOMAC_API_BASE_PUBLIC` (the Funnel URL,
fallback for visitors off the tailnet). When both are unset, the page
fetches `/snapshot.json` from its own origin.

`docs.yml` redeploys on pushes to `main` touching `docs/**` or
`src/tools/gomtuu-dashboard/public/**`. The second path is required: git
tracks `docs/public/dashboard` as a symlink, so edits to the files it
points at never match `docs/**` on their own (this left Pages stuck on a
2026-09-14 build until the path was added). It can also be run by hand:
`gh workflow run docs.yml --ref main`.

**Cache busting:** Pages serves every file with `max-age=600`, so without
help a browser keeps running the old scripts and styles for up to 10
minutes after a deploy. `index.html` therefore loads each `.js`/`.css`
file with a content hash in its address (`style.css?v=…`), and an import
map does the same for the imports between modules. A reload revalidates
`index.html`, so it picks up a deploy right away. **After changing any
file in `public/`, run `npm run stamp`**: a test fails if `index.html`'s
stamps don't match the files. Images aren't stamped. The Node server
ignores the query string when serving files.

**Previewing a branch locally:** the committed `config.js` sends the page
to the *production* backend, so a preview server on other ports would
show new frontend code against production data. In the preview checkout,
blank `public/config.js` (so it fetches same-origin) and keep that change
out of commits, e.g. with `git update-index --skip-worktree
public/config.js`.
