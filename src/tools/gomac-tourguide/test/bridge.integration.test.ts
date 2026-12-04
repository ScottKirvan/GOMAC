import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TourGuideBridge } from "../src/bridge/TourGuideBridge.js";
import { SessionCoordinator } from "../src/sessions/SessionCoordinator.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createMockAgy(dir: string, scriptBody: string): string {
  const jsPath = join(dir, "mock-agy.mjs");
  writeFileSync(jsPath, scriptBody, "utf8");
  const shPath = join(dir, "mock-agy.sh");
  writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, "utf8");
  chmodSync(shPath, 0o755);
  return shPath;
}

describe("TourGuideBridge & mode:inject round-trip", () => {
  it("filters map-lookup by featureTypes, computes distance/bearing from out geom, and sorts nearest first", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-geom-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "notes"), { recursive: true });
    writeFileSync(join(dir, "notes", "montreal.md"), "Great dive bar on Rue Saint-Denis.", "utf8");

    const distant = Array.from({ length: 45 }, (_, i) => ({
      type: "way",
      tags: { name: `Distant Creek ${i}`, waterway: "stream" },
      geometry: [{ lat: 45.52, lon: -73.55 }],
    }));

    let seenQuery = "";
    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      fetchFn: (async (_url, init) => {
        seenQuery = String(init?.body ?? "");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            elements: [
              ...distant,
              {
                type: "way",
                tags: { name: "Saint Lawrence River", waterway: "river" },
                geometry: [
                  { lat: 45.51, lon: -73.55 },
                  { lat: 45.502, lon: -73.567 },
                ],
              },
            ],
          }),
        } as Response;
      }) as typeof fetch,
    });

    const noteRes = await bridge.executeQuery({ query: "note-search", text: "dive bar" });
    expect(noteRes.ok).toBe(true);
    expect(JSON.stringify(noteRes.data)).toContain("montreal.md");

    const mapRes = await bridge.executeQuery({
      query: "map-lookup",
      lat: 45.5017,
      lon: -73.5673,
      featureTypes: ["waterway"],
    });
    expect(decodeURIComponent(seenQuery)).toContain('["waterway"]');
    expect(decodeURIComponent(seenQuery)).toMatch(/out geom\([^)]+\);/);
    expect(decodeURIComponent(seenQuery)).not.toContain("out geom 40;");
    expect(mapRes.ok).toBe(true);

    const features = (mapRes.data as { features: Array<{ name: string; distanceMeters: number; bearing: string }> }).features;
    expect(features[0]?.name).toBe("Saint Lawrence River");
    expect(features[0]?.distanceMeters).toBeLessThan(100);
    expect(features[0]?.bearing).toBeTruthy();
  });

  it("sends identifying User-Agent and falls back on 502 from primary Overpass", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-retry-"));
    tempDirs.push(dir);

    const calls: Array<{ url: string; userAgent: string | null }> = [];
    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        calls.push({ url: String(url), userAgent: headers.get("user-agent") });
        if (calls.length === 1) {
          return { ok: false, status: 502, json: async () => ({}) } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            elements: [
              {
                type: "node",
                lat: 39.019,
                lon: -77.05,
                tags: { name: "Sligo Creek", waterway: "stream" },
              },
            ],
          }),
        } as Response;
      }) as typeof fetch,
    });

    const mapRes = await bridge.executeQuery({
      query: "map-lookup",
      lat: 39.0189,
      lon: -77.0498,
    });

    expect(mapRes.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toContain("overpass-api.de");
    expect(calls[1]?.url).not.toBe(calls[0]?.url);
    expect(calls[0]?.userAgent).toMatch(
      /^gomac-tourguide\/\S+ \(\+https:\/\/github\.com\/ScottKirvan\/GOMAC\)$/,
    );
    expect(calls[1]?.userAgent).toBe(calls[0]?.userAgent);
  });

  it("falls back to overpass.private.coffee when the primary endpoint hangs past its timeout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-timeout-"));
    tempDirs.push(dir);

    const urls: string[] = [];
    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      overpassTimeoutMs: 50,
      fetchFn: ((url: string | URL | Request, init?: RequestInit) => {
        urls.push(String(url));
        if (urls.length === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(new DOMException("Aborted", "AbortError")),
              { once: true },
            );
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            elements: [
              {
                type: "node",
                lat: 39.019,
                lon: -77.05,
                tags: { name: "Sligo Creek", waterway: "stream" },
              },
            ],
          }),
        } as Response);
      }) as typeof fetch,
    });

    const mapRes = await bridge.executeQuery({
      query: "map-lookup",
      lat: 39.0189,
      lon: -77.0498,
    });

    expect(mapRes.ok).toBe(true);
    expect(urls).toEqual([
      "https://overpass-api.de/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
    ]);
  });

  it("caps inject loops at 3 rounds and emits the required notice", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-cap-"));
    tempDirs.push(dir);
    const bridge = new TourGuideBridge({ workspaceDir: dir });

    const bin = createMockAgy(
      dir,
      `
import { appendFileSync, readFileSync } from "node:fs";
readFileSync(0, "utf8");
appendFileSync(${JSON.stringify(join(dir, "calls.txt"))}, "1\\n");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-loop", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({
  event: "step_update",
  step_update: {
    step_index: 0,
    step_type: "agent_response",
    state: "DONE",
    text_delta: 'Looping\\n@@GOMAC {"query":"mqtt-snapshot","mode":"inject"}'
  }
}));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-loop" } }));
`,
    );

    const actions: unknown[] = [];
    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir, bridge });
    const turn = await coord.sendMessage("Loop test", {
      onBridgeAction: (a) => actions.push(a),
    });

    const calls = readFileSync(join(dir, "calls.txt"), "utf8").trim().split("\n");
    expect(calls).toHaveLength(4);
    expect(turn.content).toContain("Lookup limit (3 rounds) reached.");
    expect(actions).toContainEqual({
      action: "show-notice",
      message: "Lookup limit (3 rounds) reached.",
    });
  }, 15_000);

  it("does not spawn a follow-up turn if aborted during lookup execution", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-abort-"));
    tempDirs.push(dir);

    let coord!: SessionCoordinator;
    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      fetchFn: (async () => {
        coord.abort();
        return { ok: true, status: 200, json: async () => ({ elements: [] }) } as Response;
      }) as typeof fetch,
    });

    const bin = createMockAgy(
      dir,
      `
import { appendFileSync, readFileSync } from "node:fs";
readFileSync(0, "utf8");
appendFileSync(${JSON.stringify(join(dir, "calls.txt"))}, "1\\n");
console.log(JSON.stringify({ event: "init", conversation_id: "conv-abort", init: { permission_mode: "request-review" } }));
console.log(JSON.stringify({
  event: "step_update",
  step_update: {
    step_index: 0,
    step_type: "agent_response",
    state: "DONE",
    text_delta: 'Looking up\\n@@GOMAC {"query":"map-lookup","lat":45.5,"lon":-73.5,"mode":"inject"}'
  }
}));
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-abort" } }));
`,
    );

    coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir, bridge });
    const turn = await coord.sendMessage("Abort during lookup");
    expect(turn.aborted).toBe(true);
    const calls = readFileSync(join(dir, "calls.txt"), "utf8").trim().split("\n");
    expect(calls).toHaveLength(1);
  });

  it("injects ok:false error when Overpass fails so agy can respond gracefully", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-err-"));
    tempDirs.push(dir);

    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      fetchFn: (async () => ({ ok: false, status: 504 }) as Response) as typeof fetch,
    });

    const bin = createMockAgy(
      dir,
      `
import { readFileSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8").trim()).message.content;
console.log(JSON.stringify({ event: "init", conversation_id: "conv-err", init: { permission_mode: "request-review" } }));
if (!input.includes("[GOMAC QUERY RESULT]")) {
  console.log(JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 0,
      step_type: "agent_response",
      state: "DONE",
      text_delta: '@@GOMAC {"query":"map-lookup","lat":45.5,"lon":-73.5,"mode":"inject"}'
    }
  }));
} else {
  const okFalse = input.includes('"ok": false') || input.includes('"ok":false');
  console.log(JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 0,
      step_type: "agent_response",
      state: "DONE",
      text_delta: okFalse ? "Map service timed out." : "Unexpected success."
    }
  }));
}
console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", conversation_id: "conv-err" } }));
`,
    );

    const coord = new SessionCoordinator({ binaryPath: bin, workspaceDir: dir, bridge });
    const lookups: Array<{ ok: boolean; error?: string }> = [];
    const turn = await coord.sendMessage("What river?", {
      onLookupResult: (steps) => lookups.push(...steps),
    });

    expect(lookups[0]?.ok).toBe(false);
    expect(lookups[0]?.error).toContain("504");
    expect(turn.content).toBe("Map service timed out.");
  }, 15_000);

  it("exposes availablePrefixes on unfiltered mqtt-snapshot and filtered topic matches when prefix is given", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-bridge-mqtt-"));
    tempDirs.push(dir);
    const mockProvider = {
      getSnapshot: () => ({ latitude: 45.5, longitude: -73.5, stale: false }),
      queryTopics: (opts?: { prefix?: string }) => ({
        totalTopics: 2,
        prefixes: ["gps", "venus"],
        matches:
          opts?.prefix === "venus"
            ? [{ topic: "venus/battery/soc", value: 92, ageSec: 3, retained: true }]
            : [],
      }),
    };

    const bridge = new TourGuideBridge({
      workspaceDir: dir,
      mqttProvider: mockProvider as never,
    });

    const unfiltered = await bridge.executeQuery({ query: "mqtt-snapshot" });
    expect(unfiltered.ok).toBe(true);
    expect(unfiltered.data).toMatchObject({
      latitude: 45.5,
      longitude: -73.5,
      stale: false,
      availablePrefixes: ["gps", "venus"],
      totalTopics: 2,
    });

    const filtered = await bridge.executeQuery({ query: "mqtt-snapshot", prefix: "venus" });
    expect(filtered.ok).toBe(true);
    expect(filtered.data).toMatchObject({
      gps: { latitude: 45.5, longitude: -73.5, stale: false },
      totalTopics: 2,
      prefixes: ["gps", "venus"],
      matches: [{ topic: "venus/battery/soc", value: 92, ageSec: 3, retained: true }],
    });
  });
});
