import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TourGuideHttpServer } from "../src/server/HttpServer.js";
import { OfflineProbe } from "../src/server/OfflineProbe.js";
import { SessionCoordinator } from "../src/sessions/SessionCoordinator.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createMockAgy(dir: string, body?: string): string {
  const jsPath = join(dir, "mock-agy.mjs");
  writeFileSync(
    jsPath,
    body ??
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-http", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "DONE", text_delta: "SSE reply" } }));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-http" } }));
`,
    "utf8",
  );
  const shPath = join(dir, "mock-agy.sh");
  writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, "utf8");
  chmodSync(shPath, 0o755);
  return shPath;
}

describe("TourGuideHttpServer", () => {
  it("binds only to loopback, rejects cross-site/non-JSON mutations, and streams SSE", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-http-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "public"), { recursive: true });
    mkdirSync(join(dir, "skills"), { recursive: true });
    writeFileSync(join(dir, "public", "index.html"), "<h1>ok</h1>", "utf8");

    let isOnline = false;
    const probe = new OfflineProbe({
      cacheMs: 0,
      fetchFn: (async () => {
        if (!isOnline) throw new Error("offline");
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    let modelCalls = 0;
    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: join(dir, "public"),
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      offlineProbe: probe,
      getModels: async () => {
        modelCalls += 1;
        return [{ id: "gemini-4-neon", displayName: "Gemini 4 Neon", description: "" }];
      },
    });

    const bound = await srv.start();
    expect(bound.host).toBe("127.0.0.1");
    const base = `http://${bound.host}:${bound.port}`;

    try {
      // Cross-site & non-JSON rejections
      const badCt = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      });
      expect(badCt.status).toBe(415);

      const badOrigin = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
        },
        body: JSON.stringify({ prompt: "hi" }),
      });
      expect(badOrigin.status).toBe(403);

      const badFetchSite = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ prompt: "hi" }),
      });
      expect(badFetchSite.status).toBe(403);

      // Behind tailscale serve, Host is 127.0.0.1 while Origin is https://<node>.ts.net
      const tailscaleServeSameOrigin = await fetch(`${base}/api/chat/settings`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          origin: "https://theflea.tailnet.ts.net:8092",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ permissionMode: "standard" }),
      });
      expect(tailscaleServeSameOrigin.status).toBe(200);

      // Offline 503
      const offlineRes = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "hello" }),
      });
      expect(offlineRes.status).toBe(503);

      // Mode validation
      const badMode = await fetch(`${base}/api/chat/settings`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ permissionMode: "restricted" }),
      });
      expect(badMode.status).toBe(400);

      const goodMode = await fetch(`${base}/api/chat/settings`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ permissionMode: "full" }),
      });
      expect(goodMode.status).toBe(200);

      // /api/models caching
      expect((await fetch(`${base}/api/models`)).status).toBe(200);
      expect((await fetch(`${base}/api/models`)).status).toBe(200);
      expect(modelCalls).toBe(1);

      // SSE stream + user_message broadcast
      isOnline = true;
      const sseController = new AbortController();
      const sseRes = await fetch(`${base}/api/stream`, { signal: sseController.signal });
      expect(sseRes.status).toBe(200);

      const msgRes = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "hi" }),
      });
      expect(msgRes.status).toBe(202);

      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let sseText = "";
      while (!sseText.includes("event: turn_done")) {
        const { value, done } = await reader.read();
        if (done) break;
        sseText += decoder.decode(value, { stream: true });
      }
      sseController.abort();

      expect(sseText).toContain("event: user_message");
      expect(sseText).toContain("SSE reply");
      expect(sseText).toContain("event: turn_done");

      // Skills & reset
      writeFileSync(
        join(dir, "skills", "dive-bar.md"),
        "---\ncategory: Local\nparams:\n  - id: vibe\n    type: input\n    label: Vibe\n    required: true\n---\nFind {{vibe}}",
        "utf8",
      );
      const skillsRes = await fetch(`${base}/api/skills`);
      expect(skillsRes.status).toBe(200);
      const skillsJson = (await skillsRes.json()) as { skills: Array<{ name: string }> };
      expect(skillsJson.skills.map((s) => s.name)).toEqual(["dive-bar"]);

      const badSkillRes = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ skillName: "dive-bar", params: {} }),
      });
      expect(badSkillRes.status).toBe(400);

      const resetRes = await fetch(`${base}/api/chat/reset`, {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      expect(resetRes.status).toBe(200);
      const chatAfterReset = (await (await fetch(`${base}/api/chat`)).json()) as {
        turns: unknown[];
      };
      expect(chatAfterReset.turns).toEqual([]);
    } finally {
      await srv.close();
    }
  }, 15_000);

  it("handles /api/models 502, 409 active-turn lock, and /api/chat/abort", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-http-lock-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "public"), { recursive: true });
    mkdirSync(join(dir, "skills"), { recursive: true });

    const jsPath = join(dir, "slow-agy.mjs");
    writeFileSync(
      jsPath,
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-lock" }));
setInterval(() => {}, 1000);
`,
      "utf8",
    );
    const bin = join(dir, "slow-agy.sh");
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, "utf8");
    chmodSync(bin, 0o755);

    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir });
    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: join(dir, "public"),
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 90%",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
      getModels: async () => {
        throw new Error("cli unavailable");
      },
    });

    const bound = await srv.start();
    const base = `http://${bound.host}:${bound.port}`;
    try {
      const modelsRes = await fetch(`${base}/api/models`);
      expect(modelsRes.status).toBe(502);

      const first = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "hold" }),
      });
      expect(first.status).toBe(202);

      const second = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "conflict" }),
      });
      expect(second.status).toBe(409);

      const abortRes = await fetch(`${base}/api/chat/abort`, {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      expect(abortRes.status).toBe(200);
      expect(await abortRes.json()).toEqual({ aborted: true });
    } finally {
      await srv.close();
    }
  }, 15_000);

  it("returns 500 on unhandled route errors, sets agyAuth=failed without marking offline, and clears on clean turn", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-http-500-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "public"), { recursive: true });
    mkdirSync(join(dir, "skills"), { recursive: true });

    const probe = new OfflineProbe({
      cacheMs: 60_000,
      fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
    });

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(
        dir,
        `
import { readFileSync } from "node:fs";
const p = JSON.parse(readFileSync(0, "utf8").trim()).message.content;
if (p.includes("auth fail")) {
  console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "Not logged in" } }));
} else {
  console.log(JSON.stringify({ event: "init", conversation_id: "conv-ok", init: { permission_mode: "request-review" } }));
  console.log(JSON.stringify({ event: "step_update", step_update: { step_index: 0, step_type: "agent_response", state: "DONE", text_delta: "OK" } }));
  console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-ok" } }));
}
`,
      ),
      workspaceDir: dir,
    });

    // Force coordinator.reset() to throw unexpectedly to verify top-level 500 handler.
    coord.reset = () => {
      throw new Error("unexpected disk failure");
    };

    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: join(dir, "public"),
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      offlineProbe: probe,
    });

    const bound = await srv.start();
    const base = `http://${bound.host}:${bound.port}`;
    try {
      const errRes = await fetch(`${base}/api/chat/reset`, {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      expect(errRes.status).toBe(500);

      const sseController = new AbortController();
      const sseRes = await fetch(`${base}/api/stream`, { signal: sseController.signal });
      await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "auth fail" }),
      });

      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let sseText = "";
      while (!sseText.includes("event: turn_done")) {
        const { value, done } = await reader.read();
        if (done) break;
        sseText += decoder.decode(value, { stream: true });
      }

      // agy_auth sets agyAuth: "failed" while online stays true.
      const st1 = (await (await fetch(`${base}/api/status`)).json()) as {
        online: boolean;
        agyAuth: string;
      };
      expect(st1.online).toBe(true);
      expect(st1.agyAuth).toBe("failed");

      // Next clean turn clears agyAuth back to "ok".
      await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "now ok" }),
      });
      while ((sseText.match(/event: turn_done/g) ?? []).length < 2) {
        const { value, done } = await reader.read();
        if (done) break;
        sseText += decoder.decode(value, { stream: true });
      }
      sseController.abort();

      const st2 = (await (await fetch(`${base}/api/status`)).json()) as { agyAuth: string };
      expect(st2.agyAuth).toBe("ok");
    } finally {
      await srv.close();
    }
  }, 15_000);

  it("blocks /api/models during an active turn and aborts active turn on close()", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-http-lock-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "public"), { recursive: true });
    mkdirSync(join(dir, "skills"), { recursive: true });

    const bin = createMockAgy(
      dir,
      `
import { readFileSync } from "node:fs";
readFileSync(0, "utf8");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-lock", init: { permission_mode: "request-review" } }));
setInterval(() => {}, 1000);
`,
    );

    const coord = new SessionCoordinator({
      binaryPath: bin,
      workspaceDir: dir,
      killGraceMs: 100,
    });
    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: join(dir, "public"),
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 90%",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
    });

    const bound = await srv.start();
    const base = `http://${bound.host}:${bound.port}`;
    try {
      const first = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "hold" }),
      });
      expect(first.status).toBe(202);

      const modelsDuringTurn = await fetch(`${base}/api/models`);
      expect(modelsDuringTurn.status).toBe(409);

      const usageDuringTurn = await fetch(`${base}/api/usage`);
      expect(usageDuringTurn.status).toBe(409);

      const second = await fetch(`${base}/api/chat/message`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "conflict" }),
      });
      expect(second.status).toBe(409);
    } finally {
      await srv.close();
    }
    expect(coord.isTurnActive()).toBe(false);
  }, 15_000);

  it("supports CORS and OPTIONS preflight for TOURGUIDE_ORIGIN (including /api/stream) while rejecting untrusted origins", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-http-cors-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "public"), { recursive: true });
    mkdirSync(join(dir, "skills"), { recursive: true });
    writeFileSync(join(dir, "public", "index.html"), "<h1>ok</h1>", "utf8");
    writeFileSync(
      join(dir, "public", "config.js"),
      'window.GOMAC_TOURGUIDE_API_BASE = "https://theflea.tail6388a4.ts.net:8092";\n',
      "utf8",
    );

    const coord = new SessionCoordinator({
      binaryPath: createMockAgy(dir),
      workspaceDir: dir,
    });
    const srv = new TourGuideHttpServer({
      host: "127.0.0.1",
      port: 0,
      publicDir: join(dir, "public"),
      skillsDir: join(dir, "skills"),
      coordinator: coord,
      getUsage: async () => "Gemini 3\n  5h Remaining: 90%",
      offlineProbe: new OfflineProbe({
        cacheMs: 60_000,
        fetchFn: (async () => new Response(null, { status: 200 })) as typeof fetch,
      }),
    });

    const bound = await srv.start();
    const base = `http://${bound.host}:${bound.port}`;
    const trusted = "https://www.scottkirvan.com";

    try {
      // Backend-served /config.js must force same-origin (blank base).
      const cfgRes = await fetch(`${base}/config.js`);
      expect(cfgRes.status).toBe(200);
      expect(await cfgRes.text()).toContain('GOMAC_TOURGUIDE_API_BASE = ""');

      // GET /api/status from trusted origin gets exact ACAO + Vary: Origin.
      const statusRes = await fetch(`${base}/api/status`, {
        headers: { origin: trusted },
      });
      expect(statusRes.status).toBe(200);
      expect(statusRes.headers.get("access-control-allow-origin")).toBe(trusted);
      expect(statusRes.headers.get("vary")).toBe("Origin");

      // GET /api/status from untrusted origin gets no ACAO.
      const untrustedStatus = await fetch(`${base}/api/status`, {
        headers: { origin: "https://evil.example" },
      });
      expect(untrustedStatus.headers.get("access-control-allow-origin")).toBeNull();

      // GET /api/stream from trusted origin gets exact ACAO + Vary: Origin.
      const ac = new AbortController();
      const streamRes = await fetch(`${base}/api/stream`, {
        headers: { origin: trusted },
        signal: ac.signal,
      });
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get("access-control-allow-origin")).toBe(trusted);
      expect(streamRes.headers.get("vary")).toBe("Origin");
      ac.abort();

      // OPTIONS preflight from trusted origin succeeds; untrusted fails 403.
      const preflightOk = await fetch(`${base}/api/chat/settings`, {
        method: "OPTIONS",
        headers: {
          origin: trusted,
          "access-control-request-method": "PATCH",
          "access-control-request-headers": "content-type",
        },
      });
      expect(preflightOk.status).toBe(204);
      expect(preflightOk.headers.get("access-control-allow-origin")).toBe(trusted);
      expect(preflightOk.headers.get("access-control-allow-methods")).toContain("PATCH");
      expect(preflightOk.headers.get("access-control-allow-headers")).toContain("content-type");
      expect(preflightOk.headers.get("vary")).toBe("Origin");

      const preflightBad = await fetch(`${base}/api/chat/settings`, {
        method: "OPTIONS",
        headers: { origin: "https://evil.example" },
      });
      expect(preflightBad.status).toBe(403);

      // Cross-site PATCH from trusted origin succeeds (including full mode), untrusted fails 403.
      const patchOk = await fetch(`${base}/api/chat/settings`, {
        method: "PATCH",
        headers: {
          origin: trusted,
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: JSON.stringify({ permissionMode: "full" }),
      });
      expect(patchOk.status).toBe(200);
      expect(patchOk.headers.get("access-control-allow-origin")).toBe(trusted);

      const patchBad = await fetch(`${base}/api/chat/settings`, {
        method: "PATCH",
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: JSON.stringify({ permissionMode: "readonly" }),
      });
      expect(patchBad.status).toBe(403);

      const usageRes = await fetch(`${base}/api/usage`);
      expect(usageRes.status).toBe(200);
      expect(await usageRes.json()).toEqual({ usage: "Gemini 3\n  5h Remaining: 90%" });
    } finally {
      await srv.close();
    }
  });
});
