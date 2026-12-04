import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AGY_MAIN_AGENT,
  agyAgentDefinition,
  agyAgentPath,
  syncAgyAgentDefinitions,
} from "../src/backends/agyAgents.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("agyAgents", () => {
  it("renders vehicle-agnostic config into gomac-tourguide definition", () => {
    const md = agyAgentDefinition({
      vehicleName: "TestVan",
      vehicleDesc: "camper prototype",
      workspaceDir: "/var/lib/gomac-tourguide/workspace",
    });
    expect(md).toContain("name: gomac-tourguide");
    expect(md).toContain("TestVan (camper prototype)");
    expect(md).toContain("/var/lib/gomac-tourguide/workspace");
    expect(md).toContain("@@GOMAC");
  });

  it("uses a topic prefix GOMAC publishes in the MQTT query example", () => {
    const md = agyAgentDefinition();
    expect(md).toContain('{"query":"mqtt-snapshot","prefix":"victron-ble","mode":"inject"}');
  });

  it("writes definition only when missing or changed", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomac-agents-"));
    tempDirs.push(dir);

    const first = syncAgyAgentDefinitions(dir);
    expect(first).toEqual([AGY_MAIN_AGENT]);

    const second = syncAgyAgentDefinitions(dir);
    expect(second).toEqual([]);

    const saved = readFileSync(agyAgentPath(dir), "utf8");
    expect(saved).toContain("name: gomac-tourguide");
  });
});
