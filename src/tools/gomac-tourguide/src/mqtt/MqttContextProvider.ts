/**
 * Subscribes to Mosquitto MQTT (`gps/phone/*`) and formats `[GOMAC LIVE CONTEXT]`
 * for each `agy` turn.
 *
 * Note: `gps/phone/*` topic and metric names follow `gomtuu-dashboard/src/positionState.ts`
 * and have not been independently re-verified against the live broker from this repo.
 */
import mqtt, { type MqttClient } from "mqtt";
import tzLookup from "tz-lookup";
import { logInfo, logWarn } from "../utils/logger.js";

export interface PositionSnapshot {
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
  altitudeM?: number;
  speedMps?: number;
  courseDeg?: number;
  updatedAt?: number;
  retained?: boolean;
}

export interface MqttContextConfig {
  brokerUrl: string;
  username?: string;
  password?: string;
  topicPrefix?: string;
  subscribeTopics?: string[];
  maxCachedTopics?: number;
  staleMs?: number;
}

export interface CachedMqttMessage {
  topic: string;
  value: unknown;
  updatedAt: number;
  retained: boolean;
}

export interface MqttTopicQueryOptions {
  prefix?: string;
  pattern?: string;
  limit?: number;
  now?: number;
}

export interface MqttTopicQueryResult {
  totalTopics: number;
  prefixes: string[];
  matches: Array<{
    topic: string;
    value: unknown;
    ageSec: number;
    retained: boolean;
  }>;
}

const DEFAULT_PREFIX = "gps/phone";
const DEFAULT_SUBSCRIBE_TOPICS = ["#"];
const DEFAULT_MAX_CACHED_TOPICS = 1000;
const MAX_CACHED_PAYLOAD_CHARS = 4096;
const DEFAULT_STALE_MS = 300_000;

export function deriveSeason(date: Date, latitude: number, timeZone: string): string {
  const monthStr = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "numeric",
  }).format(date);
  const month = Number(monthStr); // 1..12
  const northern = latitude >= 0;

  if (month === 12 || month === 1 || month === 2) return northern ? "Winter" : "Summer";
  if (month >= 3 && month <= 5) return northern ? "Spring" : "Autumn";
  if (month >= 6 && month <= 8) return northern ? "Summer" : "Winter";
  return northern ? "Autumn" : "Spring";
}

export function formatLocalTimestamp(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "shortOffset",
    }).formatToParts(date);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const offsetRaw = get("timeZoneName").replace(/^GMT/, "");
    const offset = offsetRaw || "+00:00";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${offset}`;
  } catch {
    return date.toISOString();
  }
}

export function applyPositionMessage(
  pos: PositionSnapshot,
  topic: string,
  payload: string,
  prefix = DEFAULT_PREFIX,
  now = Date.now(),
  retained = false,
): boolean {
  if (!topic.startsWith(`${prefix}/`)) return false;
  const metric = topic.slice(prefix.length + 1);
  const num = Number(payload);
  if (!Number.isFinite(num)) return false;

  switch (metric) {
    case "latitude":
      pos.latitude = num;
      break;
    case "longitude":
      pos.longitude = num;
      break;
    case "accuracy_m":
      pos.accuracyM = num;
      break;
    case "altitude_m":
      pos.altitudeM = num;
      break;
    case "speed_mps":
      pos.speedMps = num;
      break;
    case "course_deg":
      pos.courseDeg = num;
      break;
    default:
      return false;
  }
  pos.updatedAt = now;
  pos.retained = retained;
  return true;
}

export function formatLiveContextHeader(
  pos: PositionSnapshot,
  now = Date.now(),
  staleMs = DEFAULT_STALE_MS,
): string {
  const date = new Date(now);
  const hasCoords =
    typeof pos.latitude === "number" && typeof pos.longitude === "number";
  const isRetained = pos.retained === true;
  const ageMs = pos.updatedAt !== undefined ? Math.max(0, now - pos.updatedAt) : undefined;
  const isFresh = hasCoords && (isRetained || (ageMs !== undefined && ageMs <= staleMs));

  if (!isFresh || pos.latitude === undefined || pos.longitude === undefined) {
    const lastFix = pos.updatedAt ? new Date(pos.updatedAt).toISOString() : "none";
    return [
      "[GOMAC LIVE CONTEXT]",
      `Timestamp: ${date.toISOString()}`,
      `GPS: Unavailable (last fix: ${lastFix})`,
    ].join("\n");
  }

  let timeZone = "UTC";
  try {
    timeZone = tzLookup(pos.latitude, pos.longitude) || "UTC";
  } catch {
    timeZone = "UTC";
  }

  const localTs = formatLocalTimestamp(date, timeZone);
  const season = deriveSeason(date, pos.latitude, timeZone);
  const ageSec = Math.round((ageMs ?? 0) / 1000);
  const accPart = pos.accuracyM !== undefined ? `, accuracy: ${Math.round(pos.accuracyM)}m` : "";
  const agePart = isRetained ? `last known, age unknown${accPart}` : `age: ${ageSec}s${accPart}`;
  const speedKmh = pos.speedMps !== undefined ? pos.speedMps * 3.6 : 0;
  const motion =
    speedKmh < 1.5 ? "Stationary (0.0 km/h)" : `Moving (${speedKmh.toFixed(1)} km/h)`;
  const heading =
    pos.courseDeg !== undefined ? ` | Heading: ${Math.round(pos.courseDeg)}°` : "";

  return [
    "[GOMAC LIVE CONTEXT]",
    `Timestamp: ${localTs} (${timeZone}, ${season})`,
    `GPS: ${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)} (${agePart})`,
    `Motion: ${motion}${heading}`,
  ].join("\n");
}

export function parseMqttPayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.length > MAX_CACHED_PAYLOAD_CHARS) {
    return `${trimmed.slice(0, MAX_CACHED_PAYLOAD_CHARS)}…[truncated]`;
  }
  if (trimmed === "") return "";
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

export function recordTopicMessage(
  cache: Map<string, CachedMqttMessage>,
  topic: string,
  payload: string,
  now = Date.now(),
  retained = false,
  maxTopics = DEFAULT_MAX_CACHED_TOPICS,
): void {
  if (!topic) return;
  if (!cache.has(topic) && cache.size >= maxTopics) {
    let oldestTopic: string | undefined;
    let oldestTime = Infinity;
    for (const [k, v] of cache) {
      if (v.updatedAt < oldestTime) {
        oldestTime = v.updatedAt;
        oldestTopic = k;
      }
    }
    if (oldestTopic !== undefined) cache.delete(oldestTopic);
  }
  cache.set(topic, {
    topic,
    value: parseMqttPayload(payload),
    updatedAt: now,
    retained,
  });
}

export function queryTopicCache(
  cache: Map<string, CachedMqttMessage>,
  opts: MqttTopicQueryOptions = {},
): MqttTopicQueryResult {
  const now = opts.now ?? Date.now();
  const prefix = typeof opts.prefix === "string" ? opts.prefix.trim().replace(/\/[#*]+$/, "") : "";
  const pattern = typeof opts.pattern === "string" ? opts.pattern.trim().toLowerCase() : "";
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 200);

  const prefixSet = new Set<string>();
  const matched: CachedMqttMessage[] = [];
  for (const entry of cache.values()) {
    const root = entry.topic.split("/")[0];
    if (root) prefixSet.add(root);
    if (prefix && entry.topic !== prefix && !entry.topic.startsWith(`${prefix}/`)) {
      continue;
    }
    if (pattern && !entry.topic.toLowerCase().includes(pattern)) {
      continue;
    }
    matched.push(entry);
  }

  matched.sort((a, b) => a.topic.localeCompare(b.topic));
  return {
    totalTopics: cache.size,
    prefixes: Array.from(prefixSet).sort((a, b) => a.localeCompare(b)),
    matches: matched.slice(0, limit).map((m) => ({
      topic: m.topic,
      value: m.value,
      ageSec: Math.max(0, Math.round((now - m.updatedAt) / 1000)),
      retained: m.retained,
    })),
  };
}

export class MqttContextProvider {
  private client: MqttClient | null = null;
  private connected = false;
  private readonly position: PositionSnapshot = {};
  private readonly topicCache = new Map<string, CachedMqttMessage>();
  private readonly prefix: string;
  private readonly subscribeTopics: string[];
  private readonly maxCachedTopics: number;
  private readonly staleMs: number;

  constructor(private readonly config: MqttContextConfig) {
    this.prefix = config.topicPrefix ?? DEFAULT_PREFIX;
    this.subscribeTopics =
      config.subscribeTopics && config.subscribeTopics.length > 0
        ? config.subscribeTopics
        : [...DEFAULT_SUBSCRIBE_TOPICS];
    this.maxCachedTopics = config.maxCachedTopics ?? DEFAULT_MAX_CACHED_TOPICS;
    this.staleMs = config.staleMs ?? DEFAULT_STALE_MS;
  }

  start(): void {
    if (this.client) return;
    this.client = mqtt.connect(this.config.brokerUrl, {
      username: this.config.username,
      password: this.config.password,
      reconnectPeriod: 5_000,
    });

    this.client.on("connect", () => {
      this.connected = true;
      logInfo("mqtt", "Connected to broker", {
        brokerUrl: this.config.brokerUrl,
        topics: this.subscribeTopics,
      });
      for (const topicFilter of this.subscribeTopics) {
        this.client?.subscribe(topicFilter);
      }
    });
    this.client.on("reconnect", () => {
      logWarn("mqtt", "Reconnecting to broker");
    });
    this.client.on("close", () => {
      this.connected = false;
    });
    this.client.on("error", (err) => {
      this.connected = false;
      logWarn("mqtt", "Broker/auth error", err instanceof Error ? err.message : String(err));
    });
    this.client.on("message", (topic, payload, packet) => {
      const text = payload.toString("utf8");
      const now = Date.now();
      const retained = Boolean(packet?.retain);
      recordTopicMessage(this.topicCache, topic, text, now, retained, this.maxCachedTopics);
      applyPositionMessage(this.position, topic, text, this.prefix, now, retained);
    });
  }

  async stop(): Promise<void> {
    const c = this.client;
    this.client = null;
    this.connected = false;
    if (!c) return;
    await new Promise<void>((resolve) => c.end(true, {}, () => resolve()));
  }

  isConnected(): boolean {
    return this.connected;
  }

  getSnapshot(): PositionSnapshot & { stale: boolean } {
    const stale =
      this.position.updatedAt === undefined ||
      Date.now() - this.position.updatedAt > this.staleMs;
    return { ...this.position, stale };
  }

  queryTopics(opts?: MqttTopicQueryOptions): MqttTopicQueryResult {
    return queryTopicCache(this.topicCache, opts);
  }

  getLiveContextHeader(now = Date.now()): string {
    return formatLiveContextHeader(this.position, now, this.staleMs);
  }
}
