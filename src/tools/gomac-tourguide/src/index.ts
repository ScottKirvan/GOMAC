/**
 * Daemon entrypoint for `gomac-tourguide` on TheFlea.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchAgyPlanUsage,
  findAgyBinary,
  listAgyModels,
  probeAgyCapabilities,
} from "./backends/antigravity.js";
import { TourGuideBridge } from "./bridge/TourGuideBridge.js";
import { MqttContextProvider } from "./mqtt/MqttContextProvider.js";
import { TourGuideHttpServer } from "./server/HttpServer.js";
import { buildAllowedAgyEnv, SessionCoordinator } from "./sessions/SessionCoordinator.js";
import { initWorkspace } from "./skills/WorkspaceInit.js";
import { logInfo } from "./utils/logger.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(__dirname, "..");

async function main(): Promise<void> {
  const workspaceDir =
    process.env["TOURGUIDE_WORKSPACE"] ?? "/var/lib/gomac-tourguide/workspace";
  const port = Number(process.env["TOURGUIDE_PORT"] ?? "8092");
  const host = process.env["TOURGUIDE_HOST"] ?? "127.0.0.1";
  const gpsStaleMs = Number(process.env["GPS_STALE_MS"] ?? "300000");

  initWorkspace(workspaceDir, join(PACKAGE_ROOT, "skills"));

  const binaryPath = findAgyBinary(process.env["AGY_BINARY"]);
  if (!binaryPath) {
    throw new Error("Antigravity CLI (agy) not found.");
  }

  const agyEnv = buildAllowedAgyEnv(process.env);
  const capabilities = await probeAgyCapabilities(binaryPath, agyEnv, workspaceDir);

  const subscribeTopics = process.env["MQTT_TOPICS"]
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const mqttProvider = new MqttContextProvider({
    brokerUrl: process.env["MQTT_URL"] ?? "mqtt://127.0.0.1:1883",
    username: process.env["MQTT_USER"] ?? "gomac-tourguide",
    password: process.env["MQTT_PASS"],
    subscribeTopics: subscribeTopics?.length ? subscribeTopics : undefined,
    staleMs: Number.isFinite(gpsStaleMs) ? gpsStaleMs : 300_000,
  });
  mqttProvider.start();

  const bridge = new TourGuideBridge({ workspaceDir, mqttProvider });
  const coordinator = new SessionCoordinator({
    binaryPath,
    workspaceDir,
    env: agyEnv,
    capabilities,
    bridge,
    getLiveContextHeader: () => mqttProvider.getLiveContextHeader(),
  });

  const httpServer = new TourGuideHttpServer({
    host,
    port,
    allowedOrigin: process.env["TOURGUIDE_ORIGIN"] ?? "https://www.scottkirvan.com",
    publicDir: join(PACKAGE_ROOT, "public"),
    skillsDir: join(workspaceDir, "skills"),
    coordinator,
    mqttProvider,
    getModels: () => listAgyModels(binaryPath, agyEnv, workspaceDir),
    getUsage: () => fetchAgyPlanUsage(binaryPath, agyEnv, workspaceDir),
  });

  const bound = await httpServer.start();
  logInfo("server", `Listening on http://${bound.host}:${bound.port}`);

  const shutdown = async () => {
    await httpServer.close();
    await mqttProvider.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
