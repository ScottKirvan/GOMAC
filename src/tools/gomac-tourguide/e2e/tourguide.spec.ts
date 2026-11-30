import { expect, test } from "@playwright/test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
      text_delta: 'Hello <script>window.__xss=true</script> **River**\\n@@GOMAC {"action":"show-place-card","name":"Dive Bar","url":"javascript:alert(1)","summary":"Cash only"}'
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

test.describe("Puka Shell Web UI", () => {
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

      await expect(page.locator("#audio-toggle")).not.toBeChecked();
      await page.check("#audio-toggle");

      await page.fill("#prompt-input", "Find a dive bar");
      await page.click("#send-btn");

      await expect(page.locator(".msg-assistant strong", { hasText: "River" })).toBeVisible();
      const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: boolean }).__xss);
      expect(xssFlag).toBeUndefined();

      await expect(page.locator(".bridge-card strong", { hasText: "Dive Bar" })).toBeVisible();
      await expect(page.locator(".bridge-card a")).toHaveCount(0);
      await expect(page.locator(".step-details summary", { hasText: "Thinking" }).first()).toBeVisible();

      const layout = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        btnH: document.getElementById("send-btn")!.getBoundingClientRect().height,
      }));
      expect(layout.scrollW).toBeLessThanOrEqual(layout.clientW);
      expect(layout.btnH).toBeGreaterThanOrEqual(44);

      await page.click(".chip-btn");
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
      await expect(page.locator("#audio-toggle")).toBeChecked();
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
});
