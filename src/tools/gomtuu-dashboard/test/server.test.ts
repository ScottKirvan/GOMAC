import { connect, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { buildLiveUpdate, createLiveStream } from "../src/liveStream.js";
import type { Logger } from "../src/logger.js";
import { coarsenPosition } from "../src/positionState.js";
import { startServer, type DashboardServer } from "../src/server.js";
import type { DashboardSnapshot } from "../src/types.js";

const silentLogger: Logger = { info() {}, warn() {}, error() {} };
const position = { latitude: 44.3712, longitude: -64.3268, speedMps: 5.38, courseDeg: 271.6 };
const emptySnapshot = {} as DashboardSnapshot;

async function firstLiveEvent(port: number): Promise<{ contentType: string | null; data: unknown }> {
  const controller = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/stream`, { signal: controller.signal });
  const reader = res.body!.getReader();
  let text = "";
  while (!text.includes("event: live\ndata: ") || !text.slice(text.indexOf("event: live")).includes("\n\n")) {
    const { value } = await reader.read();
    text += new TextDecoder().decode(value);
  }
  controller.abort();
  const block = text.slice(text.indexOf("event: live"));
  const data = JSON.parse(block.slice(block.indexOf("data: ") + 6, block.indexOf("\n\n")));
  return { contentType: res.headers.get("content-type"), data };
}

describe("startServer /stream", () => {
  let server: DashboardServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("streams full position on the private port and coarse position on the public port", async () => {
    const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
    const options = { ...config.liveStream, logger: silentLogger };
    server = startServer(
      config,
      silentLogger,
      () => emptySnapshot,
      () => emptySnapshot,
      createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({ current: 2.5 }, position) }),
      createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({ current: 2.5 }, coarsenPosition(position)) }),
    );
    await Promise.all([
      new Promise((r) => server!.httpServer.once("listening", r)),
      new Promise((r) => server!.privateServer.once("listening", r)),
    ]);

    const priv = await firstLiveEvent((server.privateServer.address() as AddressInfo).port);
    expect(priv.contentType).toBe("text/event-stream");
    expect(priv.data).toMatchObject({ v: 1, power: { current: 2.5 }, position: { latitude: 44.3712, courseDeg: 271.6 } });

    const pub = await firstLiveEvent((server.httpServer.address() as AddressInfo).port);
    expect(pub.data).toMatchObject({ position: { latitude: 44.4, longitude: -64.3, speedMps: 5, courseDeg: 272, coarse: true } });
  });
});

describe("startServer static files", () => {
  let server: DashboardServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("serves the device photos as images", async () => {
    const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
    const options = { ...config.liveStream, logger: silentLogger };
    const stream = () => createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({}, {}) });
    server = startServer(config, silentLogger, () => emptySnapshot, () => emptySnapshot, stream(), stream());
    await new Promise((r) => server!.httpServer.once("listening", r));

    const res = await fetch(`http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}/img/victron/bmv-712.webp`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });

  it("ignores the cache-busting stamp on a file's address", async () => {
    const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
    const options = { ...config.liveStream, logger: silentLogger };
    const stream = () => createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({}, {}) });
    server = startServer(config, silentLogger, () => emptySnapshot, () => emptySnapshot, stream(), stream());
    await new Promise((r) => server!.httpServer.once("listening", r));

    const res = await fetch(`http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}/style.css?v=abc123`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/css; charset=utf-8");
  });

  it("serves the PWA manifest, service worker, and icons with correct content types", async () => {
    const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
    const options = { ...config.liveStream, logger: silentLogger };
    const stream = () => createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({}, {}) });
    server = startServer(config, silentLogger, () => emptySnapshot, () => emptySnapshot, stream(), stream());
    await new Promise((r) => server!.httpServer.once("listening", r));
    const base = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;

    const manifest = await fetch(`${base}/manifest.webmanifest`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("content-type")).toBe("application/manifest+json");

    const sw = await fetch(`${base}/sw.js`);
    expect(sw.status).toBe(200);
    expect(sw.headers.get("content-type")).toBe("text/javascript; charset=utf-8");

    const favicon = await fetch(`${base}/favicon.ico`);
    expect(favicon.status).toBe(200);
    expect(favicon.headers.get("content-type")).toBe("image/x-icon");

    const icon = await fetch(`${base}/img/icons/icon-192.png`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toBe("image/png");
  });
});

describe("startServer close", () => {
  it("resolves while a client still holds a connection open mid-request", async () => {
    const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
    const options = { ...config.liveStream, logger: silentLogger };
    const server = startServer(
      config,
      silentLogger,
      () => emptySnapshot,
      () => emptySnapshot,
      createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({}, {}) }),
      createLiveStream({ ...options, getUpdate: () => buildLiveUpdate({}, {}) }),
    );
    await Promise.all([
      new Promise((r) => server.httpServer.once("listening", r)),
      new Promise((r) => server.privateServer.once("listening", r)),
    ]);

    const socket = connect((server.httpServer.address() as AddressInfo).port, "127.0.0.1");
    await new Promise((r) => socket.once("connect", r));
    socket.write("GET /snapshot.json HTTP/1.1\r\nHost: 127.0.0.1\r\n");
    await new Promise((r) => setTimeout(r, 50));

    const closed = await Promise.race([
      server.close().then(() => "closed"),
      new Promise((r) => setTimeout(() => r("hung"), 1000)),
    ]);
    socket.destroy();
    expect(closed).toBe("closed");
  });
});
