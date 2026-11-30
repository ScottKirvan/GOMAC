import { describe, expect, it } from "vitest";
import { createStarlinkStore, handleStarlinkMessage, starlinkTelemetry, summarizeStarlink } from "../src/starlinkState.js";

describe("starlink power", () => {
  it("reports the latest power and the peak over the last 2 minutes", () => {
    const store = createStarlinkStore();
    const base = 1_000_000;
    handleStarlinkMessage(store, "starlink/power_w", "41.0", base);
    handleStarlinkMessage(store, "starlink/power_w", "22.5", base + 60_000);
    handleStarlinkMessage(store, "starlink/power_w", "19.2", base + 100_000);
    expect(summarizeStarlink(store, base + 100_000)).toEqual({ powerW: 19.2, peakW: 41 });
    // The 41 W reading is now more than 2 minutes old.
    handleStarlinkMessage(store, "starlink/power_w", "18.0", base + 125_000);
    expect(summarizeStarlink(store, base + 125_000)).toEqual({ powerW: 18, peakW: 22.5 });
  });

  it("reports nothing while the dish is offline or its readings have stopped", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/power_w", "25", 1000);
    handleStarlinkMessage(store, "starlink/availability", "offline", 1000);
    expect(summarizeStarlink(store, 1000)).toEqual({});
    handleStarlinkMessage(store, "starlink/availability", "online", 2000);
    expect(summarizeStarlink(store, 2000)).toEqual({ powerW: 25, peakW: 25 });
    expect(summarizeStarlink(store, 1000 + 31_000)).toEqual({});
  });

  it("ignores other topics and unreadable payloads", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/power_w", "n/a", 1000);
    handleStarlinkMessage(store, "starlink/unknown_metric", "30", 1000);
    expect(summarizeStarlink(store, 1000)).toEqual({});
  });

  it("ingests rich starlink/# telemetry", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/state", "NO_DOWNLINK", 1000);
    handleStarlinkMessage(store, "starlink/latency_ms", "48.2", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct", "30", 1000);
    handleStarlinkMessage(store, "starlink/downlink_mbps", "112.4", 1000);
    handleStarlinkMessage(store, "starlink/uplink_mbps", "14.8", 1000);
    handleStarlinkMessage(store, "starlink/obstructed_pct", "1.5", 1000);
    handleStarlinkMessage(store, "starlink/currently_obstructed", "true", 1000);
    handleStarlinkMessage(store, "starlink/heating", "true", 1000);
    handleStarlinkMessage(store, "starlink/update_reboot_ready", "false", 1000);
    handleStarlinkMessage(store, "starlink/alerts", "thermal_throttle, motors_stuck", 1000);
    handleStarlinkMessage(store, "starlink/download_today_mb", "2048", 1000);
    handleStarlinkMessage(store, "starlink/upload_today_mb", "320", 1000);

    const tel = starlinkTelemetry(store);
    expect(tel).toBeDefined();
    expect(tel?.state).toBe("NO_DOWNLINK");
    expect(tel?.latencyMs).toBe(48.2);
    expect(tel?.pingDropPct).toBe(30);
    expect(tel?.currentlyObstructed).toBe(true);
    expect(tel?.heating).toBe(true);
    expect(tel?.updateRebootReady).toBe(false);
    expect(tel?.alerts).toEqual(["thermal_throttle", "motors_stuck"]);
    expect(tel?.history).toEqual([]);

    handleStarlinkMessage(store, "starlink/alerts", "none", 2000);
    expect(starlinkTelemetry(store)?.alerts).toBeUndefined();
  });
});

describe("starlink windowed metrics", () => {
  it("parses the 1-minute and 15-minute topics", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/state_1m", "OBSTRUCTED", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct_1m", "2.6", 1000);
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "34", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m_count", "7", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m_s", "4.9", 1000);
    handleStarlinkMessage(
      store,
      "starlink/outages_15m",
      '{"NO_DOWNLINK":{"count":3,"s":1.8},"OBSTRUCTED":{"count":4,"s":3.1}}',
      1000,
    );
    const tel = starlinkTelemetry(store);
    expect(tel?.state1m).toBe("OBSTRUCTED");
    expect(tel?.pingDropPct1m).toBe(2.6);
    expect(tel?.latencyMs1m).toBe(34);
    expect(tel?.outages15mCount).toBe(7);
    expect(tel?.outages15mS).toBe(4.9);
    expect(tel?.outages15mByCause).toEqual({ NO_DOWNLINK: { count: 3, s: 1.8 }, OBSTRUCTED: { count: 4, s: 3.1 } });
  });

  it("keeps {} as no outages, distinct from unknown", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/outages_15m", "{}", 1000);
    expect(store.outages15mByCause).toEqual({});
  });

  it("treats an empty payload as unknown", () => {
    const store = createStarlinkStore();
    const topics = [
      "starlink/state_1m",
      "starlink/ping_drop_pct_1m",
      "starlink/latency_ms_1m",
      "starlink/outages_15m_count",
      "starlink/outages_15m_s",
      "starlink/outages_15m",
    ];
    handleStarlinkMessage(store, "starlink/state_1m", "CONNECTED", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct_1m", "0.5", 1000);
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "30", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m_count", "1", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m_s", "0.6", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m", '{"NO_PINGS":{"count":1,"s":0.6}}', 1000);
    for (const topic of topics) handleStarlinkMessage(store, topic, "", 2000);
    expect(store.state1m).toBeUndefined();
    expect(store.pingDropPct1m).toBeUndefined();
    expect(store.latencyMs1m).toBeUndefined();
    expect(store.outages15mCount).toBeUndefined();
    expect(store.outages15mS).toBeUndefined();
    expect(store.outages15mByCause).toBeUndefined();
  });

  it.each([
    ["not JSON", "{oops"],
    ["an array", "[1,2]"],
    ["a number", "3"],
    ["null", "null"],
    ["a non-object cause", '{"OBSTRUCTED":3}'],
    ["a missing field", '{"OBSTRUCTED":{"count":3}}'],
    ["a string field", '{"OBSTRUCTED":{"count":"3","s":1}}'],
  ])("rejects an outage breakdown that is %s", (_label, payload) => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/outages_15m", '{"OBSTRUCTED":{"count":1,"s":0.5}}', 1000);
    handleStarlinkMessage(store, "starlink/outages_15m", payload, 2000);
    expect(store.outages15mByCause).toBeUndefined();
  });

  it("rejects non-numeric counts and seconds", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/outages_15m_count", "lots", 1000);
    handleStarlinkMessage(store, "starlink/outages_15m_s", "NaN", 1000);
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "n/a", 1000);
    expect(store.outages15mCount).toBeUndefined();
    expect(store.outages15mS).toBeUndefined();
    expect(store.latencyMs1m).toBeUndefined();
  });

  it("records the 1-minute means in the chart history, under the latencyMs/pingDropPct names", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/latency_ms", "250", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct", "100", 1000);
    expect(store.history).toEqual([]);
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "31", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct_1m", "1.5", 1000);
    // Within the 15 s throttle: the open point takes the newer values.
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "33", 6000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct", "0", 6000);
    expect(store.history).toEqual([{ t: 1000, latencyMs: 33, pingDropPct: 1.5 }]);
    handleStarlinkMessage(store, "starlink/ping_drop_pct_1m", "0.4", 17_000);
    expect(store.history).toEqual([
      { t: 1000, latencyMs: 33, pingDropPct: 1.5 },
      { t: 17_000, latencyMs: 33, pingDropPct: 0.4 },
    ]);
    const tel = starlinkTelemetry(store);
    expect(tel?.latencyMs).toBe(250);
    expect(tel?.pingDropPct).toBe(0);
  });

  it("does not add a chart point while both 1-minute values are unknown", () => {
    const store = createStarlinkStore();
    handleStarlinkMessage(store, "starlink/latency_ms_1m", "", 1000);
    handleStarlinkMessage(store, "starlink/ping_drop_pct_1m", "", 1000);
    expect(store.history).toEqual([]);
  });
});
