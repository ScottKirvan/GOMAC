/**
 * Lightweight cached connectivity probe for cloud `agy` reachability.
 */
import { logInfo, logWarn } from "../utils/logger.js";

export interface OfflineProbeOptions {
  url?: string;
  timeoutMs?: number;
  cacheMs?: number;
  fetchFn?: typeof fetch;
}

const DEFAULT_PROBE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_TIMEOUT_MS = 3_000;
const DEFAULT_CACHE_MS = 15_000;

export class OfflineProbe {
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly cacheMs: number;
  private readonly fetchFn: typeof fetch;
  private lastResult = true;
  private lastCheckedAt = 0;

  constructor(opts: OfflineProbeOptions = {}) {
    this.url = opts.url ?? DEFAULT_PROBE_URL;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cacheMs = opts.cacheMs ?? DEFAULT_CACHE_MS;
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  getCached(): boolean {
    return this.lastResult;
  }

  markOffline(): void {
    if (this.lastResult) {
      logWarn("offline", "Marked offline after agy connectivity/auth failure");
    }
    this.lastResult = false;
    this.lastCheckedAt = Date.now();
  }

  async check(force = false): Promise<boolean> {
    const now = Date.now();
    if (!force && this.lastCheckedAt > 0 && now - this.lastCheckedAt < this.cacheMs) {
      return this.lastResult;
    }

    const prev = this.lastResult;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      await this.fetchFn(this.url, { method: "HEAD", signal: controller.signal });
      this.lastResult = true;
    } catch {
      this.lastResult = false;
    } finally {
      clearTimeout(timer);
      this.lastCheckedAt = Date.now();
    }

    if (this.lastResult !== prev) {
      if (this.lastResult) logInfo("offline", "Connectivity restored (online)");
      else logWarn("offline", "Connectivity lost (offline)");
    }
    return this.lastResult;
  }
}
