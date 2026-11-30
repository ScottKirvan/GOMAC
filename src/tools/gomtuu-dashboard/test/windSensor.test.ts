import { describe, expect, it } from "vitest";
import { buildSnapshot, createDashboardStores, redactPositionForPublic } from "../src/dashboardState.js";
import {
  WIND_SENSOR_STALE_MS,
  applyWindSensorOverlay,
  createWindSensorState,
  handleWindSensorMessage,
} from "../src/windSensor.js";

describe("windSensor", () => {
  it("parses speed_mps, direction_deg, gust_mps, and mode from MQTT topics", () => {
    const sensor = createWindSensorState();
    const now = 1_000_000;
    handleWindSensorMessage(sensor, "wind/speed_mps", "10", now);
    handleWindSensorMessage(sensor, "wind/direction_deg", "375", now);
    handleWindSensorMessage(sensor, "wind/gust_mps", "15", now);
    handleWindSensorMessage(sensor, "wind/mode", "apparent", now);

    expect(sensor.speedKph).toBeCloseTo(36, 5);
    expect(sensor.directionDeg).toBe(15);
    expect(sensor.gustKph).toBeCloseTo(54, 5);
    expect(sensor.mode).toBe("apparent");
    expect(sensor.updatedAt).toBe(now);
  });

  it("overlays fresh sensor wind onto weather and falls back when stale", () => {
    const sensor = createWindSensorState();
    const t0 = 5_000_000;
    handleWindSensorMessage(sensor, "wind/speed_kph", "42", t0);
    handleWindSensorMessage(sensor, "wind/direction_deg", "10", t0);

    const baseWeather = {
      temperatureC: 18,
      windSpeedKph: 12,
      windDirectionDeg: 270,
      windSource: "nws" as const,
      windMode: "true" as const,
      windStation: "KDEN · 4.2 km",
    };

    const fresh = applyWindSensorOverlay(baseWeather, sensor, t0 + 10_000);
    expect(fresh.temperatureC).toBe(18);
    expect(fresh.windSpeedKph).toBe(42);
    expect(fresh.windDirectionDeg).toBe(10);
    expect(fresh.windSource).toBe("sensor");
    expect(fresh.windMode).toBe("apparent");
    expect(fresh.windStation).toBeUndefined();

    const stale = applyWindSensorOverlay(baseWeather, sensor, t0 + WIND_SENSOR_STALE_MS + 1);
    expect(stale).toEqual(baseWeather);
  });

  it("strips windStation alongside sourceLatitude/sourceLongitude on public snapshots", () => {
    const stores = createDashboardStores();
    stores.weather = {
      temperatureC: 20,
      windSpeedKph: 15,
      windDirectionDeg: 180,
      windSource: "nws",
      windMode: "true",
      windStation: "KDEN · 4.2 km",
      sourceLatitude: 39.8561,
      sourceLongitude: -104.6737,
    };
    const pub = redactPositionForPublic(buildSnapshot(stores));
    expect(pub.weather.windSource).toBe("nws");
    expect(pub.weather.windStation).toBeUndefined();
    expect(pub.weather.sourceLatitude).toBeUndefined();
    expect(pub.weather.sourceLongitude).toBeUndefined();
  });
});
