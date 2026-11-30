import type { DashboardSnapshot } from "../src/types.js";

/**
 * Deterministic, realistic telemetry fixture for Playwright E2E tests and
 * `npm run dev:mock` local browser previews without a live MQTT broker.
 */
export function createMockSnapshot(now: number = Date.now()): DashboardSnapshot {
  const minute = 60_000;
  const chartStart = now - 120 * minute;

  return {
    victron: {
      devices: {
        "AA:BB:CC:11:22:33": {
          mac: "AA:BB:CC:11:22:33",
          name: "BMV-712 Smart",
          model: "BMV-712",
          metrics: {
            soc: { value: "86.4", updatedAt: now - 12_000 },
            voltage: { value: "13.38", updatedAt: now - 12_000 },
            current: { value: "11.5", updatedAt: now - 12_000 },
            consumed_ah: { value: "-27.2", updatedAt: now - 12_000 },
            remaining_mins: { value: "65535", updatedAt: now - 12_000 },
          },
        },
        "DD:EE:FF:44:55:66": {
          mac: "DD:EE:FF:44:55:66",
          name: "SmartSolar 100/30",
          model: "MPPT 100/30",
          metrics: {
            solar_power: { value: "245", updatedAt: now - 15_000 },
            charge_state: { value: "bulk", updatedAt: now - 15_000 },
            yield_today_wh: { value: "780", updatedAt: now - 15_000 },
          },
        },
      },
      power: {
        soc: 86.4,
        voltage: 13.38,
        current: 11.5,
        power: 153.87,
        consumedAh: -27.2,
        solarPower: 245,
        chargerState: "bulk",
      },
      chart: {
        start: chartStart,
        end: now,
        samples: [
          { t: chartStart, soc: 80, voltage: 13.2, power: 90, solarPower: 140, chargedWh: 0, producedWh: 0 },
          { t: chartStart + 40 * minute, soc: 82, voltage: 13.28, power: 120, solarPower: 195, chargedWh: 80, producedWh: 120 },
          { t: chartStart + 80 * minute, soc: 84, voltage: 13.34, power: 145, solarPower: 220, chargedWh: 175, producedWh: 260 },
          { t: now, soc: 86.4, voltage: 13.38, power: 154, solarPower: 245, chargedWh: 270, producedWh: 410 },
        ],
      },
      solarPeak: { watts: 312, at: now - 35 * minute },
      flows: {
        solarW: 245,
        alternatorW: 0,
        shoreW: 0,
        starlinkW: 48,
        loadW: 18,
        ghostW: 25,
        ghostEstimated: false,
      },
    },
    nowPlaying: {
      title: "Midnight City",
      artist: "M83",
      album: "Hurry Up, We're Dreaming",
      station: "Indie Electronic Radio",
      rating: "loved",
      songDurationMs: 243_000,
      songPlayedMs: 92_000,
      updatedAt: now - 5_000,
    },
    position: {
      latitude: 39.9234,
      longitude: -75.1635,
      accuracyM: 6,
      altitudeM: 12.5,
      speedMps: 11.176,
      courseDeg: 90,
      updatedAt: now - 2_000,
    },
    weather: {
      temperatureC: 12,
      apparentTemperatureC: 10,
      conditionCode: 2,
      condition: "Partly cloudy",
      windSpeedKph: 16,
      windDirectionDeg: 225,
      windGustKph: 26,
      sunrise: "2026-11-29T06:58",
      sunset: "2026-11-29T16:37",
      utcOffsetSeconds: -18_000,
      forecast: [
        { date: "2026-11-29", conditionCode: 2, condition: "Partly cloudy", highC: 13, lowC: 5, precipitationChancePct: 10 },
        { date: "2026-11-30", conditionCode: 0, condition: "Clear sky", highC: 14, lowC: 4, precipitationChancePct: 0 },
        { date: "2026-12-01", conditionCode: 61, condition: "Slight rain", highC: 11, lowC: 6, precipitationChancePct: 65 },
        { date: "2026-12-02", conditionCode: 1, condition: "Mainly clear", highC: 12, lowC: 3, precipitationChancePct: 5 },
      ],
      updatedAt: now - 120_000,
      sourceLatitude: 39.9234,
      sourceLongitude: -75.1635,
    },
    connectivity: {
      targets: {
        gateway: { rttMs: 2, success: true, updatedAt: now - 10_000 },
        "1.1.1.1": { rttMs: 36, success: true, updatedAt: now - 10_000 },
        "8.8.8.8": { rttMs: 44, success: true, updatedAt: now - 10_000 },
      },
      summary: { successPct: 100, avgRttMs: 40 },
      history: [
        { t: now - 180_000, successPct: 100, avgRttMs: 38 },
        { t: now - 120_000, successPct: 100, avgRttMs: 42 },
        { t: now - 60_000, successPct: 100, avgRttMs: 39 },
        { t: now, successPct: 100, avgRttMs: 40 },
      ],
      ssid: "Skynet",
      signalDbm: -53,
      apClients: 1,
    },
    starlink: {
      available: true,
      state: "CONNECTED",
      state1m: "CONNECTED",
      latencyMs: 38,
      latencyMs1m: 38,
      pingDropPct: 0,
      pingDropPct1m: 0,
      downlinkMbps: 142,
      uplinkMbps: 18,
      obstructedPct: 0.4,
      currentlyObstructed: false,
      heating: false,
      updateRebootReady: false,
      outages15mCount: 0,
      outages15mS: 0,
      outages15mByCause: {},
      downloadTodayMb: 2048,
      uploadTodayMb: 512,
      history: [
        { t: now - 180_000, latencyMs: 35, pingDropPct: 0 },
        { t: now - 60_000, latencyMs: 41, pingDropPct: 0 },
        { t: now, latencyMs: 38, pingDropPct: 0 },
      ],
    },
    serverTime: now,
  };
}
