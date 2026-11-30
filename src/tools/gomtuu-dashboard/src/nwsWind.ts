const NWS_BASE = "https://api.weather.gov";
const NWS_USER_AGENT = "gomtuu-dashboard (https://github.com/ScottKirvan/GOMAC)";

export const MAX_NWS_STATION_KM = 25;
export const MAX_NWS_AGE_MS = 45 * 60_000;
const NWS_TIMEOUT_MS = 5_000;

export interface NwsWindObservation {
  windSpeedKph: number;
  windDirectionDeg?: number;
  windGustKph?: number;
  stationId: string;
  distanceKm: number;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseNwsWindSpeedKph(
  value: number | null | undefined,
  unitCode?: string,
): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  if (!unitCode || unitCode.endsWith("km_h-1")) return value;
  if (unitCode.endsWith("m_s-1")) return value * 3.6;
  if (unitCode.endsWith("kt")) return value * 1.852;
  if (unitCode.endsWith("mi_h-1")) return value * 1.60934;
  return value;
}

async function fetchNwsJson<T>(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<T | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": NWS_USER_AGENT,
        Accept: "application/geo+json",
      },
    });
    if (!res.ok) return undefined;
    return (await res.json()) as T;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

interface NwsPointsResponse {
  properties?: { observationStations?: string };
}

interface NwsStationsResponse {
  features?: Array<{
    geometry?: { coordinates?: [number, number] };
    properties?: { stationIdentifier?: string };
  }>;
}

interface NwsObservationResponse {
  properties?: {
    timestamp?: string;
    windSpeed?: { value?: number | null; unitCode?: string };
    windDirection?: { value?: number | null };
    windGust?: { value?: number | null; unitCode?: string };
  };
}

/**
 * Queries NWS `api.weather.gov` for the nearest physical observation station
 * within `MAX_NWS_STATION_KM` and returns its latest wind reading if fresh.
 * Returns `undefined` outside the US, when stations are too far/stale, or on error.
 */
export async function fetchNwsNearestWind(
  latitude: number,
  longitude: number,
  options: {
    fetchFn?: typeof fetch;
    now?: number;
    timeoutMs?: number;
  } = {},
): Promise<NwsWindObservation | undefined> {
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now();
  const timeoutMs = options.timeoutMs ?? NWS_TIMEOUT_MS;

  const points = await fetchNwsJson<NwsPointsResponse>(
    `${NWS_BASE}/points/${latitude.toFixed(4)},${longitude.toFixed(4)}`,
    fetchFn,
    timeoutMs,
  );
  const stationsUrl = points?.properties?.observationStations;
  if (!stationsUrl) return undefined;

  const stations = await fetchNwsJson<NwsStationsResponse>(
    `${stationsUrl}?limit=5`,
    fetchFn,
    timeoutMs,
  );
  const candidates = (stations?.features ?? [])
    .map((f) => {
      const id = f.properties?.stationIdentifier;
      const coords = f.geometry?.coordinates;
      if (!id || !coords || coords.length < 2) return undefined;
      const distanceKm = haversineKm(latitude, longitude, coords[1], coords[0]);
      return { id, distanceKm };
    })
    .filter((c): c is { id: string; distanceKm: number } => c !== undefined && c.distanceKm <= MAX_NWS_STATION_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  for (const station of candidates) {
    const obs = await fetchNwsJson<NwsObservationResponse>(
      `${NWS_BASE}/stations/${encodeURIComponent(station.id)}/observations/latest`,
      fetchFn,
      timeoutMs,
    );
    const props = obs?.properties;
    if (!props?.timestamp) continue;
    const obsMs = Date.parse(props.timestamp);
    if (!Number.isFinite(obsMs) || now - obsMs > MAX_NWS_AGE_MS) continue;

    const windSpeedKph = parseNwsWindSpeedKph(props.windSpeed?.value, props.windSpeed?.unitCode);
    if (windSpeedKph === undefined) continue;

    const rawDir = props.windDirection?.value;
    const windDirectionDeg =
      typeof rawDir === "number" && Number.isFinite(rawDir) ? ((rawDir % 360) + 360) % 360 : undefined;
    const windGustKph = parseNwsWindSpeedKph(props.windGust?.value, props.windGust?.unitCode);

    return {
      windSpeedKph,
      windDirectionDeg,
      windGustKph,
      stationId: station.id,
      distanceKm: station.distanceKm,
    };
  }

  return undefined;
}
