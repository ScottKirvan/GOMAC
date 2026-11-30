import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { DashboardConfig } from "./config.js";
import { redactPositionForPublic } from "./dashboardState.js";
import { buildLiveUpdate, createLiveStream, type LiveStream } from "./liveStream.js";
import type { Logger } from "./logger.js";
import { coarsenPosition } from "./positionState.js";
import type { DashboardSnapshot, EnergyFlows, PositionState, PowerSummary } from "./types.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

function serveStatic(urlPath: string, res: import("node:http").ServerResponse): void {
  const safePath = normalize(urlPath === "/" ? "/index.html" : urlPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }

  const contentType = CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream";
  res.writeHead(200, { "content-type": contentType });
  createReadStream(filePath).pipe(res);
}

export interface DashboardServer {
  httpServer: Server;
  privateServer: Server;
  close(): Promise<void>;
}

function createHandler(getSnapshot: () => DashboardSnapshot, liveStream: LiveStream, overrideConfigJs?: string) {
  return (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse): void => {
    const reqPath = (req.url ?? "/").split("?")[0]!;
    if (overrideConfigJs !== undefined && reqPath === "/config.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
      res.end(overrideConfigJs);
      return;
    }
    if (req.url === "/stream") {
      liveStream.handle(req, res);
      return;
    }
    if (req.url === "/snapshot.json") {
      // Wildcard is fine here: read-only, no auth, no cookies -- there's
      // nothing same-origin policy would otherwise be protecting. This is
      // what lets a frontend hosted elsewhere (e.g. GitHub Pages) poll a
      // copy of this service exposed publicly (e.g. via Tailscale Funnel).
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "access-control-allow-origin": "*",
      });
      res.end(JSON.stringify(getSnapshot()));
      return;
    }
    serveStatic(reqPath, res);
  };
}

/**
 * Plain polling, not push: the browser fetches GET /snapshot.json on an
 * interval (see public/app.js) instead of holding a WebSocket open.
 * Something still has to hold the live MQTT connection and Open-Meteo
 * poll -- that part can't go away, MQTT is inherently a persistent
 * connection -- but nothing here needs bidirectional transport to the
 * browser, so plain HTTP is enough.
 *
 * Two servers, two ports, both loopback-only: `config.http.port` gets the
 * *redacted* snapshot (see dashboardState.redactPositionForPublic) and is
 * the one meant for `tailscale funnel` (public internet); `privatePort`
 * gets the full snapshot including position, meant for `tailscale serve`
 * (tailnet-only). Deliberately two ports rather than two paths on one --
 * Tailscale's serve/funnel don't reliably mix per-path on a single port
 * (whichever command runs last wins for the whole port), so port-level
 * separation is the only isolation that's actually load-bearing here.
 */
export function startServer(
  config: DashboardConfig,
  logger: Logger,
  getSnapshot: () => DashboardSnapshot,
  getPublicSnapshot: () => DashboardSnapshot,
  liveStream: LiveStream,
  publicLiveStream: LiveStream,
  overrideConfigJs?: string,
): DashboardServer {
  const httpServer = createServer(createHandler(getPublicSnapshot, publicLiveStream, overrideConfigJs));
  const privateServer = createServer(createHandler(getSnapshot, liveStream, overrideConfigJs));

  httpServer.listen(config.http.port, config.http.host, () => {
    logger.info(`public (approximate position) dashboard listening at http://${config.http.host}:${config.http.port}`);
  });
  privateServer.listen(config.http.privatePort, config.http.host, () => {
    logger.info(`private (full, incl. position) dashboard listening at http://${config.http.host}:${config.http.privatePort} -- publish this one with 'tailscale serve', never 'funnel'`);
  });

  return {
    httpServer,
    privateServer,
    close: () => {
      // Open streams would otherwise keep server.close() from ever resolving.
      liveStream.close();
      publicLiveStream.close();
      const closed = Promise.all([
        new Promise<void>((resolve, reject) => httpServer.close((err) => (err ? reject(err) : resolve()))),
        new Promise<void>((resolve, reject) => privateServer.close((err) => (err ? reject(err) : resolve()))),
      ]).then(() => undefined);
      // close() only drops idle keep-alive sockets; a browser connection with a
      // request still in flight would otherwise hold shutdown open indefinitely.
      httpServer.closeAllConnections();
      privateServer.closeAllConnections();
      return closed;
    },
  };
}

export interface DashboardDataSource {
  getSnapshot: () => DashboardSnapshot;
  getLiveFields: () => { power: PowerSummary; position: PositionState; flows?: EnergyFlows };
}

/**
 * Shared server composition used by production (`index.ts`), `dev:mock`, and
 * E2E tests so public redaction and dual-port stream wiring are tested as one.
 */
export function createDashboardServer(
  config: DashboardConfig,
  logger: Logger,
  source: DashboardDataSource,
  overrideConfigJs?: string,
): DashboardServer {
  const liveStreamOptions = { ...config.liveStream, logger };
  return startServer(
    config,
    logger,
    source.getSnapshot,
    () => redactPositionForPublic(source.getSnapshot()),
    createLiveStream({
      ...liveStreamOptions,
      getUpdate: () => {
        const f = source.getLiveFields();
        return buildLiveUpdate(f.power, f.position, f.flows);
      },
    }),
    createLiveStream({
      ...liveStreamOptions,
      getUpdate: () => {
        const f = source.getLiveFields();
        return buildLiveUpdate(f.power, coarsenPosition(f.position), f.flows);
      },
    }),
    overrideConfigJs,
  );
}
