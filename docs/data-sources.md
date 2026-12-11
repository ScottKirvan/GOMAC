# Data Sources

| Source | Field | Frequency | Always on |
|---|---|---|---|
| Victron BLE | State of charge (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Battery voltage (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Battery current (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Consumed, Ah (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Remaining runtime (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Alarm state (BMV-712) | ~1 s (on change) | Yes |
| Victron BLE | Solar power (MPPT) | ~1 s (on change) | Yes |
| Victron BLE | Solar yield, today (MPPT) | ~1 s (on change) | Yes |
| Victron BLE | Charger state (MPPT / Orion / AC charger) | ~1 s (on change) | Yes |
| Victron BLE | Charger error (MPPT / Orion / AC charger) | ~1 s (on change) | Yes |
| Victron BLE | DC-DC input/output voltage (Orion) | ~1 s (on change) | Yes |
| Victron BLE | AC charger output voltage/current | ~1 s (on change) | Yes |
| Pandora / pianobar | Title | Event | No — playback only |
| Pandora / pianobar | Artist | Event | No — playback only |
| Pandora / pianobar | Album | Event | No — playback only |
| Pandora / pianobar | Station | Event | No — playback only |
| Pandora / pianobar | Rating | Event | No — playback only |
| Pandora / pianobar | Cover art | Event | No — playback only |
| Pandora / pianobar | Song duration | Event | No — playback only |
| Pandora / pianobar | Song position | Event | No — playback only |
| Pandora / pianobar | Station list | Event | No — playback only |
| Position (phone GPS) | Latitude | Event | No — phone app |
| Position (phone GPS) | Longitude | Event | No — phone app |
| Position (phone GPS) | Accuracy | Event | No — phone app |
| Position (phone GPS) | Altitude | Event | No — phone app |
| Position (phone GPS) | Velocity | Event | No — phone app |
| Position (phone GPS) | Direction | Event | No — phone app |
| Connectivity (ping-monitor) | 8.8.8.8 RTT | 1 min | Yes |
| Connectivity (ping-monitor) | 8.8.8.8 success | 1 min | Yes |
| Connectivity (ping-monitor) | 1.1.1.1 RTT | 1 min | Yes |
| Connectivity (ping-monitor) | 1.1.1.1 success | 1 min | Yes |
| Connectivity (ping-monitor) | Gateway RTT | 1 min | Yes |
| Connectivity (ping-monitor) | Gateway success | 1 min | Yes |
| Starlink dish | Power draw | 1 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Starlink dish | State | 5 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Starlink dish | Latency, ping drop | 5 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Starlink dish | Throughput (down/up) | 5 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Starlink dish | Obstruction | 5 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Starlink dish | Uptime | 5 s | No — only while TheFlea is on the Starlink Wi-Fi |
| Weather & Sun (Open-Meteo) | Temperature | 15 min | No — needs GPS fix |
| Weather & Sun (Open-Meteo) | Feels-like temp | 15 min | No — needs GPS fix |
| Weather & Sun (Open-Meteo) | Conditions | 15 min | No — needs GPS fix |
| Weather & Sun (Open-Meteo) | Wind speed | 15 min | No — needs GPS fix |
| Weather & Sun (Open-Meteo) | Sunrise | 15 min | No — needs GPS fix |
| Weather & Sun (Open-Meteo) | Sunset | 15 min | No — needs GPS fix |

## Caveats

- The Victron BLE row above is directly verified against the live broker across all four devices (BMV-712 battery monitor, MPPT solar charger, Orion DC-DC charger, AC charger) -- not the ~16-field, HA-entity-registry-derived guess this used to say. There is no battery power or battery temperature field: the BMV-712 doesn't compute/publish power, and nothing in this setup has a temperature sensor. Re-check with `mosquitto_sub -h 127.0.0.1 -t 'victron-ble/#' -v` if a device is added or changed.
- MQTT field names elsewhere are as reported, not independently re-verified — same check applies: `mosquitto_sub -h 127.0.0.1 -t '<topic>/#' -v`.
- Retained topics (Pandora, Position, Connectivity) return a last-known value even when stale — no freshness flag built in.
- Starlink fields come from `starlink-monitor.py` on TheFlea (power every second, status every 5 seconds), which can only reach the dish while TheFlea is on the Starlink router's Wi-Fi. The collector is documented in theFlea-infra's `notes/dev/mqtt-contract.md`.
- Starlink GPS: unavailable via the local API since May 2026.
- Weather poll interval is configurable in `src/tools/gomtuu-dashboard/src/config.ts`.
