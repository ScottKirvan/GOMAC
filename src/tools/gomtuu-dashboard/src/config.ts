import { randomBytes } from "node:crypto";
import { hostname } from "node:os";

export interface DashboardConfig {
  mqtt: {
    host: string;
    port: number;
    username?: string;
    password?: string;
    clientId: string;
    victronTopicFilter: string;
    pandoraTopicPrefix: string;
    positionTopicPrefix: string;
    connectivityTopicFilter: string;
    networkTopicFilter: string;
  };
  http: {
    port: number;
    host: string;
    privatePort: number;
  };
  weather: {
    pollIntervalMs: number;
  };
  position: {
    geoidCorrection: boolean;
  };
  solarPeak: {
    stateFile: string;
  };
  powerHistory: {
    stateFile: string;
    saveIntervalMs: number;
  };
  liveStream: {
    rateHz: number;
    /** Per port. Viewers past the cap fall back to polling /snapshot.json. */
    maxClients: number;
    keepAliveMs: number;
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): DashboardConfig {
  return {
    mqtt: {
      host: env.MQTT_HOST ?? "127.0.0.1",
      port: Number(env.MQTT_PORT ?? 1883),
      username: env.MQTT_USERNAME,
      password: env.MQTT_PASSWORD,
      // Unique per process by default: Mosquitto allows one session per client
      // ID, so two instances sharing an ID (e.g. production plus a preview)
      // keep taking over each other's session in a reconnect loop (#54).
      clientId: env.MQTT_CLIENT_ID ?? `gomac-dashboard-${hostname()}-${randomBytes(3).toString("hex")}`,
      victronTopicFilter: env.VICTRON_TOPIC_FILTER ?? "victron-ble/#",
      pandoraTopicPrefix: env.PANDORA_TOPIC_PREFIX ?? "gomac/pandora/state",
      positionTopicPrefix: env.POSITION_TOPIC_PREFIX ?? "gps/phone",
      connectivityTopicFilter: env.CONNECTIVITY_TOPIC_FILTER ?? "ping-monitor/#",
      networkTopicFilter: env.NETWORK_TOPIC_FILTER ?? "network/#",
    },
    http: {
      // 127.0.0.1 rather than all interfaces: this is also what Tailscale
      // Funnel/Serve require of a backend, so binding here matches both
      // "don't expose to the LAN by accident" and "what Tailscale needs".
      host: env.HTTP_HOST ?? "127.0.0.1",
      port: Number(env.HTTP_PORT ?? 8090),
      // Serves the *unredacted* snapshot (position included). Meant to be
      // published with `tailscale serve` (tailnet-only), never `funnel` --
      // the public port only gets an approximate position (see coarsenPosition). Kept as a genuinely
      // separate port rather than a second path on the same port because
      // Tailscale's own serve/funnel don't mix reliably per-path on one
      // port (last command wins for the whole port), so port-level
      // separation is the only isolation that's actually load-bearing.
      privatePort: Number(env.HTTP_PRIVATE_PORT ?? 8091),
    },
    weather: {
      pollIntervalMs: Number(env.WEATHER_POLL_INTERVAL_MS ?? 15 * 60 * 1000),
    },
    position: {
      geoidCorrection: env.ALTITUDE_GEOID_CORRECTION !== "false",
    },
    solarPeak: {
      // Relative to the working directory, so separate checkouts (production
      // deploy vs. a preview worktree) never share or clobber each other's state.
      stateFile: env.SOLAR_PEAK_STATE_FILE ?? "data/solar-peak.json",
    },
    powerHistory: {
      // Relative to the working directory, like the solar peak file.
      stateFile: env.POWER_HISTORY_STATE_FILE ?? "data/power-history.json",
      saveIntervalMs: 60_000,
    },
    liveStream: {
      rateHz: Number(env.LIVE_STREAM_HZ ?? 4),
      maxClients: Number(env.LIVE_STREAM_MAX_CLIENTS ?? 20),
      keepAliveMs: 15_000,
    },
  };
}
