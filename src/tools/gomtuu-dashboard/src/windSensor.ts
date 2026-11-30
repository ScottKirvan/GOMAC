import type { WeatherState, WindMode, WindSensorState } from "./types.js";

const TOPIC_PREFIX = "wind";
const MPS_TO_KPH = 3.6;

/** Sensor readings older than this fall back to NWS / Open-Meteo. */
export const WIND_SENSOR_STALE_MS = 60_000;

export function createWindSensorState(): WindSensorState {
  return {};
}

function parseWindTopic(topic: string): string | undefined {
  if (!topic.startsWith(`${TOPIC_PREFIX}/`)) return undefined;
  return topic.slice(TOPIC_PREFIX.length + 1);
}

function toFiniteNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeMode(value: string): WindMode | undefined {
  const normalized = value.trim().toLowerCase();
  if (normalized === "apparent" || normalized === "true") return normalized;
  return undefined;
}

export function handleWindSensorMessage(
  state: WindSensorState,
  topic: string,
  payload: string,
  now: number = Date.now(),
): void {
  const metric = parseWindTopic(topic);
  if (!metric) return;

  if (metric === "mode") {
    const mode = normalizeMode(payload);
    if (!mode) return;
    state.mode = mode;
    state.updatedAt = now;
    return;
  }

  const num = toFiniteNumber(payload);
  if (num === undefined) return;

  switch (metric) {
    case "speed_kph":
      if (num >= 0) state.speedKph = num;
      break;
    case "speed_mps":
      if (num >= 0) state.speedKph = num * MPS_TO_KPH;
      break;
    case "direction_deg":
      state.directionDeg = ((num % 360) + 360) % 360;
      break;
    case "gust_kph":
      if (num >= 0) state.gustKph = num;
      break;
    case "gust_mps":
      if (num >= 0) state.gustKph = num * MPS_TO_KPH;
      break;
    default:
      return;
  }

  state.updatedAt = now;
}

export function isWindSensorFresh(state: WindSensorState, now: number = Date.now()): boolean {
  return (
    state.speedKph !== undefined &&
    state.updatedAt !== undefined &&
    now - state.updatedAt <= WIND_SENSOR_STALE_MS
  );
}

/**
 * Overlays fresh onboard anemometer readings onto the weather snapshot while
 * preserving temperature, forecast, and daylight bounds from the weather API.
 */
export function applyWindSensorOverlay(
  weather: WeatherState,
  sensor: WindSensorState,
  now: number = Date.now(),
): WeatherState {
  if (!isWindSensorFresh(sensor, now)) return weather;
  return {
    ...weather,
    windSpeedKph: sensor.speedKph,
    windDirectionDeg: sensor.directionDeg,
    windGustKph: sensor.gustKph,
    windSource: "sensor",
    windMode: sensor.mode ?? "apparent",
    windStation: undefined,
  };
}
