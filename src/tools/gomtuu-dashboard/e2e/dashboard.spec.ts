import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { loadConfig } from "../src/config.js";
import { redactPositionForPublic } from "../src/dashboardState.js";
import { buildLiveUpdate, createLiveStream } from "../src/liveStream.js";
import type { Logger } from "../src/logger.js";
import { createMockSnapshot } from "../src/mockData.js";
import { coarsenPosition } from "../src/positionState.js";
import { startServer, type DashboardServer } from "../src/server.js";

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

async function startMockServer() {
  const config = loadConfig({ HTTP_PORT: "0", HTTP_PRIVATE_PORT: "0" });
  const options = { ...config.liveStream, logger: silentLogger };
  const snapshot = createMockSnapshot();

  const server = startServer(
    config,
    silentLogger,
    () => snapshot,
    () => redactPositionForPublic(snapshot),
    createLiveStream({
      ...options,
      getUpdate: () => buildLiveUpdate(snapshot.victron.power, snapshot.position, snapshot.victron.flows),
    }),
    createLiveStream({
      ...options,
      getUpdate: () => buildLiveUpdate(snapshot.victron.power, coarsenPosition(snapshot.position), snapshot.victron.flows),
    }),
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

test.describe("GOMAC Dashboard E2E", () => {
  let server: DashboardServer | undefined;
  let publicUrl = "";
  let privateUrl = "";

  test.beforeEach(async () => {
    const started = await startMockServer();
    server = started.server;
    publicUrl = started.publicUrl;
    privateUrl = started.privateUrl;
  });

  test.afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  test("renders private tailnet dashboard with zero runtime errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.route("**/config.js*", (route) =>
      route.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: `
          window.GOMAC_API_BASE_PRIVATE = ${JSON.stringify(privateUrl)};
          window.GOMAC_API_BASE_PUBLIC = ${JSON.stringify(publicUrl)};
          window.GOMAC_WIFI_URL = "https://theflea:9090/wifi";
        `,
      }),
    );

    await page.route("https://api.bigdatacloud.net/**", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(MOCK_GEOCODE) }),
    );

    await page.goto(`${publicUrl}/`);

    // Connection badge reaches live streaming and tailnet lock is shown
    await expect(page.locator("#connState")).toHaveText("live · streaming");
    await expect(page.locator("#netLock")).toBeVisible();
    await expect(page.locator("#netLock")).toHaveClass(/tailnet/);

    // Power Gauge & Victron device cards
    await expect(page.locator("#socNum")).toContainText("2.21kWh");
    await expect(page.locator("#sensorTables")).toContainText("BMV-712 Smart");

    // Location card: geocode link, °C + °F, floating dial rotated to 270° (-90°), altitude tape (~41 ft)
    await expect(page.locator("#weatherBody")).toContainText("South Philadelphia, Philadelphia County, PA");
    await expect(page.locator("#weatherBody")).toContainText("12°C");
    await expect(page.locator("#weatherBody")).toContainText("54°F");
    await expect(page.locator("#wxDial")).toHaveAttribute("transform", "rotate(270.0 32 32)");
    await expect(page.locator(".wx-alt-svg")).toHaveAttribute("aria-label", "Altitude 41 ft");

    // Connectivity card: private SSID, signal dBm, hotspot count, WAN/GW, Starlink
    await expect(page.locator("#connectivityBody")).toContainText("Skynet");
    await expect(page.locator("#connectivityBody")).toContainText("-53 dBm");
    await expect(page.locator("#connectivityBody")).toContainText("1 on hotspot");
    await expect(page.locator("#connectivityBody")).toContainText("40ms");
    await expect(page.locator("#connectivityBody")).toContainText("Starlink · CONNECTED · 48W");

    // Header hamburger menu interaction
    await expect(page.locator("#navDropdown")).toBeHidden();
    await page.click("#menuToggle");
    await expect(page.locator("#navDropdown")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#navDropdown")).toBeHidden();

    expect(errors).toEqual([]);
  });

  test("falls back to public endpoint, redacts private fields, and caches offline", async ({ page }) => {
    await page.route("**/config.js*", (route) =>
      route.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: `
          window.GOMAC_API_BASE_PRIVATE = ${JSON.stringify(privateUrl)};
          window.GOMAC_API_BASE_PUBLIC = ${JSON.stringify(publicUrl)};
          window.GOMAC_WIFI_URL = "https://theflea:9090/wifi";
        `,
      }),
    );

    await page.route("https://api.bigdatacloud.net/**", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(MOCK_GEOCODE) }),
    );

    // Block private port so client falls back to public Funnel port
    await page.route(`${privateUrl}/**`, (route) => route.abort());

    await page.goto(`${publicUrl}/`);

    await expect(page.locator("#connState")).toHaveText("live · streaming");
    await expect(page.locator("#weatherBody")).toContainText("Near South Philadelphia, Philadelphia County, PA");
    await expect(page.locator(".wx-alt-svg")).toHaveAttribute("aria-label", "Altitude 0 ft");
    await expect(page.locator("#connectivityBody")).not.toContainText("Skynet");
    await expect(page.locator(".conn-wifi-pill")).toHaveCount(0);

    // Now simulate Gomtuu offline (block API endpoints; keep static shell served) and reload
    await page.route("**/snapshot.json", (route) => route.abort());
    await page.route("**/stream", (route) => route.abort());
    await page.reload();

    await expect(page.locator("#connState")).toContainText("offline · cached");
    await expect(page.locator("#weatherBody")).toContainText("Near South Philadelphia, Philadelphia County, PA");
    await expect(page.locator("#socNum")).toContainText("2.21kWh");
  });
});
