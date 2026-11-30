import type { StarlinkOutageCause, StarlinkSample, StarlinkTelemetry } from "./types.js";

/**
 * Starlink dish telemetry from `starlink/#` (retained, published on change,
 * plus `starlink/power_w` a few times a second by TheFlea's Starlink collector).
 */
const PEAK_WINDOW_MS = 2 * 60 * 1000;
/** Readings normally arrive several times a second; this long without one means the feed stopped. */
const STALE_MS = 30 * 1000;
const HISTORY_THROTTLE_MS = 15 * 1000;
const MAX_HISTORY_SAMPLES = 240;

export interface StarlinkStore {
  available?: boolean;
  readings: { t: number; w: number }[];
  state?: string;
  latencyMs?: number;
  pingDropPct?: number;
  downlinkMbps?: number;
  uplinkMbps?: number;
  obstructedPct?: number;
  currentlyObstructed?: boolean;
  alerts?: string[];
  heating?: boolean;
  updateState?: string;
  updateRebootReady?: boolean;
  downloadTodayMb?: number;
  uploadTodayMb?: number;
  energyTodayWh?: number;
  uptimeS?: number;
  gpsReady?: boolean;
  gpsSats?: number;
  softwareVersion?: string;
  hardwareVersion?: string;
  outages15mCount?: number;
  outages15mS?: number;
  outages15mByCause?: Record<string, StarlinkOutageCause>;
  pingDropPct1m?: number;
  latencyMs1m?: number;
  state1m?: string;
  history: StarlinkSample[];
}

export interface StarlinkSummary {
  powerW?: number;
  /** Highest reading in the last 2 minutes. */
  peakW?: number;
}

export function createStarlinkStore(): StarlinkStore {
  return { readings: [], history: [] };
}

function parseFinite(payload: string): number | undefined {
  const trimmed = payload.trim();
  if (trimmed === "") return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function parseBool(payload: string): boolean | undefined {
  const s = payload.trim().toLowerCase();
  if (s === "true" || s === "1") return true;
  if (s === "false" || s === "0") return false;
  return undefined;
}

/** Rejects anything but an object of {count, s} numbers, so a bad payload can't reach the client. */
function parseOutagesByCause(payload: string): Record<string, StarlinkOutageCause> | undefined {
  const trimmed = payload.trim();
  if (trimmed === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const out: Record<string, StarlinkOutageCause> = {};
  for (const [cause, value] of Object.entries(parsed)) {
    if (typeof value !== "object" || value === null) return undefined;
    const { count, s } = value as Record<string, unknown>;
    if (typeof count !== "number" || !Number.isFinite(count) || typeof s !== "number" || !Number.isFinite(s)) return undefined;
    out[cause] = { count, s };
  }
  return out;
}

// The chart plots the 1-minute means: single samples spike on every short dropout.
function recordStarlinkSample(store: StarlinkStore, now: number): void {
  const latencyMs = store.latencyMs1m;
  const pingDropPct = store.pingDropPct1m;
  if (latencyMs === undefined && pingDropPct === undefined) return;
  const last = store.history[store.history.length - 1];
  if (last && now - last.t < HISTORY_THROTTLE_MS) {
    if (latencyMs !== undefined) last.latencyMs = latencyMs;
    if (pingDropPct !== undefined) last.pingDropPct = pingDropPct;
    return;
  }
  store.history.push({ t: now, latencyMs, pingDropPct });
  if (store.history.length > MAX_HISTORY_SAMPLES) store.history.shift();
}

export function handleStarlinkMessage(store: StarlinkStore, topic: string, payload: string, now: number = Date.now()): void {
  const trimmed = payload.trim();
  switch (topic) {
    case "starlink/availability": {
      const s = trimmed.toLowerCase();
      store.available = s === "online" ? true : s === "offline" ? false : undefined;
      return;
    }
    case "starlink/power_w": {
      const w = parseFinite(payload);
      if (w === undefined) return;
      store.readings.push({ t: now, w });
      while (store.readings[0] !== undefined && store.readings[0].t < now - PEAK_WINDOW_MS) store.readings.shift();
      return;
    }
    case "starlink/state":
      store.state = trimmed || undefined;
      return;
    case "starlink/latency_ms":
      store.latencyMs = parseFinite(payload);
      return;
    case "starlink/ping_drop_pct":
      store.pingDropPct = parseFinite(payload);
      return;
    case "starlink/latency_ms_1m":
      store.latencyMs1m = parseFinite(payload);
      recordStarlinkSample(store, now);
      return;
    case "starlink/ping_drop_pct_1m":
      store.pingDropPct1m = parseFinite(payload);
      recordStarlinkSample(store, now);
      return;
    case "starlink/state_1m":
      store.state1m = trimmed || undefined;
      return;
    case "starlink/outages_15m_count": {
      const n = parseFinite(payload);
      store.outages15mCount = n !== undefined ? Math.round(n) : undefined;
      return;
    }
    case "starlink/outages_15m_s":
      store.outages15mS = parseFinite(payload);
      return;
    case "starlink/outages_15m":
      store.outages15mByCause = parseOutagesByCause(payload);
      return;
    case "starlink/downlink_mbps":
      store.downlinkMbps = parseFinite(payload);
      return;
    case "starlink/uplink_mbps":
      store.uplinkMbps = parseFinite(payload);
      return;
    case "starlink/obstructed_pct":
      store.obstructedPct = parseFinite(payload);
      return;
    case "starlink/currently_obstructed":
      store.currentlyObstructed = parseBool(payload);
      return;
    case "starlink/alerts": {
      if (!trimmed || trimmed.toLowerCase() === "none") {
        store.alerts = undefined;
      } else {
        store.alerts = trimmed.split(",").map((a) => a.trim()).filter(Boolean);
      }
      return;
    }
    case "starlink/heating":
      store.heating = parseBool(payload);
      return;
    case "starlink/update_state":
      store.updateState = trimmed || undefined;
      return;
    case "starlink/update_reboot_ready":
      store.updateRebootReady = parseBool(payload);
      return;
    case "starlink/download_today_mb":
      store.downloadTodayMb = parseFinite(payload);
      return;
    case "starlink/upload_today_mb":
      store.uploadTodayMb = parseFinite(payload);
      return;
    case "starlink/energy_today_wh":
      store.energyTodayWh = parseFinite(payload);
      return;
    case "starlink/uptime_s": {
      const s = parseFinite(payload);
      store.uptimeS = s !== undefined ? Math.round(s) : undefined;
      return;
    }
    case "starlink/gps_ready":
      store.gpsReady = parseBool(payload);
      return;
    case "starlink/gps_sats": {
      const sats = parseFinite(payload);
      store.gpsSats = sats !== undefined ? Math.round(sats) : undefined;
      return;
    }
    case "starlink/software_version":
      store.softwareVersion = trimmed || undefined;
      return;
    case "starlink/hardware_version":
      store.hardwareVersion = trimmed || undefined;
      return;
  }
}

export function summarizeStarlink(store: StarlinkStore, now: number = Date.now()): StarlinkSummary {
  const latest = store.readings[store.readings.length - 1];
  if (store.available === false || latest === undefined || now - latest.t > STALE_MS) return {};
  const recent = store.readings.filter((r) => r.t >= now - PEAK_WINDOW_MS);
  return { powerW: latest.w, peakW: Math.max(...recent.map((r) => r.w)) };
}

export function starlinkTelemetry(store: StarlinkStore): StarlinkTelemetry | undefined {
  const { readings: _readings, ...rest } = store;
  const hasAny =
    rest.available !== undefined ||
    rest.state !== undefined ||
    rest.latencyMs !== undefined ||
    rest.pingDropPct !== undefined ||
    rest.state1m !== undefined ||
    rest.history.length > 0;
  return hasAny ? rest : undefined;
}
