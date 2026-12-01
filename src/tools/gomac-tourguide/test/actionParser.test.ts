import { describe, expect, it, vi } from "vitest";
import { extractGomacDirectives } from "../src/bridge/actionParser.js";
import { sanitizeBridgeAction } from "../src/bridge/TourGuideBridge.js";

describe("actionParser", () => {
  it("extracts actions and inject queries while stripping them from visible markdown", () => {
    const raw = [
      "Checking nearby landmarks.",
      '@@GOMAC {"query":"map-lookup","lat":45.5,"lon":-73.5,"mode":"inject"}',
      '@@GOMAC {"action":"show-map-pin","lat":45.5,"lon":-73.5,"label":"River"}',
      '@@GOMAC {malformed json',
      "Done.",
    ].join("\n");

    const res = extractGomacDirectives(raw);
    expect(res.clean).toBe("Checking nearby landmarks.\nDone.");
    expect(res.queries).toEqual([
      { query: "map-lookup", lat: 45.5, lon: -73.5, mode: "inject" },
    ]);
    expect(res.actions).toEqual([
      { action: "show-map-pin", lat: 45.5, lon: -73.5, label: "River" },
    ]);
  });

  it("logs malformed @@GOMAC lines only when logMalformed is not false", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const partial = 'Streaming...\n@@GOMAC {"action":"show-map-';
      extractGomacDirectives(partial, { logMalformed: false });
      expect(warnSpy).not.toHaveBeenCalled();

      extractGomacDirectives(partial);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain("Malformed @@GOMAC line");
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("strips unsafe URL schemes from bridge actions", () => {
    expect(
      sanitizeBridgeAction({
        action: "show-place-card",
        name: "Bar",
        url: "javascript:alert(1)",
      }),
    ).toEqual({ action: "show-place-card", name: "Bar" });

    expect(
      sanitizeBridgeAction({
        action: "show-place-card",
        name: "Bar",
        url: "https://example.com",
      }),
    ).toEqual({
      action: "show-place-card",
      name: "Bar",
      url: "https://example.com",
    });
  });
});
