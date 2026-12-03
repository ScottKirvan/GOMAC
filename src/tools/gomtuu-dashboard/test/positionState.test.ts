import { describe, expect, it } from "vitest";
import { createPositionState, handlePositionMessage, parsePositionTopic } from "../src/positionState.js";

describe("parsePositionTopic", () => {
  it("extracts the metric from a well-formed gps/phone topic", () => {
    expect(parsePositionTopic("gps/phone/latitude")).toBe("latitude");
  });

  it("returns undefined for topics outside gps/phone", () => {
    expect(parsePositionTopic("victron-ble/AA:BB/soc")).toBeUndefined();
  });
});

describe("handlePositionMessage", () => {
  it("applies every known numeric field when geoid correction is disabled", () => {
    const state = createPositionState();
    const opts = { geoidCorrection: false };
    handlePositionMessage(state, "gps/phone/latitude", "45.5017", 1000, opts);
    handlePositionMessage(state, "gps/phone/longitude", "-73.5673", 1000, opts);
    handlePositionMessage(state, "gps/phone/accuracy_m", "8", 1000, opts);
    handlePositionMessage(state, "gps/phone/altitude_m", "42.1", 1000, opts);
    handlePositionMessage(state, "gps/phone/speed_mps", "18.3", 1000, opts);
    handlePositionMessage(state, "gps/phone/course_deg", "214", 1000, opts);

    expect(state).toEqual({
      latitude: 45.5017,
      longitude: -73.5673,
      accuracyM: 8,
      altitudeM: 42.1,
      speedMps: 18.3,
      courseDeg: 214,
      updatedAt: 1000,
    });
  });

  it("applies geoid correction regardless of MQTT message arrival order", () => {
    const a = createPositionState();
    handlePositionMessage(a, "gps/phone/latitude", "37.77");
    handlePositionMessage(a, "gps/phone/longitude", "-122.42");
    handlePositionMessage(a, "gps/phone/altitude_m", "-32.4");

    const b = createPositionState();
    handlePositionMessage(b, "gps/phone/altitude_m", "-32.4");
    handlePositionMessage(b, "gps/phone/latitude", "37.77");
    handlePositionMessage(b, "gps/phone/longitude", "-122.42");

    expect(a.altitudeM).toBeCloseTo(0, 0);
    expect(b.altitudeM).toBeCloseTo(a.altitudeM!, 5);
  });

  it("ignores non-numeric payloads rather than storing NaN", () => {
    const state = createPositionState();
    handlePositionMessage(state, "gps/phone/latitude", "not-a-number");
    expect(state.latitude).toBeUndefined();
  });

  it("ignores unrecognized metrics and topics outside the prefix", () => {
    const state = createPositionState();
    handlePositionMessage(state, "gps/phone/unknown_field", "1");
    handlePositionMessage(state, "victron-ble/AA:BB/soc", "82");
    expect(state).toEqual({});
  });
});
