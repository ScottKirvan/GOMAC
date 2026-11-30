import { loadConfig } from "./config.js";
import { buildSnapshot, createDashboardStores, currentEnergyFlows } from "./dashboardState.js";
import { consoleLogger } from "./logger.js";
import { loadPowerHistory, savePowerHistory } from "./history.js";
import { connectMqtt } from "./mqttClient.js";
import { createDashboardServer } from "./server.js";
import { loadSolarPeakStore, saveSolarPeakStore } from "./solarPeak.js";
import { summarizePower } from "./victronState.js";
import { startWeatherPoller } from "./weather.js";

const config = loadConfig();
const stores = createDashboardStores(
  loadSolarPeakStore(config.solarPeak.stateFile),
  loadPowerHistory(config.powerHistory.stateFile),
);

function persistPowerHistory(): void {
  try {
    savePowerHistory(stores.powerHistory, config.powerHistory.stateFile);
  } catch (err) {
    consoleLogger.error(`failed to save power history: ${(err as Error).message}`);
  }
}
const historySaveTimer = setInterval(persistPowerHistory, config.powerHistory.saveIntervalMs);

function persistSolarPeak(): void {
  try {
    saveSolarPeakStore(stores.solarPeak, config.solarPeak.stateFile);
  } catch (err) {
    consoleLogger.error(`failed to save solar peak: ${(err as Error).message}`);
  }
}

// The browser polls /snapshot.json for everything (see public/app.js) and
// also listens on /stream for the fast-changing readings. Both read the
// same stores, which MQTT keeps current.
const server = createDashboardServer(config, consoleLogger, {
  getSnapshot: () => buildSnapshot(stores),
  getLiveFields: () => ({
    power: summarizePower(stores.victron),
    position: stores.position,
    flows: currentEnergyFlows(stores),
  }),
});

connectMqtt(config, stores, consoleLogger, () => {}, persistSolarPeak);

const weatherPoller = startWeatherPoller(
  () => stores.position,
  (weather) => {
    stores.weather = weather;
  },
  consoleLogger,
  config.weather.pollIntervalMs,
);

function shutDown(): void {
  weatherPoller.stop();
  clearInterval(historySaveTimer);
  persistPowerHistory();
  void server.close().then(() => process.exit(0));
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);
