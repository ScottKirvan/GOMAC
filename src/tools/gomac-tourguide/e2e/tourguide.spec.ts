import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  chmodSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { TourGuideHttpServer } from "../src/server/HttpServer.js";
import { OfflineProbe } from "../src/server/OfflineProbe.js";
import { SessionCoordinator } from "../src/sessions/SessionCoordinator.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "..", "public");

function createMockAgy(dir: string): string {
  const jsPath = join(dir, "mock-agy.mjs");
  writeFileSync(
    jsPath,
    `
import { readFileSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8").trim()).message.content;
console.log(JSON.stringify({ event: "init", conversation_id: "conv-e2e", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "thought", state: "DONE", text_delta: "Checking map" } }));
if (input.includes("AUTH_FAIL")) {
  console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "Not logged in" } }));
} else if (input.includes("SKILL_OK")) {
  console.log(JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 1,
      step_type: "agent_response",
      state: "DONE",
      text_delta: 'Skill ran!\\n@@GOMAC {"action":"show-map-pin","lat":45.5017,"lon":-73.5673,"label":"Montreal Pin","note":"Great view"}\\n@@GOMAC {"action":"show-notice","message":"Pin added"}\\n@@GOMAC {"action":"request-permission","tool":"run_command","reason":"Run check"}'
    }
  }));
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-e2e" } }));
} else {
  console.log(JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 1,
      step_type: "agent_response",
      state: "DONE",
      text_delta: 'Hello <script>window.__xss=true</script> **River** [info](https://example.com)\\n@@GOMAC {"action":"show-place-card","name":"Dive Bar","url":"javascript:alert(1)","summary":"Cash only"}'
    }
  }));
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-e2e" } }));
}
`,
    "utf8",
  );
  const shPath = join(dir, "mock-agy.sh");
  writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, "utf8");
  chmodSync(shPath, 0o755);
  return shPath;
}

test.describe("GOMAC Tour Guide Web UI", () => {
  test("sanitizes XSS, persists audio toggle, shows auth banner separately from offline, and renders passive history", async ({
    page,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-"));
    mkdirSync(join(dir, "skills"), { recursive: true });
    writeFileSync(
      join(dir, "skills", "around-me.md"),
      "---\ncategory: Exploration\ndescription: Around me\nautorun: true\n---\nSKILL_OK",
      "utf8",
    );

    const probe = new OfflineProbe({
      cacheMs: 60_000,
      fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      offlineProbe: probe,
    });

    const bound = await srv.start();
    const baseUrl = `http://${bound.host}:${bound.port}`;

    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(baseUrl)) return route.continue();
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) });
    });

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(baseUrl);

      await expect(page.locator(".welcome-card")).toBeVisible();
      await expect(page.locator("#audio-toggle-btn")).toHaveAttribute("aria-pressed", "false");
      await page.click("#audio-toggle-btn");
      await expect(page.locator("#audio-toggle-btn")).toHaveAttribute("aria-pressed", "true");

      // Auto follows OS colorScheme, and #theme-btn popover switches between GitHubDHC dark & light.
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("body")).toHaveClass(/theme-dark/);
      const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bgColor).toBe("rgb(1, 4, 9)");

      // Switching theme in Settings modal applies GitHubDHC .theme-light (#ffffff) and persists.
      await page.click("#settings-btn");
      await page.selectOption("#theme-select", "light");
      await page.click("#settings-close");
      await expect(page.locator("body")).toHaveClass(/theme-light/);
      const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(lightBg).toBe("rgb(255, 255, 255)");
      await page.click("#settings-btn");
      await page.selectOption("#theme-select", "dark");
      await page.click("#settings-close");
      await expect(page.locator("body")).toHaveClass(/theme-dark/);

      const msgReqPromise = page.waitForRequest(
        (req) => req.url().endsWith("/api/chat/message") && req.method() === "POST",
      );
      await page.fill("#prompt-input", "Find a dive bar");
      await page.click("#send-btn");
      const msgReq = await msgReqPromise;
      expect(JSON.parse(msgReq.postData() ?? "{}").audioEnabled).toBe(true);

      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();
      const linkColorDark = await page
        .locator('.msg-assistant .msg-body a', { hasText: "info" })
        .evaluate((el) => getComputedStyle(el).color);
      expect(linkColorDark).toBe("rgb(113, 183, 255)");
      const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: boolean }).__xss);
      expect(xssFlag).toBeUndefined();

      await expect(page.locator(".bridge-card strong", { hasText: "Dive Bar" })).toBeVisible();
      await expect(page.locator(".bridge-card a")).toHaveCount(0);
      await expect(page.locator(".step-details summary", { hasText: "Thinking" }).first()).toBeVisible();

      const viewportMeta = await page
        .locator('meta[name="viewport"]')
        .getAttribute("content");
      expect(viewportMeta).toContain("interactive-widget=resizes-content");

      const layout = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        btnH: document.getElementById("send-btn")!.getBoundingClientRect().height,
      }));
      expect(layout.scrollW).toBeLessThanOrEqual(layout.clientW);
      expect(layout.btnH).toBeGreaterThanOrEqual(44);

      // Simulate virtual keyboard opening on mobile (shrinking viewport height).
      await page.setViewportSize({ width: 390, height: 420 });
      await expect
        .poll(async () => {
          return page.evaluate(() => {
            const inputRect = document.getElementById("prompt-input")!.getBoundingClientRect();
            const sendRect = document.getElementById("send-btn")!.getBoundingClientRect();
            return inputRect.bottom <= window.innerHeight && sendRect.bottom <= window.innerHeight;
          });
        })
        .toBe(true);

      await page.click("#slash-btn");
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("/around-me"))');
      await expect(page.locator(".msg-assistant", { hasText: "Skill ran!" })).toBeVisible();
      await expect(page.locator(".leaflet-container")).toBeVisible();
      const markerImg = page.locator(".leaflet-marker-icon");
      await expect(markerImg).toBeVisible();
      const markerLoaded = await markerImg.evaluate((el) => {
        const img = el as HTMLImageElement;
        return img.complete && img.naturalWidth > 0;
      });
      expect(markerLoaded).toBe(true);
      await expect(page.locator(".bridge-card p", { hasText: "Great view" })).toBeVisible();
      await expect(page.locator(".toast", { hasText: "Pin added" })).toBeVisible();

      await page.fill("#prompt-input", "/around");
      await expect(page.locator(".slash-cat", { hasText: "Exploration" })).toBeVisible();
      await expect(page.locator(".slash-item", { hasText: "/around-me" })).toBeVisible();
      await page.fill("#prompt-input", "");

      await page.fill("#prompt-input", "AUTH_FAIL");
      await page.click("#send-btn");
      await expect(page.locator("#auth-banner")).toBeVisible();
      await expect(page.locator("#offline-banner")).toBeHidden();

      await page.reload();
      await expect(page.locator("#audio-toggle-btn")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".toast", { hasText: "Pin added" })).toHaveCount(0);
      await expect(page.locator('button:has-text("Permission offer expired")')).toBeDisabled();
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("reconciles transcript via GET /api/chat when SSE reconnects", async ({ page }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-sse-"));
    mkdirSync(join(dir, "skills"), { recursive: true });

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 88%, resets 2026-12-01T18:00:00Z",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
    });

    const bound = await srv.start();
    const baseUrl = `http://${bound.host}:${bound.port}`;

    try {
      await page.goto(baseUrl);
      await coord.sendMessage("While asleep");
      await page.reload();
      await expect(page.locator(".msg-user", { hasText: "While asleep" })).toBeVisible();
      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("works cross-origin as GitHub Pages client and shows Disconnected state when API is unreachable", async ({
    page,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-pages-"));
    mkdirSync(join(dir, "skills"), { recursive: true });

    const probe = new OfflineProbe({
      cacheMs: 60_000,
      fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });
    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });

    // Reserve a closed port to simulate an unreachable API first, then start API on a live port.
    let apiBaseForConfig = "";
    const pagesServer = createServer((req, res) => {
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (urlPath === "/config.js") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
        res.end(`window.GOMAC_TOURGUIDE_API_BASE = ${JSON.stringify(apiBaseForConfig)};\n`);
        return;
      }
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const safe = normalize(rel).replace(/^(\.\.[/\\])+/, "");
      const filePath = join(PUBLIC_DIR, safe);
      if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const types: Record<string, string> = {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
      };
      res.writeHead(200, { "content-type": types[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(res);
    });

    await new Promise<void>((resolve) => pagesServer.listen(0, "127.0.0.1", () => resolve()));
    const pagesAddr = pagesServer.address() as { port: number };
    const pagesOrigin = `http://127.0.0.1:${pagesAddr.port}`;

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      allowedOrigin: pagesOrigin,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      offlineProbe: probe,
    });

    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("http://127.0.0.1:")) return route.continue();
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) });
    });

    try {
      // 1. Unreachable API -> Disconnected state, no data, disabled composer, nothing in localStorage.
      apiBaseForConfig = "http://127.0.0.1:1";
      await page.goto(`${pagesOrigin}/`);

      await expect(page.locator("#disconnected-banner")).toBeVisible();
      await expect(page.locator("#disconnected-banner")).toContainText(
        "Disconnected — turn on Tailscale, or allow this site to access your local network.",
      );
      await expect(page.locator("#status-pill")).toHaveText("Disconnected");
      await expect(page.locator("#prompt-input")).toBeDisabled();
      await expect(page.locator("#send-btn")).toBeDisabled();
      await expect(page.locator("#chat-stream .msg")).toHaveCount(0);

      const storageKeys = await page.evaluate(() => Object.keys(localStorage));
      expect(
        storageKeys.filter((k) => k !== "gomac_audio_enabled" && k !== "gomac_theme"),
      ).toEqual([]);

      // 2. Live API on a different origin -> full cross-origin chat flow works.
      const bound = await srv.start();
      apiBaseForConfig = `http://${bound.host}:${bound.port}`;
      await page.goto(`${pagesOrigin}/`);

      await expect(page.locator("#disconnected-banner")).toBeHidden();
      await expect(page.locator("#status-pill")).toHaveText("Online");
      await expect(page.locator("#prompt-input")).toBeEnabled();

      await page.fill("#prompt-input", "Hello cross-origin");
      await page.click("#send-btn");
      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();
    } finally {
      await srv.close();
      await new Promise<void>((resolve) => pagesServer.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("shows Connecting… then Disconnected when API requests hang without enabling the composer", async ({
    page,
  }) => {
    const pagesServer = createServer((req, res) => {
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (urlPath === "/config.js") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
        res.end(
          [
            'window.GOMAC_TOURGUIDE_API_BASE = "https://hanging-api.invalid:8092";',
            "window.GOMAC_TOURGUIDE_PROBE_TIMEOUT_MS = 250;",
            "window.GOMAC_TOURGUIDE_RETRY_MS = 250;",
          ].join("\n"),
        );
        return;
      }
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const safe = normalize(rel).replace(/^(\.\.[/\\])+/, "");
      const filePath = join(PUBLIC_DIR, safe);
      if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const types: Record<string, string> = {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
      };
      res.writeHead(200, { "content-type": types[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(res);
    });

    await new Promise<void>((resolve) => pagesServer.listen(0, "127.0.0.1", () => resolve()));
    const pagesAddr = pagesServer.address() as { port: number };
    const pagesOrigin = `http://127.0.0.1:${pagesAddr.port}`;

    // Hang every request to the API host (never fulfilled or aborted).
    await page.route("https://hanging-api.invalid:8092/**", () => {
      // Intentionally never resolve/fulfill/abort to simulate Tailscale off.
    });

    try {
      await page.goto(`${pagesOrigin}/`);

      // Immediately after load, before the probe times out: Connecting… and composer disabled.
      await expect(page.locator("#status-pill")).toHaveText("Connecting…");
      await expect(page.locator("#prompt-input")).toBeDisabled();
      await expect(page.locator("#send-btn")).toBeDisabled();

      // Within the probe timeout, transitions to Disconnected while composer stays disabled.
      await expect(page.locator("#status-pill")).toHaveText("Disconnected", { timeout: 3_000 });
      await expect(page.locator("#disconnected-banner")).toBeVisible();
      await expect(page.locator("#disconnected-banner")).toContainText(
        "Disconnected — turn on Tailscale, or allow this site to access your local network.",
      );
      await expect(page.locator("#prompt-input")).toBeDisabled();
      await expect(page.locator("#send-btn")).toBeDisabled();
    } finally {
      await page.unroute("https://hanging-api.invalid:8092/**");
      await new Promise<void>((resolve) => pagesServer.close(() => resolve()));
    }
  });

  test("keeps background reconnect open without timeout and recovers without reload after initial timeout", async ({
    page,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-recover-"));
    mkdirSync(join(dir, "skills"), { recursive: true });
    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });
    const probe = new OfflineProbe({
      cacheMs: 60_000,
      fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });

    const pagesServer = createServer((req, res) => {
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (urlPath === "/config.js") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
        res.end(
          [
            "window.GOMAC_TOURGUIDE_API_BASE = window.GOMAC_TEST_API_BASE;",
            "window.GOMAC_TOURGUIDE_PROBE_TIMEOUT_MS = 200;",
            "window.GOMAC_TOURGUIDE_RETRY_MS = 50;",
          ].join("\n"),
        );
        return;
      }
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const safe = normalize(rel).replace(/^(\.\.[/\\])+/, "");
      const filePath = join(PUBLIC_DIR, safe);
      if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const types: Record<string, string> = {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
      };
      res.writeHead(200, { "content-type": types[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(res);
    });

    await new Promise<void>((resolve) => pagesServer.listen(0, "127.0.0.1", () => resolve()));
    const pagesAddr = pagesServer.address() as { port: number };
    const pagesOrigin = `http://127.0.0.1:${pagesAddr.port}`;

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      allowedOrigin: pagesOrigin,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      offlineProbe: probe,
    });
    const bound = await srv.start();
    const apiBase = `http://${bound.host}:${bound.port}`;

    await page.addInitScript((base: string) => {
      (window as unknown as { GOMAC_TEST_API_BASE: string }).GOMAC_TEST_API_BASE = base;
    }, apiBase);

    let statusCount = 0;
    let releaseSecondStatus!: () => void;
    const secondStatusStarted = new Promise<void>((resolve) => {
      const origRoute = page.route(`${apiBase}/api/status`, async (route) => {
        statusCount += 1;
        if (statusCount === 1) {
          // First status check hangs past PROBE_TIMEOUT_MS (200ms) -> Connecting -> Disconnected.
          return;
        }
        if (statusCount === 2) {
          resolve();
          await new Promise<void>((r) => {
            releaseSecondStatus = r;
          });
          await route.continue();
          return;
        }
        await route.continue();
      });
      void origRoute;
    });

    try {
      await page.goto(`${pagesOrigin}/`);

      await expect(page.locator("#status-pill")).toHaveText("Disconnected", { timeout: 3_000 });
      await expect(page.locator("#disconnected-banner")).toBeVisible();

      // Wait for the background reconnect request, hold it open longer than PROBE_TIMEOUT_MS (200ms)
      // to prove it is NOT aborted by a 200ms timeout, then release it.
      await secondStatusStarted;
      await page.waitForTimeout(450);
      expect(statusCount).toBe(2);
      releaseSecondStatus();

      // Recovers to Online without a page reload.
      await expect(page.locator("#status-pill")).toHaveText("Online", { timeout: 3_000 });
      await expect(page.locator("#disconnected-banner")).toBeHidden();
      await expect(page.locator("#prompt-input")).toBeEnabled();
    } finally {
      await page.unroute(`${apiBase}/api/status`);
      await srv.close();
      await new Promise<void>((resolve) => pagesServer.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("shows BojuBot-ported built-in and stubbed slash commands in / menu and executes them", async ({
    page,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-slash-"));
    mkdirSync(join(dir, "skills"), { recursive: true });
    writeFileSync(
      join(dir, "skills", "around-me.md"),
      "---\ncategory: Exploration\ndescription: Around me\n---\nSKILL_OK",
      "utf8",
    );

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });
    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 88%, resets 2026-12-01T18:00:00Z",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
    });
    const bound = await srv.start();
    const baseUrl = `http://${bound.host}:${bound.port}`;

    await page.route("**/*", (route) => {
      if (route.request().url().startsWith(baseUrl)) return route.continue();
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) });
    });

    try {
      await page.goto(baseUrl);
      await expect(page.locator("#status-pill")).toHaveText("Online");

      // Typing / opens menu with BojuBot display names, stubs, and skills.
      await page.fill("#prompt-input", "/");
      await expect(page.locator("#slash-menu")).toBeVisible();
      await expect(page.locator("#slash-menu")).toContainText("Help");
      await expect(page.locator("#slash-menu")).toContainText("Usage");
      await expect(page.locator("#slash-menu")).toContainText("New session");
      await expect(page.locator("#slash-menu")).toContainText("Copy last response");
      await expect(page.locator("#slash-menu")).toContainText("Copy conversation");
      await expect(page.locator("#slash-menu")).toContainText("Reload skills");
      await expect(page.locator("#slash-menu")).toContainText("Show sessions");
      await expect(page.locator("#slash-menu")).toContainText("Audit instructions file");
      await expect(page.locator("#slash-menu")).toContainText("/around-me");

      // Filtering and running Help shows help toast without starting an agy turn.
      await page.fill("#prompt-input", "/help");
      await expect(page.locator("#slash-menu .slash-item-name", { hasText: /^Help$/ })).toBeVisible();
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("Help"))');
      await expect(page.locator("#toast-area")).toContainText("GOMAC Tour Guide");

      // Button mode opens dedicated search box, shows empty state, and supports keyboard selection.
      await page.click("#slash-btn");
      await expect(page.locator("#slash-menu .slash-search")).toBeVisible();
      await page.fill("#slash-menu .slash-search", "zzzz-nonexistent");
      await expect(page.locator("#slash-menu .slash-empty")).toHaveText("No matching commands");

      await page.fill("#slash-menu .slash-search", "Show sessions");
      await page.press("#slash-menu .slash-search", "Enter");
      await expect(page.locator("#toast-area")).toContainText("not supported");

      // Reload skills re-fetches /api/skills.
      await page.click("#slash-btn");
      await page.fill("#slash-menu .slash-search", "Reload skills");
      await page.press("#slash-menu .slash-search", "Enter");
      await expect(page.locator("#toast-area")).toContainText("Skills reloaded (1)");

      // Running Usage fetches /api/usage, formats ISO timestamp locally, and renders usage-card.
      await page.click("#slash-btn");
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("Usage"))');
      const usageCard = page.locator("#chat-stream .msg-system.usage-card");
      await expect(usageCard).toContainText("5h Remaining: 88%, resets ");
      await expect(usageCard).not.toContainText("2026-12-01T18:00:00Z");

      // Send one turn, then verify Copy last response & Copy conversation write Markdown to clipboard.
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.fill("#prompt-input", "River check");
      await page.click("#send-btn");
      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();

      await page.click("#slash-btn");
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("Copy last response"))');
      await expect(page.locator("#toast-area")).toContainText("Last response copied to clipboard");
      const copiedLast = await page.evaluate(() => navigator.clipboard.readText());
      expect(copiedLast).toContain("**River**");

      await page.click("#slash-btn");
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("Copy conversation"))');
      await expect(page.locator("#toast-area")).toContainText("Conversation exported to clipboard");
      const copiedConvo = await page.evaluate(() => navigator.clipboard.readText());
      expect(copiedConvo).toContain("# GOMAC Tour Guide Conversation");
      expect(copiedConvo).toContain("## User");
      expect(copiedConvo).toContain("River check");
      expect(copiedConvo).toContain("## Tour Guide");
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("passes axe-core WCAG AA contrast and accessibility audit in dark and light themes", async ({
    page,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-e2e-axe-"));
    mkdirSync(join(dir, "skills"), { recursive: true });
    writeFileSync(
      join(dir, "skills", "around-me.md"),
      "---\ncategory: Exploration\ndescription: Around me\nautorun: true\n---\nAround me",
      "utf8",
    );

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });
    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: PUBLIC_DIR,
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 88%",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
    });
    const bound = await srv.start();
    const baseUrl = `http://${bound.host}:${bound.port}`;

    await page.route("**/*", (route) => {
      if (route.request().url().startsWith(baseUrl)) return route.continue();
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) });
    });

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(baseUrl);
      await expect(page.locator("#status-pill")).toHaveText("Online");

      // Render a message with Markdown link + bridge card, usage card, and open slash menu.
      await page.fill("#prompt-input", "Find a dive bar");
      await page.click("#send-btn");
      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();
      await page.click("#slash-btn");
      await page.click('#slash-menu .slash-item:has(.slash-item-name:text-is("Usage"))');
      await expect(page.locator("#chat-stream .msg-system.usage-card")).toBeVisible();
      await page.click("#slash-btn");
      await expect(page.locator("#slash-menu")).toBeVisible();

      for (const theme of ["dark", "light"] as const) {
        await page.click("#settings-btn");
        await page.selectOption("#theme-select", theme);
        await page.click("#settings-close");
        await expect(page.locator("body")).toHaveClass(new RegExp(`theme-${theme}`));
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations, `axe violations in ${theme} mode`).toEqual([]);
      }
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
