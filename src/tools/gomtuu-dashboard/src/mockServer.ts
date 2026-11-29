import { loadConfig } from "./config.js";
import { redactPositionForPublic } from "./dashboardState.js";
import { buildLiveUpdate, createLiveStream } from "./liveStream.js";
import { consoleLogger } from "./logger.js";
import { createMockSnapshot } from "./mockData.js";
import { coarsenPosition } from "./positionState.js";
import { startServer } from "./server.js";

const config = loadConfig();
const liveStreamOptions = { ...config.liveStream, logger: consoleLogger };

const snapshot = () => createMockSnapshot(Date.now());

const server = startServer(
  config,
  consoleLogger,
  snapshot,
  () => redactPositionForPublic(snapshot()),
  createLiveStream({
    ...liveStreamOptions,
    getUpdate: () => {
      const s = snapshot();
      return buildLiveUpdate(s.victron.power, s.position, s.victron.flows);
    },
  }),
  createLiveStream({
    ...liveStreamOptions,
    getUpdate: () => {
      const s = snapshot();
      return buildLiveUpdate(s.victron.power, coarsenPosition(s.position), s.victron.flows);
    },
  }),
);

function shutDown(): void {
  void server.close().then(() => process.exit(0));
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
