import { loadConfig } from "../src/config.js";
import { consoleLogger } from "../src/logger.js";
import { createDashboardServer } from "../src/server.js";
import { createMockSnapshot } from "./mockData.js";

// Dedicated dev ports so dev:mock never collides with production (8090/8091)
// or gets published by Tailscale Funnel if prod is stopped.
const config = loadConfig({
  ...process.env,
  HTTP_PORT: process.env.HTTP_PORT ?? "8190",
  HTTP_PRIVATE_PORT: process.env.HTTP_PRIVATE_PORT ?? "8191",
});

// Blank both API bases so the local mock page talks same-origin instead of
// probing production Tailscale endpoints.
const MOCK_CONFIG_JS = `window.GOMAC_API_BASE_PRIVATE = "";\nwindow.GOMAC_API_BASE_PUBLIC = "";\nwindow.GOMAC_WIFI_URL = "";\n`;

// Rebuilt per request so every reading stays as fresh as the fixture
// intends; a snapshot built once at startup goes stale after a few minutes.
const server = createDashboardServer(
  config,
  consoleLogger,
  {
    getSnapshot: () => createMockSnapshot(),
    getLiveFields: () => {
      const snapshot = createMockSnapshot();
      return { power: snapshot.victron.power, position: snapshot.position, flows: snapshot.victron.flows };
    },
  },
  MOCK_CONFIG_JS,
);

function shutDown(): void {
  void server.close().then(() => process.exit(0));
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
