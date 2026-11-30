import { describe, expect, it } from "vitest";
import { fetchNwsNearestWind, haversineKm, parseNwsWindSpeedKph } from "../src/nwsWind.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("nwsWind", () => {
  it("converts NWS wind speed units to km/h", () => {
    expect(parseNwsWindSpeedKph(20, "wmoUnit:km_h-1")).toBe(20);
    expect(parseNwsWindSpeedKph(10, "wmoUnit:m_s-1")).toBeCloseTo(36, 5);
    expect(parseNwsWindSpeedKph(10, "wmoUnit:kt")).toBeCloseTo(18.52, 5);
    expect(parseNwsWindSpeedKph(null, "wmoUnit:km_h-1")).toBeUndefined();
  });

  it("computes haversine distance accurately", () => {
    const km = haversineKm(39.7392, -104.9903, 39.8561, -104.6737);
    expect(km).toBeGreaterThan(28);
    expect(km).toBeLessThan(31);
  });

  it("selects nearest fresh NWS station within range and skips stale/null stations", async () => {
    const now = Date.parse("2026-11-30T18:00:00Z");
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/points/")) {
        return jsonResponse({
          properties: { observationStations: "https://api.weather.gov/gridpoints/BOU/62,61/stations" },
        });
      }
      if (url.includes("/gridpoints/")) {
        return jsonResponse({
          features: [
            {
              geometry: { coordinates: [-104.98, 39.74] }, // ~1 km away, stale
              properties: { stationIdentifier: "KSTALE" },
            },
            {
              geometry: { coordinates: [-104.95, 39.75] }, // ~3.5 km away, fresh
              properties: { stationIdentifier: "KGOOD" },
            },
            {
              geometry: { coordinates: [-104.0, 39.75] }, // >80 km away
              properties: { stationIdentifier: "KFAR" },
            },
          ],
        });
      }
      if (url.includes("/stations/KSTALE/")) {
        return jsonResponse({
          properties: {
            timestamp: "2026-11-30T16:00:00Z", // 2h old -> stale
            windSpeed: { value: 99, unitCode: "wmoUnit:km_h-1" },
          },
        });
      }
      if (url.includes("/stations/KGOOD/")) {
        return jsonResponse({
          properties: {
            timestamp: "2026-11-30T17:50:00Z", // 10 min old -> fresh
            windSpeed: { value: 5, unitCode: "wmoUnit:m_s-1" },
            windDirection: { value: 270 },
            windGust: { value: 30, unitCode: "wmoUnit:km_h-1" },
          },
        });
      }
      return jsonResponse({}, 404);
    };

    const obs = await fetchNwsNearestWind(39.7392, -104.9903, { fetchFn: mockFetch, now });
    expect(obs).toBeDefined();
    expect(obs?.stationId).toBe("KGOOD");
    expect(obs?.windSpeedKph).toBeCloseTo(18, 5);
    expect(obs?.windDirectionDeg).toBe(270);
    expect(obs?.windGustKph).toBe(30);
    expect(obs?.distanceKm).toBeLessThan(5);
  });

  it("returns undefined outside US / on 404 from points", async () => {
    const mockFetch: typeof fetch = async () => jsonResponse({}, 404);
    const obs = await fetchNwsNearestWind(51.5074, -0.1278, { fetchFn: mockFetch });
    expect(obs).toBeUndefined();
  });
});
