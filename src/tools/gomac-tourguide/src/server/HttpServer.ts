/**
 * Loopback-only HTTP + SSE server (`127.0.0.1:8092`) for `gomac-tourguide`.
 * Exposed privately via Tailscale Serve (never Tailscale Funnel).
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import type { ModelOption, PermissionMode } from "../backends/types.js";
import type { MqttContextProvider } from "../mqtt/MqttContextProvider.js";
import { TurnActiveError, type SessionCoordinator } from "../sessions/SessionCoordinator.js";
import { loadSkills, renderSkillPrompt } from "../skills/SkillLoader.js";
import { logError } from "../utils/logger.js";
import { OfflineProbe } from "./OfflineProbe.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const VALID_MODES = new Set<PermissionMode>(["readonly", "standard", "full"]);
const MODELS_CACHE_MS = 5 * 60_000;

export interface HttpServerOptions {
  port?: number;
  host?: string;
  allowedOrigin?: string;
  publicDir: string;
  skillsDir: string;
  coordinator: SessionCoordinator;
  mqttProvider?: MqttContextProvider;
  offlineProbe?: OfflineProbe;
  getModels?: () => Promise<ModelOption[]>;
  getUsage?: () => Promise<string>;
  version?: string;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void> | void;

export class TourGuideHttpServer {
  readonly server: Server;
  private readonly port: number;
  private readonly host: string;
  private readonly allowedOrigin?: string;
  private readonly publicDir: string;
  private readonly skillsDir: string;
  private readonly coordinator: SessionCoordinator;
  private readonly mqttProvider?: MqttContextProvider;
  private readonly offlineProbe: OfflineProbe;
  private readonly getModels: () => Promise<ModelOption[]>;
  private readonly getUsage?: () => Promise<string>;
  private readonly version: string;
  private readonly sseClients = new Set<ServerResponse>();
  private readonly routes: Record<string, RouteHandler>;

  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private cachedModels: { models: ModelOption[]; fetchedAt: number } | null = null;
  private agyAuth: "ok" | "failed" = "ok";

  constructor(opts: HttpServerOptions) {
    this.port = opts.port ?? 8092;
    this.host = opts.host ?? "127.0.0.1";
    this.allowedOrigin =
      opts.allowedOrigin === "" ? undefined : (opts.allowedOrigin ?? "https://www.scottkirvan.com");
    this.publicDir = opts.publicDir;
    this.skillsDir = opts.skillsDir;
    this.coordinator = opts.coordinator;
    this.mqttProvider = opts.mqttProvider;
    this.offlineProbe = opts.offlineProbe ?? new OfflineProbe();
    this.getModels = opts.getModels ?? (async () => []);
    this.getUsage = opts.getUsage;
    this.version = opts.version ?? "0.1.0";

    this.routes = {
      "GET /api/stream": (req, res) => this.handleStream(req, res),
      "GET /api/status": async (_req, res) => {
        const online = await this.offlineProbe.check();
        this.sendJson(res, 200, this.buildStatusPayload(online));
      },
      "GET /api/skills": (_req, res) => {
        this.sendJson(res, 200, { skills: loadSkills(this.skillsDir) });
      },
      "GET /api/models": (_req, res) => this.handleModels(res),
      "GET /api/usage": (_req, res) => this.handleUsage(res),
      "GET /api/chat": (_req, res) => {
        this.sendJson(res, 200, this.coordinator.getState());
      },
      "POST /api/chat/abort": (_req, res) => {
        this.sendJson(res, 200, { aborted: this.coordinator.abort() });
      },
      "POST /api/chat/reset": (_req, res) => this.handleReset(res),
      "PATCH /api/chat/settings": (req, res) => this.handleSettings(req, res),
      "POST /api/chat/message": (req, res) => this.handleMessage(req, res),
    };

    this.server = createServer((req, res) => {
      void this.dispatch(req, res);
    });
  }

  async start(): Promise<{ host: string; port: number }> {
    await this.offlineProbe.check(true);
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.port, this.host, () => {
        this.server.off("error", reject);
        resolve();
      });
    });

    this.statusTimer = setInterval(() => {
      void this.offlineProbe.check().then((online) => {
        this.broadcast("status", this.buildStatusPayload(online));
      });
    }, 15_000);

    const addr = this.server.address();
    if (addr && typeof addr === "object") {
      return { host: addr.address, port: addr.port };
    }
    return { host: this.host, port: this.port };
  }

  async close(): Promise<void> {
    if (this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
    this.coordinator.abort();
    const deadline = Date.now() + 4_000;
    while (this.coordinator.isTurnActive() && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    for (const client of this.sseClients) {
      try {
        client.end();
      } catch {
        // Ignore closed stream.
      }
    }
    this.sseClients.clear();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const method = req.method ?? "GET";
      const path = (req.url ?? "/").split("?")[0] ?? "/";
      const origin = typeof req.headers["origin"] === "string" ? req.headers["origin"] : "";
      const isTrustedOrigin = Boolean(this.allowedOrigin && origin === this.allowedOrigin);

      if (path.startsWith("/api/")) {
        if (isTrustedOrigin && this.allowedOrigin) {
          res.setHeader("Access-Control-Allow-Origin", this.allowedOrigin);
          res.setHeader("Vary", "Origin");
        }
        if (method === "OPTIONS") {
          if (!isTrustedOrigin || !this.allowedOrigin) {
            this.sendJson(res, 403, { error: "Cross-site requests are forbidden." });
            return;
          }
          res.writeHead(204, {
            "access-control-allow-origin": this.allowedOrigin,
            "access-control-allow-methods": "GET, POST, PATCH",
            "access-control-allow-headers": "content-type",
            vary: "Origin",
          });
          res.end();
          return;
        }
      }

      if (method === "POST" || method === "PATCH") {
        const csrfErr = this.checkMutationHeaders(req);
        if (csrfErr) {
          this.sendJson(res, csrfErr.status, { error: csrfErr.message });
          return;
        }
      }

      const handler = this.routes[`${method} ${path}`];
      if (handler) {
        await handler(req, res);
        return;
      }

      if (method === "GET") {
        this.serveStatic(path, res);
        return;
      }

      this.sendJson(res, 404, { error: "Not found" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logError("http", "Unhandled request error", msg);
      if (!res.headersSent) {
        this.sendJson(res, 500, { error: "Internal server error" });
      } else {
        res.end();
      }
    }
  }

  private checkMutationHeaders(
    req: IncomingMessage,
  ): { status: number; message: string } | null {
    const origin = typeof req.headers["origin"] === "string" ? req.headers["origin"] : "";
    const secFetchSite = req.headers["sec-fetch-site"];
    const isTrustedCrossOrigin = Boolean(this.allowedOrigin && origin === this.allowedOrigin);

    if (
      typeof secFetchSite === "string" &&
      secFetchSite !== "same-origin" &&
      secFetchSite !== "none" &&
      !isTrustedCrossOrigin
    ) {
      return { status: 403, message: "Cross-site requests are forbidden." };
    }

    if (origin.length > 0 && !isTrustedCrossOrigin) {
      const host = req.headers["host"];
      const sameHostOrigin =
        typeof host === "string" &&
        (origin === `http://${host}` || origin === `https://${host}`);
      if (!sameHostOrigin && secFetchSite !== "same-origin" && secFetchSite !== "none") {
        return { status: 403, message: "Origin mismatch." };
      }
    }

    const ct = req.headers["content-type"] ?? "";
    if (!ct.toLowerCase().startsWith("application/json")) {
      return { status: 415, message: "Content-Type must be application/json." };
    }
    return null;
  }

  private handleStream(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(`event: status\ndata: ${JSON.stringify(this.buildStatusPayload())}\n\n`);
    this.sseClients.add(res);
    req.on("close", () => this.sseClients.delete(res));
  }

  private async handleModels(res: ServerResponse): Promise<void> {
    if (this.cachedModels && Date.now() - this.cachedModels.fetchedAt < MODELS_CACHE_MS) {
      this.sendJson(res, 200, { models: this.cachedModels.models });
      return;
    }
    if (this.coordinator.isTurnActive()) {
      this.sendJson(res, 409, { error: "Cannot refresh models while a turn is active." });
      return;
    }
    try {
      const models = await this.getModels();
      this.cachedModels = { models, fetchedAt: Date.now() };
      this.sendJson(res, 200, { models });
    } catch (e) {
      this.sendJson(res, 502, {
        error: e instanceof Error ? e.message : "Failed to list models",
      });
    }
  }

  private async handleUsage(res: ServerResponse): Promise<void> {
    if (this.coordinator.isTurnActive()) {
      this.sendJson(res, 409, { error: "Cannot check plan usage while a turn is active." });
      return;
    }
    if (!this.getUsage) {
      this.sendJson(res, 502, { error: "Plan usage is not configured." });
      return;
    }
    try {
      const usage = await this.getUsage();
      this.sendJson(res, 200, { usage });
    } catch (e) {
      this.sendJson(res, 502, {
        error: e instanceof Error ? e.message : "Failed to fetch plan usage",
      });
    }
  }

  private handleReset(res: ServerResponse): void {
    try {
      const meta = this.coordinator.reset();
      this.sendJson(res, 200, { meta });
    } catch (e) {
      if (e instanceof TurnActiveError) {
        this.sendJson(res, 409, { error: e.message });
        return;
      }
      throw e;
    }
  }

  private async handleSettings(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let body: Record<string, unknown>;
    try {
      body = await this.readJsonBody(req);
    } catch {
      this.sendJson(res, 400, { error: "Invalid JSON" });
      return;
    }

    const patch: { permissionMode?: PermissionMode; model?: string } = {};
    if ("permissionMode" in body) {
      if (
        typeof body["permissionMode"] !== "string" ||
        !VALID_MODES.has(body["permissionMode"] as PermissionMode)
      ) {
        this.sendJson(res, 400, { error: "Invalid permissionMode" });
        return;
      }
      patch.permissionMode = body["permissionMode"] as PermissionMode;
    }
    if (typeof body["model"] === "string") patch.model = body["model"];

    this.sendJson(res, 200, { meta: this.coordinator.updateSettings(patch) });
  }

  private async handleMessage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const online = await this.offlineProbe.check();
    if (!online) {
      this.sendJson(res, 503, { error: "Offline — cloud AI is unreachable right now." });
      return;
    }

    if (this.coordinator.isTurnActive()) {
      this.sendJson(res, 409, { error: "A turn is already in progress." });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await this.readJsonBody(req);
    } catch {
      this.sendJson(res, 400, { error: "Invalid JSON" });
      return;
    }

    let prompt = typeof body["prompt"] === "string" ? body["prompt"].trim() : "";
    let displayPrompt = prompt;
    if (typeof body["skillName"] === "string" && body["skillName"]) {
      const skill = loadSkills(this.skillsDir).find((s) => s.name === body["skillName"]);
      if (!skill) {
        this.sendJson(res, 404, { error: `Skill not found: ${body["skillName"]}` });
        return;
      }
      try {
        const params = (body["params"] ?? {}) as Record<string, string>;
        prompt = renderSkillPrompt(skill, params);
        displayPrompt = `/${skill.name}`;
      } catch (e) {
        this.sendJson(res, 400, { error: e instanceof Error ? e.message : "Invalid params" });
        return;
      }
    }

    if (!prompt) {
      this.sendJson(res, 400, { error: "Prompt is required" });
      return;
    }

    const audioEnabled = body["audioEnabled"] === true;
    this.broadcast("user_message", { content: displayPrompt });

    void this.coordinator
      .sendMessage(
        prompt,
        {
        onTurnStart: (turnId) => this.broadcast("turn_start", { turnId }),
        onThoughtDelta: (text) => this.broadcast("thought_delta", { text }),
        onTextPreview: (text) => this.broadcast("text_preview", { text }),
        onTextDelta: (text) => this.broadcast("text_delta", { text }),
        onToolCall: (name, parameters, toolId) =>
          this.broadcast("tool_call", { toolId, name, parameters }),
        onToolResult: (toolId, output) => this.broadcast("tool_result", { toolId, output }),
        onLookupResult: (steps) => this.broadcast("lookup_result", { steps }),
        onBridgeAction: (action) => this.broadcast("bridge_action", { action }),
        onPermissionDenied: (denials) => this.broadcast("permission_denied", { denials }),
        onUsage: (usage) => this.broadcast("usage", usage),
        onError: (err) => {
          if (err.errorCode === "agy_auth") {
            this.agyAuth = "failed";
            this.broadcast("status", this.buildStatusPayload());
          } else if (
            /network|offline|econn|etimedout|enotfound|fetch failed/i.test(err.message)
          ) {
            this.offlineProbe.markOffline();
            this.broadcast("status", this.buildStatusPayload(false));
          }
          this.broadcast("turn_error", err);
        },
        onTurnDone: (done) => {
          if (done.clean && this.agyAuth !== "ok") {
            this.agyAuth = "ok";
            this.broadcast("status", this.buildStatusPayload());
          }
          this.broadcast("turn_done", done);
        },
        },
        { audioEnabled },
      )
      .catch((err) => {
        this.broadcast("turn_error", {
          message: err instanceof Error ? err.message : "Turn failed",
        });
      });

    this.sendJson(res, 202, { accepted: true });
  }

  private buildStatusPayload(online = this.offlineProbe.getCached()) {
    const state = this.coordinator.getState();
    return {
      online,
      agyAuth: this.agyAuth,
      mqttConnected: this.mqttProvider?.isConnected() ?? false,
      gps: this.mqttProvider?.getSnapshot() ?? { stale: true },
      permissionMode: state.meta.permissionMode,
      activeModel: state.meta.model ?? null,
      turnActive: state.turnActive,
      version: this.version,
    };
  }

  private broadcast(event: string, data: unknown): void {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(frame);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(body));
  }

  private async readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, unknown>;
  }

  private serveStatic(urlPath: string, res: ServerResponse): void {
    if (urlPath === "/config.js") {
      res.writeHead(200, {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end('window.GOMAC_TOURGUIDE_API_BASE = "";\n');
      return;
    }
    const safePath = normalize(urlPath === "/" ? "/index.html" : urlPath).replace(
      /^(\.\.[/\\])+/,
      "",
    );
    const filePath = join(this.publicDir, safePath);
    if (!filePath.startsWith(this.publicDir) || !existsSync(filePath) || !statSync(filePath).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
    });
    createReadStream(filePath).pipe(res);
  }
}
