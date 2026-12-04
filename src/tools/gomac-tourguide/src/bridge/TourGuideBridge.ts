/**
 * Executes `@@GOMAC` backend queries (`map-lookup`, `mqtt-snapshot`, `note-search`)
 * and sanitizes browser-targeted `@@GOMAC` UI actions.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MqttContextProvider } from "../mqtt/MqttContextProvider.js";
import type { StoredLookupStep } from "../sessions/TranscriptStore.js";
import { logWarn } from "../utils/logger.js";
import type { GomacAction, GomacQuery } from "./actionParser.js";

export interface BridgeOptions {
  workspaceDir: string;
  mqttProvider?: MqttContextProvider;
  fetchFn?: typeof fetch;
  overpassTimeoutMs?: number;
}

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
] as const;
const TOURGUIDE_VERSION = (() => {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version?: string };
    return pkg.version ?? "0.1.0";
  } catch {
    return "0.1.0";
  }
})();
const OVERPASS_USER_AGENT = `gomac-tourguide/${TOURGUIDE_VERSION} (+https://github.com/ScottKirvan/GOMAC)`;
const DEFAULT_OVERPASS_TIMEOUT_MS = 5_000;
const DEFAULT_FEATURE_TYPES = ["waterway", "natural", "leisure", "tourism", "place"] as const;
const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  return /^https?:\/\/\S+$/i.test(raw.trim());
}

export function sanitizeBridgeAction(action: GomacAction): GomacAction {
  const copy: GomacAction = { ...action };
  if ("url" in copy && !isSafeHttpUrl(copy["url"])) {
    delete copy["url"];
  }
  return copy;
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function bearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

export function bearingCardinal(deg: number): string {
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return CARDINALS[idx] ?? "N";
}

interface OverpassElement {
  type?: string;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: Array<{ lat: number; lon: number }>;
}

function nearestPoint(
  el: OverpassElement,
  refLat: number,
  refLon: number,
): { lat: number; lon: number; distanceMeters: number } | null {
  const pts: Array<{ lat: number; lon: number }> = [];
  if (Array.isArray(el.geometry) && el.geometry.length > 0) {
    pts.push(...el.geometry);
  } else if (typeof el.lat === "number" && typeof el.lon === "number") {
    pts.push({ lat: el.lat, lon: el.lon });
  } else if (el.center) {
    pts.push(el.center);
  }
  if (!pts.length) return null;

  let best = pts[0]!;
  let bestDist = haversineMeters(refLat, refLon, best.lat, best.lon);
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i]!;
    const d = haversineMeters(refLat, refLon, p.lat, p.lon);
    if (d < bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return { lat: best.lat, lon: best.lon, distanceMeters: bestDist };
}

export class TourGuideBridge {
  private readonly workspaceDir: string;
  private readonly mqttProvider?: MqttContextProvider;
  private readonly fetchFn: typeof fetch;
  private readonly overpassTimeoutMs: number;

  constructor(opts: BridgeOptions) {
    this.workspaceDir = opts.workspaceDir;
    this.mqttProvider = opts.mqttProvider;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.overpassTimeoutMs = opts.overpassTimeoutMs ?? DEFAULT_OVERPASS_TIMEOUT_MS;
  }

  async executeQuery(q: GomacQuery): Promise<StoredLookupStep> {
    switch (q.query) {
      case "mqtt-snapshot": {
        const gps = this.mqttProvider?.getSnapshot() ?? { stale: true };
        const prefix = typeof q["prefix"] === "string" ? q["prefix"] : undefined;
        const pattern = typeof q["pattern"] === "string" ? q["pattern"] : undefined;
        const limit = typeof q["limit"] === "number" ? q["limit"] : undefined;
        if (!this.mqttProvider) {
          return { query: q.query, ok: true, data: gps };
        }
        const topicResult = this.mqttProvider.queryTopics({ prefix, pattern, limit });
        if (prefix !== undefined || pattern !== undefined || limit !== undefined) {
          return {
            query: q.query,
            ok: true,
            data: { gps, ...topicResult },
          };
        }
        return {
          query: q.query,
          ok: true,
          data: {
            ...gps,
            availablePrefixes: topicResult.prefixes,
            totalTopics: topicResult.totalTopics,
          },
        };
      }

      case "note-search":
        return this.runNoteSearch(q);

      case "map-lookup":
        return this.runMapLookup(q);

      default:
        return {
          query: q.query,
          ok: false,
          error: `Unknown query: ${q.query}`,
        };
    }
  }

  private runNoteSearch(q: GomacQuery): StoredLookupStep {
    const text = typeof q["text"] === "string" ? q["text"].trim().toLowerCase() : "";
    if (!text) {
      return { query: q.query, ok: false, error: "Missing search text" };
    }
    const notesDir = join(this.workspaceDir, "notes");
    if (!existsSync(notesDir)) {
      return { query: q.query, ok: true, data: { matches: [] } };
    }

    const matches: Array<{ file: string; snippet: string }> = [];
    for (const entry of readdirSync(notesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const content = readFileSync(join(notesDir, entry.name), "utf8");
      const lines = content.split(/\r?\n/);
      const hit = lines.find((l) => l.toLowerCase().includes(text));
      if (hit) {
        matches.push({ file: entry.name, snippet: hit.slice(0, 200) });
      }
    }
    return { query: q.query, ok: true, data: { matches } };
  }

  private async runMapLookup(q: GomacQuery): Promise<StoredLookupStep> {
    const lat = Number(q["lat"]);
    const lon = Number(q["lon"]);
    const radius = Math.min(Math.max(Number(q["radiusMeters"]) || 1500, 100), 10_000);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { query: q.query, ok: false, error: "Invalid lat/lon" };
    }

    const rawTypes = Array.isArray(q["featureTypes"])
      ? (q["featureTypes"] as unknown[]).filter(
          (t): t is string => typeof t === "string" && /^[a-z_]+$/i.test(t),
        )
      : [];
    const types = rawTypes.length ? rawTypes : [...DEFAULT_FEATURE_TYPES];

    const latDelta = radius / 111_320;
    const lonDelta = radius / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.1));
    const s = (lat - latDelta).toFixed(5);
    const w = (lon - lonDelta).toFixed(5);
    const n = (lat + latDelta).toFixed(5);
    const e = (lon + lonDelta).toFixed(5);

    const clauses = types
      .map((t) => `nwr(around:${radius},${lat},${lon})["name"]["${t}"];`)
      .join("");
    const overpassQuery = `[out:json][timeout:6];(${clauses});out geom(${s},${w},${n},${e});`;

    let json: { elements?: OverpassElement[] } | null = null;
    let lastError = "Overpass lookup failed";

    for (const endpoint of OVERPASS_ENDPOINTS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.overpassTimeoutMs);
      try {
        const attempt = await this.fetchFn(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "user-agent": OVERPASS_USER_AGENT,
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
          signal: controller.signal,
        });
        if (attempt.ok) {
          json = (await attempt.json()) as { elements?: OverpassElement[] };
          break;
        }
        lastError = `Overpass HTTP ${attempt.status}`;
        logWarn("bridge", "Overpass HTTP error", { endpoint, status: attempt.status });
      } catch (err) {
        lastError = controller.signal.aborted
          ? `Overpass request timed out after ${this.overpassTimeoutMs}ms`
          : err instanceof Error
            ? err.message
            : "Overpass lookup failed";
        logWarn("bridge", "Overpass request failed", { endpoint, error: lastError });
      } finally {
        clearTimeout(timer);
      }
    }

    if (!json) {
      return { query: q.query, ok: false, error: lastError };
    }

    const features = (json.elements ?? [])
      .map((el) => {
        const name = el.tags?.["name"];
        if (!name) return null;
        const pt = nearestPoint(el, lat, lon);
        if (!pt) return null;
        const deg = bearingDegrees(lat, lon, pt.lat, pt.lon);
        return {
          name,
          waterway: el.tags?.["waterway"],
          natural: el.tags?.["natural"],
          leisure: el.tags?.["leisure"],
          tourism: el.tags?.["tourism"],
          place: el.tags?.["place"],
          distanceMeters: pt.distanceMeters,
          bearingDeg: deg,
          bearing: bearingCardinal(deg),
          lat: pt.lat,
          lon: pt.lon,
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 20);

    return { query: q.query, ok: true, data: { features } };
  }
}
