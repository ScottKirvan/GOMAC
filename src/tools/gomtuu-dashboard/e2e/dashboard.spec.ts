import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { createMockSnapshot } from "../dev/mockData.js";
import { loadConfig } from "../src/config.js";
import type { Logger } from "../src/logger.js";
import { createDashboardServer, type DashboardServer } from "../src/server.js";
import type { DashboardSnapshot } from "../src/types.js";

const SAME_ORIGIN_CONFIG_JS = `window.GOMAC_API_BASE_PRIVATE = "";\nwindow.GOMAC_API_BASE_PUBLIC = "";\nwindow.GOMAC_WIFI_URL = "";\n`;

const silentLogger: Logger = { info() {}, warn() {}, error() {} };

const MOCK_GEOCODE = {
  city: "Philadelphia",
  locality: "South Philadelphia",
  principalSubdivision: "Pennsylvania",
  principalSubdivisionCode: "US-PA",
  countryCode: "US",
  localityInfo: {
    administrative: [{ name: "Philadelphia County", description: "county in Pennsylvania" }],
    informative: [{ name: "America/New_York", description: "time zone" }],
  },
};

async function startTestServer(
  getSnapshot: () => DashboardSnapshot,
  envOverrides: Record<string, string> = {},
  overrideConfigJs?: string,
) {
  const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0", ...envOverrides });
  const server = createDashboardServer(
    config,
    silentLogger,
    {
      getSnapshot,
      getLiveFields: () => {
        const s = getSnapshot();
        return { power: s.victron.power, position: s.position, flows: s.victron.flows };
      },
    },
    overrideConfigJs,
  );

  await Promise.all([
    new Promise((r) => server.httpServer.once("listening", r)),
    new Promise((r) => server.privateServer.once("listening", r)),
  ]);

  const publicPort = (server.httpServer.address() as AddressInfo).port;
  const privatePort = (server.privateServer.address() as AddressInfo).port;
  return {
    server,
    publicUrl: `http://127.0.0.1:${publicPort}`,
    privateUrl: `http://127.0.0.1:${privatePort}`,
  };
}

async function installHermeticRoutes(
  page: Page,
  {
    privateUrl,
    publicUrl,
    onGeocode,
  }: { privateUrl: string; publicUrl: string; onGeocode?: (url: URL) => void },
) {
  await page.route("**/*", async (route) => {
    const urlStr = route.request().url();
    const url = new URL(urlStr);

    if (url.pathname.endsWith("/config.js")) {
      return route.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: `
          window.GOMAC_API_BASE_PRIVATE = ${JSON.stringify(privateUrl)};
          window.GOMAC_API_BASE_PUBLIC = ${JSON.stringify(publicUrl)};
          window.GOMAC_WIFI_URL = "https://theflea:9090/wifi";
        `,
      });
    }

    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
      return route.fulfill({ status: 200, contentType: "text/css", body: "" });
    }

    if (url.hostname === "api.bigdatacloud.net") {
      onGeocode?.(url);
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(MOCK_GEOCODE) });
    }

    if (url.hostname === "127.0.0.1") {
      return route.continue();
    }

    // Fail any unexpected external network request so tests remain hermetic.
    return route.abort();
  });
}

interface PageError {
  text: string;
  url: string;
}

function trackErrors(page: Page): PageError[] {
  const errors: PageError[] = [];
  page.on("pageerror", (err) => errors.push({ text: err.message, url: "" }));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push({ text: msg.text(), url: msg.location().url });
  });
  return errors;
}

async function firstStreamEvent(baseUrl: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}/stream`, { signal: controller.signal });
  const reader = res.body!.getReader();
  let text = "";
  while (!text.includes("event: live\ndata: ") || !text.slice(text.indexOf("event: live")).includes("\n\n")) {
    const { value } = await reader.read();
    text += new TextDecoder().decode(value);
  }
  controller.abort();
  const block = text.slice(text.indexOf("event: live"));
  return JSON.parse(block.slice(block.indexOf("data: ") + 6, block.indexOf("\n\n"))) as Record<string, unknown>;
}

test.describe("GOMAC Dashboard E2E", () => {
  let server: DashboardServer | undefined;
  let snapshot: DashboardSnapshot;
  let publicUrl = "";
  let privateUrl = "";

  test.beforeEach(async () => {
    snapshot = createMockSnapshot();
    const started = await startTestServer(() => snapshot);
    server = started.server;
    publicUrl = started.publicUrl;
    privateUrl = started.privateUrl;
  });

  test.afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  test("renders private tailnet dashboard, live SSE updates, and persists card state", async ({ page }) => {
    const errors = trackErrors(page);
    const geocodeUrls: URL[] = [];
    await installHermeticRoutes(page, { privateUrl, publicUrl, onGeocode: (u) => geocodeUrls.push(u) });

    await page.goto(`${publicUrl}/`);

    await expect(page.locator("#connState")).toHaveText("live · streaming");
    await expect(page.locator("#netLock")).toBeVisible();
    await expect(page.locator("#netLock")).toHaveClass(/tailnet/);

    // Power Gauge: (200Ah - 27.2Ah) * 12.8V = 2211.84 Wh -> 2.21kWh
    await expect(page.locator("#socNum")).toContainText("2.21kWh");
    await expect(page.locator("#batteryReading")).toHaveText("+154 W");
    await expect(page.locator("#powerChart svg")).toBeVisible();

    // Victron devices: remaining_mins 65535 renders as ∞ in tiles, and expand state persists across reload
    const bmvCard = page.locator(".device-card", { hasText: "BMV-712 Smart" });
    await expect(bmvCard).toBeVisible();
    await expect(bmvCard.locator(".dc-tiles")).toContainText("∞");
    await bmvCard.locator(".dc-toggle").click();
    await expect(bmvCard.locator(".dc-more")).toBeVisible();
    await expect(bmvCard.locator(".dc-more")).toContainText("AA:BB:CC:11:22:33");

    // Location card: exact geocode coords, °C/°F, floating dial (-90° -> 270° for courseDeg=90), 41 ft, forecast
    expect(geocodeUrls.length).toBeGreaterThan(0);
    expect(geocodeUrls[0]!.searchParams.get("latitude")).toBe("39.9234");
    expect(geocodeUrls[0]!.searchParams.get("longitude")).toBe("-75.1635");
    await expect(page.locator("#weatherBody")).toContainText("South Philadelphia, Philadelphia County, PA");
    await expect(page.locator("#weatherBody")).toContainText("12°C");
    await expect(page.locator("#weatherBody")).toContainText("54°F");
    await expect(page.locator("#wxDial")).toHaveAttribute("transform", "rotate(270.0 32 32)");
    await expect(page.locator(".wx-alt-svg")).toHaveAttribute("aria-label", "Altitude 41 ft");
    await expect(page.locator(".wx-forecast .wx-day")).toHaveCount(4);

    // Connectivity card: private SSID, signal dBm, hotspot count, scoped WAN RTT, Starlink
    await expect(page.locator("#connectivityBody")).toContainText("Skynet");
    await expect(page.locator("#connectivityBody")).toContainText("-53 dBm");
    await expect(page.locator("#connectivityBody")).toContainText("1 on hotspot");
    await expect(page.locator(".conn-mini-card", { hasText: "WAN" }).locator(".conn-mini-val")).toHaveText("40ms");
    await expect(page.locator("#connectivityBody")).toContainText("Starlink · CONNECTED · 48W");

    // Now Playing
    await expect(page.locator("#nowPlaying")).toContainText("Midnight City");
    await expect(page.locator("#nowPlaying")).toContainText("M83");

    // Live SSE stream updates DOM before the 10s poll
    snapshot.position.courseDeg = 180;
    snapshot.victron.power.current = -10;
    await expect(page.locator("#wxDial")).toHaveAttribute("transform", "rotate(180.0 32 32)", { timeout: 3000 });
    await expect(page.locator("#batteryReading")).toHaveText("-134 W", { timeout: 3000 });

    // Hamburger menu
    await expect(page.locator("#navDropdown")).toBeHidden();
    await page.click("#menuToggle");
    await expect(page.locator("#navDropdown")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#navDropdown")).toBeHidden();

    // Reload preserves expanded device card
    await page.reload();
    await expect(page.locator(".device-card", { hasText: "BMV-712 Smart" }).locator(".dc-more")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("redacts public API, falls back when private fails, and hydrates offline cache", async ({ page }) => {
    const errors = trackErrors(page);

    // Verify server-side redaction directly on public /snapshot.json and /stream
    const pubSnap = (await (await fetch(`${publicUrl}/snapshot.json`)).json()) as DashboardSnapshot;
    expect(pubSnap.position.latitude).toBe(39.9);
    expect(pubSnap.position.longitude).toBe(-75.2);
    expect(pubSnap.position.coarse).toBe(true);
    expect(pubSnap.position.accuracyM).toBeUndefined();
    expect(pubSnap.position.altitudeM).toBeUndefined();
    expect(pubSnap.weather.sourceLatitude).toBeUndefined();
    expect(pubSnap.weather.sourceLongitude).toBeUndefined();
    expect(pubSnap.connectivity.ssid).toBeUndefined();
    expect(pubSnap.connectivity.signalDbm).toBeUndefined();
    expect(pubSnap.connectivity.apClients).toBeUndefined();

    const pubStream = await firstStreamEvent(publicUrl);
    expect(pubStream.position).toMatchObject({ latitude: 39.9, longitude: -75.2, speedMps: 11, courseDeg: 90, coarse: true });

    const geocodeUrls: URL[] = [];
    await installHermeticRoutes(page, { privateUrl, publicUrl, onGeocode: (u) => geocodeUrls.push(u) });
    await page.route(`${privateUrl}/**`, (route) => route.abort());

    await page.goto(`${publicUrl}/`);

    await expect(page.locator("#connState")).toHaveText("live · streaming");
    await expect(page.locator("#netLock")).not.toHaveClass(/tailnet/);
    expect(geocodeUrls.length).toBeGreaterThan(0);
    expect(geocodeUrls[0]!.searchParams.get("latitude")).toBe("39.9");
    expect(geocodeUrls[0]!.searchParams.get("longitude")).toBe("-75.2");

    await expect(page.locator("#weatherBody")).toContainText("Near South Philadelphia, Philadelphia County, PA");
    await expect(page.locator(".wx-alt-svg")).toHaveAttribute("aria-label", "Altitude unknown");
    await expect(page.locator(".wx-alt-svg")).toContainText("—");
    await expect(page.locator(".conn-wifi-pill")).toHaveCount(0);

    // Simulate Gomtuu completely offline and reload: localStorage cache keeps telemetry visible
    await page.route(`${publicUrl}/snapshot.json*`, (route) => route.abort());
    await page.route(`${publicUrl}/stream*`, (route) => route.abort());
    await page.reload();

    await expect(page.locator("#connState")).toContainText("offline · cached");
    await expect(page.locator("#weatherBody")).toContainText("Near South Philadelphia, Philadelphia County, PA");
    await expect(page.locator("#socNum")).toContainText("2.21kWh");

    // Only the requests this test blocks on purpose may fail, plus app.js
    // reporting the resulting failed poll; anything else is a real error.
    const blocked = [`${privateUrl}/`, `${publicUrl}/snapshot.json`, `${publicUrl}/stream`];
    const unexpected = errors.filter(
      (e) =>
        !(e.text.startsWith("Failed to load resource") && blocked.some((prefix) => e.url.startsWith(prefix))) &&
        !e.text.startsWith("failed to fetch dashboard snapshot"),
    );
    expect(unexpected).toEqual([]);
  });

  test("falls back on hanging tailnet probe and switches to tailnet in background", async ({ page }) => {
    await installHermeticRoutes(page, { privateUrl, publicUrl });

    // Hang the private probe past PROBE_TIMEOUT_MS (3s) so client falls back to public
    let hangPrivate = true;
    const hungResolvers: (() => void)[] = [];
    await page.route(`${privateUrl}/**`, async (route) => {
      if (hangPrivate) {
        await new Promise<void>((resolve) => hungResolvers.push(resolve));
        return route.abort().catch(() => {});
      }
      return route.continue();
    });

    await page.goto(`${publicUrl}/`);
    await expect(page.locator("#connState")).toHaveText("live · streaming", { timeout: 8000 });
    await expect(page.locator("#netLock")).not.toHaveClass(/tailnet/);
    await expect(page.locator("#weatherBody")).toContainText("Near South Philadelphia");

    // Release any hung background probe, unblock private port, and trigger visibilitychange
    hangPrivate = false;
    while (hungResolvers.length > 0) hungResolvers.pop()!();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

    await expect(page.locator("#netLock")).toHaveClass(/tailnet/, { timeout: 6000 });
    await expect(page.locator("#connectivityBody")).toContainText("Skynet");
    await expect(page.locator(".wx-alt-svg")).toHaveAttribute("aria-label", "Altitude 41 ft");
  });

  test("shows unreachable when offline with no cache, and falls back to polling on 503 stream", async ({ page }) => {
    await installHermeticRoutes(page, { privateUrl, publicUrl });
    await page.route(`${privateUrl}/**`, (route) => route.abort());
    await page.route(`${publicUrl}/snapshot.json*`, (route) => route.abort());
    await page.route(`${publicUrl}/stream*`, (route) => route.abort());

    await page.goto(`${publicUrl}/`);
    await expect(page.locator("#connState")).toHaveText("unreachable — retrying");

    // Now test 503 stream cap fallback with a fresh server at LIVE_STREAM_MAX_CLIENTS=0
    await server?.close();
    const capped = await startTestServer(() => snapshot, { LIVE_STREAM_MAX_CLIENTS: "0" });
    server = capped.server;

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await installHermeticRoutes(page, { privateUrl: capped.privateUrl, publicUrl: capped.publicUrl });
    await page.goto(`${capped.publicUrl}/`);

    await expect(page.locator("#connState")).toHaveText("live");
    await expect(page.locator("#socNum")).toContainText("2.21kWh");
  });
});

test.describe("Service Worker offline shell", () => {
  test.use({ serviceWorkers: "allow" });

  let server: DashboardServer | undefined;
  let publicUrl = "";
  let privateUrl = "";

  test.beforeEach(async () => {
    const snapshot = createMockSnapshot();
    // Same-origin config, served by the server itself: once sw.js controls the
    // page, page.route() no longer sees config.js, so the default (production)
    // config.js must never be what the service worker fetches and caches.
    const started = await startTestServer(() => snapshot, {}, SAME_ORIGIN_CONFIG_JS);
    server = started.server;
    publicUrl = started.publicUrl;
    privateUrl = started.privateUrl;
  });

  test.afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  test("serves cached app shell offline via sw.js", async ({ page }) => {
    await installHermeticRoutes(page, { privateUrl, publicUrl });
    await page.goto(`${publicUrl}/`);
    await expect(page.locator("#connState")).toHaveText("live · streaming");

    // Wait for sw.js to install and control the page
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
        });
      }
    });

    // Reload once under sw.js control so it caches the shell
    await page.reload();
    await expect(page.locator("#connState")).toHaveText(/^live/);

    // Take the server down entirely: only sw.js's cache can serve the shell now
    await server!.close();
    server = undefined;
    const offline = await page.reload();

    expect(offline?.fromServiceWorker()).toBe(true);
    await expect(page.locator("#connState")).toContainText("offline · cached");
    await expect(page.locator("#socNum")).toContainText("2.21kWh");
  });
});
