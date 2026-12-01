import { describe, expect, it } from "vitest";
import {
  applyPositionMessage,
  deriveSeason,
  formatLiveContextHeader,
  type PositionSnapshot,
} from "../src/mqtt/MqttContextProvider.js";

describe("MqttContextProvider helpers", () => {
  it("parses gps/phone/* topics into PositionSnapshot", () => {
    const pos: PositionSnapshot = {};
    const t0 = 1_700_000_000_000;
    expect(applyPositionMessage(pos, "gps/phone/latitude", "45.5017", "gps/phone", t0)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/longitude", "-73.5673", "gps/phone", t0)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/accuracy_m", "4", "gps/phone", t0)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/speed_mps", "0.2", "gps/phone", t0)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/course_deg", "215", "gps/phone", t0)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/unknown", "123", "gps/phone", t0)).toBe(false);
    expect(applyPositionMessage(pos, "other/topic", "123", "gps/phone", t0)).toBe(false);

    expect(pos).toEqual({
      latitude: 45.5017,
      longitude: -73.5673,
      accuracyM: 4,
      speedMps: 0.2,
      courseDeg: 215,
      updatedAt: t0,
      retained: false,
    });
  });

  it("accepts retained GPS values as last-known with unknown age, and clears retained on live fix", () => {
    const pos: PositionSnapshot = {};
    const t0 = 1_700_000_000_000;
    expect(applyPositionMessage(pos, "gps/phone/latitude", "39.0189", "gps/phone", t0, true)).toBe(true);
    expect(applyPositionMessage(pos, "gps/phone/longitude", "-77.0498", "gps/phone", t0, true)).toBe(true);
    expect(pos.retained).toBe(true);

    // Even days later (well past staleMs), retained GPS still renders as last known, age unknown.
    const daysLater = t0 + 3 * 24 * 60 * 60 * 1000;
    const retainedHeader = formatLiveContextHeader(pos, daysLater, 300_000);
    expect(retainedHeader).toContain("GPS: 39.0189, -77.0498 (last known, age unknown)");
    expect(retainedHeader).not.toContain("GPS: Unavailable");

    // Once a live (non-retained) fix arrives, age is reported normally.
    expect(applyPositionMessage(pos, "gps/phone/latitude", "39.0190", "gps/phone", daysLater, false)).toBe(true);
    expect(pos.retained).toBe(false);
    const liveHeader = formatLiveContextHeader(pos, daysLater + 5_000, 300_000);
    expect(liveHeader).toContain("GPS: 39.0190, -77.0498 (age: 5s)");
  });

  it("derives hemisphere-aware seasons", () => {
    const nov = new Date("2026-11-29T17:00:00Z");
    expect(deriveSeason(nov, 45.5, "America/Toronto")).toBe("Autumn");
    expect(deriveSeason(nov, -33.8, "Australia/Sydney")).toBe("Spring");
  });

  it("formats [GOMAC LIVE CONTEXT] with local timezone for Montreal", () => {
    const now = Date.parse("2026-11-29T17:30:00Z");
    const pos: PositionSnapshot = {
      latitude: 45.5017,
      longitude: -73.5673,
      accuracyM: 4,
      speedMps: 0,
      courseDeg: 215,
      updatedAt: now - 8_000,
    };

    const header = formatLiveContextHeader(pos, now, 300_000);
    expect(header).toContain("[GOMAC LIVE CONTEXT]");
    expect(header).toContain("America/Toronto");
    expect(header).toContain("Autumn");
    expect(header).toContain("45.5017, -73.5673");
    expect(header).toContain("age: 8s, accuracy: 4m");
    expect(header).toContain("Stationary (0.0 km/h) | Heading: 215°");
  });

  it("reports GPS: Unavailable when missing or stale", () => {
    const now = 1_700_000_500_000;
    expect(formatLiveContextHeader({}, now, 300_000)).toContain("GPS: Unavailable (last fix: none)");

    const stalePos: PositionSnapshot = {
      latitude: 45.5,
      longitude: -73.5,
      updatedAt: now - 400_000,
    };
    expect(formatLiveContextHeader(stalePos, now, 300_000)).toContain("GPS: Unavailable (last fix:");
  });
});
