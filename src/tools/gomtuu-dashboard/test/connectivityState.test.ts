import { describe, expect, it } from "vitest";
import {
  createConnectivityState,
  handleConnectivityMessage,
  handleNetworkMessage,
  parseConnectivityTopic,
  summarizeConnectivity,
} from "../src/connectivityState.js";

describe("parseConnectivityTopic", () => {
  it("parses a well-formed ping-monitor topic", () => {
    expect(parseConnectivityTopic("ping-monitor/8.8.8.8/rtt_ms")).toEqual({
      target: "8.8.8.8",
      metric: "rtt_ms",
    });
  });

  it("returns undefined outside the ping-monitor prefix or wrong shape", () => {
    expect(parseConnectivityTopic("victron-ble/AA:BB/soc")).toBeUndefined();
    expect(parseConnectivityTopic("ping-monitor/8.8.8.8")).toBeUndefined();
  });
});

describe("handleConnectivityMessage + summarizeConnectivity", () => {
  it("computes success percentage and average RTT across successful targets", () => {
    const state = createConnectivityState();
    handleConnectivityMessage(state, "ping-monitor/8.8.8.8/rtt_ms", "32");
    handleConnectivityMessage(state, "ping-monitor/8.8.8.8/success", "true");
    handleConnectivityMessage(state, "ping-monitor/1.1.1.1/rtt_ms", "28");
    handleConnectivityMessage(state, "ping-monitor/1.1.1.1/success", "1");
    handleConnectivityMessage(state, "ping-monitor/gateway/rtt_ms", "4");
    handleConnectivityMessage(state, "ping-monitor/gateway/success", "false");

    const summary = summarizeConnectivity(state);
    expect(summary.successPct).toBeCloseTo((2 / 3) * 100);
    expect(summary.avgRttMs).toBeCloseTo((32 + 28) / 2);
  });

  it("parses success leniently across numeric and string encodings", () => {
    const state = createConnectivityState();
    handleConnectivityMessage(state, "ping-monitor/8.8.8.8/success", "0");
    expect(state.targets["8.8.8.8"]?.success).toBe(false);

    handleConnectivityMessage(state, "ping-monitor/1.1.1.1/success", "UP");
    expect(state.targets["1.1.1.1"]?.success).toBe(true);
  });

  it("returns an empty summary when nothing is known yet", () => {
    expect(summarizeConnectivity(createConnectivityState())).toEqual({});
  });

  it("ignores malformed topics", () => {
    const state = createConnectivityState();
    handleConnectivityMessage(state, "not-ping-monitor/8.8.8.8/success", "true");
    expect(state.targets).toEqual({});
  });

  it("clears rttMs on empty rtt_ms payload instead of parsing as 0", () => {
    const state = createConnectivityState();
    handleConnectivityMessage(state, "ping-monitor/gateway/rtt_ms", "2");
    handleConnectivityMessage(state, "ping-monitor/gateway/success", "1");
    expect(state.targets.gateway?.rttMs).toBe(2);

    handleConnectivityMessage(state, "ping-monitor/gateway/rtt_ms", "");
    handleConnectivityMessage(state, "ping-monitor/gateway/success", "0");
    expect(state.targets.gateway?.rttMs).toBeUndefined();
    expect(state.targets.gateway?.success).toBe(false);
  });

  it("computes avgRttMs from WAN targets only, excluding gateway", () => {
    const state = createConnectivityState();
    handleConnectivityMessage(state, "ping-monitor/gateway/rtt_ms", "2");
    handleConnectivityMessage(state, "ping-monitor/gateway/success", "1");
    handleConnectivityMessage(state, "ping-monitor/8.8.8.8/rtt_ms", "40");
    handleConnectivityMessage(state, "ping-monitor/8.8.8.8/success", "1");
    handleConnectivityMessage(state, "ping-monitor/1.1.1.1/rtt_ms", "50");
    handleConnectivityMessage(state, "ping-monitor/1.1.1.1/success", "1");

    const summary = summarizeConnectivity(state);
    expect(summary.avgRttMs).toBe(45);
  });

  it("handles network/# topics and clears them on empty payloads", () => {
    const state = createConnectivityState();
    handleNetworkMessage(state, "network/wifi/ssid", "Skynet\n");
    handleNetworkMessage(state, "network/wifi/signal_dbm", "-53");
    handleNetworkMessage(state, "network/ap/clients", "2");
    expect(state.ssid).toBe("Skynet");
    expect(state.signalDbm).toBe(-53);
    expect(state.apClients).toBe(2);
    expect(state.targets).toEqual({});

    handleNetworkMessage(state, "network/wifi/ssid", "");
    handleNetworkMessage(state, "network/wifi/signal_dbm", " ");
    handleNetworkMessage(state, "network/ap/clients", "");
    expect(state.ssid).toBeUndefined();
    expect(state.signalDbm).toBeUndefined();
    expect(state.apClients).toBeUndefined();
  });
});
