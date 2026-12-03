import { describe, expect, it } from "vitest";
import { ellipsoidToMslMeters, geoidUndulationM } from "../src/geoid.js";

describe("geoid", () => {
  it("interpolates NOAA GEOID18 undulation across CONUS within ~4 m", () => {
    // San Francisco: true GEOID18 = -32.54 m
    expect(geoidUndulationM(37.77, -122.42)).toBeCloseTo(-32.39, 1);
    // Los Angeles: true GEOID18 = -35.12 m
    expect(geoidUndulationM(34.05, -118.24)).toBeCloseTo(-33.7, 1);
    // Denver: true GEOID18 = -17.11 m
    expect(geoidUndulationM(39.74, -104.99)).toBeCloseTo(-17.65, 1);
    // Seattle: true GEOID18 = -23.70 m
    expect(geoidUndulationM(47.61, -122.33)).toBeCloseTo(-19.87, 1);
  });

  it("converts raw ellipsoid altitude to Mean Sea Level", () => {
    // At sea level in SF, raw GPS ellipsoid height reads ~ -32.4 m
    const msl = ellipsoidToMslMeters(-32.4, 37.77, -122.42);
    expect(msl).toBeCloseTo(0, 0);
  });

  it("returns 0 undulation outside the CONUS grid or for invalid coordinates", () => {
    expect(geoidUndulationM(51.5, -0.1)).toBe(0);
    expect(geoidUndulationM(61.2, -149.9)).toBe(0);
    expect(geoidUndulationM(Number.NaN, -122)).toBe(0);
  });
});
