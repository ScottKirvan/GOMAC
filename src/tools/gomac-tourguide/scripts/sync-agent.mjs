/**
 * Deploy-time script to install/update `~/.gemini/config/agents/gomac-tourguide.md`.
 * Run during deploy (not by the runtime service, which only reads the definition).
 */
import { agyAgentsDir, syncAgyAgentDefinitions } from "../dist/backends/agyAgents.js";

const dir = process.env["AGY_AGENTS_DIR"] || agyAgentsDir();
const config = {
  vehicleName: process.env["VEHICLE_NAME"] ?? "Gomtuu",
  vehicleDesc: process.env["VEHICLE_DESC"] ?? "configured camper van",
  workspaceDir:
    process.env["TOURGUIDE_WORKSPACE"] ?? "/var/lib/gomac-tourguide/workspace",
};

const written = syncAgyAgentDefinitions(dir, config);
console.log(
  written.length
    ? `Synced agent definitions in ${dir}: ${written.join(", ")}`
    : `Agent definitions already up to date in ${dir}`,
);
