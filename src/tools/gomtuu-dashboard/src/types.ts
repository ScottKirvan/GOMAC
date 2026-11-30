export interface VictronMetric {
  value: string;
  updatedAt: number;
}

export interface VictronDeviceState {
  mac: string;
  /** The device's own BLE advertised name, from the retained `victron-ble/<mac>/name` topic. */
  name?: string;
  /** victron_ble's model name for the device (e.g. "BMV-712 Smart"), from the retained `victron-ble/<mac>/model` topic. */
  model?: string;
  /**
   * From the retained `victron-ble/<mac>/availability` topic: false after 30s
   * with no BLE reading, true again on the next one; undefined until known.
   * This is the freshness signal: metric `updatedAt` is when a value last
   * *changed*, since the collector publishes on change only.
   */
  available?: boolean;
  metrics: Record<string, VictronMetric>;
}

export interface PowerSummary {
  soc?: number;
  voltage?: number;
  current?: number;
  power?: number;
  /**
   * Victron's "amp-hours consumed since last full charge" reading
   * (BMV-712's `consumed_ah`), negative-since-full -- e.g. -31.0 means
   * 31Ah drawn down from a full charge. Used by the dashboard to derive
   * Ah remaining against an assumed nominal pack capacity, in preference
   * to deriving it from `soc` (the two don't necessarily agree, since the
   * BMV-712's own internally configured capacity setting may not match
   * the dashboard's assumption).
   */
  consumedAh?: number;
  temperature?: number;
  chargerState?: string;
  solarPower?: number;
  batteryDeviceMac?: string;
  batteryDeviceName?: string;
  /** The battery device's availability (see VictronDeviceState.available). */
  batteryOnline?: boolean;
  solarDeviceMac?: string;
  solarDeviceName?: string;
}

/** Watts by source and consumer, for the Charge and Draw gauges (see energyFlows.ts). */
export interface EnergyFlows {
  /** Undefined while the MPPT is offline, as are the load output and everything inferred. */
  solarW?: number;
  shoreW: number;
  /** Inferred from the battery balance while the Orion charges; undefined without a battery reading. */
  alternatorW?: number;
  starlinkW: number;
  /** Highest Starlink reading in the last 2 minutes. */
  starlinkPeakW?: number;
  /** The solar charger's load output. */
  loadW?: number;
  /** Unmeasured consumers; undefined without a battery reading. */
  ghostW?: number;
  /** True while the Orion charges: the ghost load is then the last value worked out while it was off. */
  ghostEstimated: boolean;
  chargeW?: number;
  drawW?: number;
}

export interface NowPlayingState {
  title?: string;
  artist?: string;
  album?: string;
  station?: string;
  rating?: string;
  coverArt?: string;
  songDurationMs?: number;
  songPlayedMs?: number;
  stations?: string[];
  updatedAt?: number;
}

/**
 * Polled from Open-Meteo against the live `gps/phone` coordinates (Scott's
 * call over reusing HA's weather.home -- see the README's Open Questions
 * for why: this way it's guaranteed to track Gomtuu's actual position).
 * Absent fields mean "no successful fetch yet", not zero.
 */
export interface DailyForecast {
  /** Local calendar date at the queried location, `YYYY-MM-DD`. */
  date: string;
  conditionCode?: number;
  condition?: string;
  highC?: number;
  lowC?: number;
  precipitationChancePct?: number;
}

export type WindSource = "sensor" | "nws" | "open-meteo";
export type WindMode = "true" | "apparent";

export interface WindSensorState {
  speedKph?: number;
  directionDeg?: number;
  gustKph?: number;
  mode?: WindMode;
  updatedAt?: number;
}

export interface WeatherState {
  temperatureC?: number;
  apparentTemperatureC?: number;
  conditionCode?: number;
  condition?: string;
  windSpeedKph?: number;
  windDirectionDeg?: number;
  windGustKph?: number;
  windSource?: WindSource;
  windMode?: WindMode;
  windStation?: string;
  /** Today first; empty when no forecast came back. */
  forecast?: DailyForecast[];
  /** Today's sunrise and sunset, as naive local times at the queried location (e.g. "2026-10-15T07:28"). */
  sunrise?: string;
  sunset?: string;
  yesterdaySunrise?: string;
  yesterdaySunset?: string;
  /** The queried location's offset from UTC, for converting the naive local times above. */
  utcOffsetSeconds?: number;
  updatedAt?: number;
  sourceLatitude?: number;
  sourceLongitude?: number;
}

/**
 * `gps/phone/<metric>` -- per the IT-side report confirming this is live:
 * latitude, longitude, accuracy_m, altitude_m, speed_mps, course_deg,
 * retained, updated on every phone location report.
 */
export interface PositionState {
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
  altitudeM?: number;
  speedMps?: number;
  courseDeg?: number;
  updatedAt?: number;
  /** Set on the public port's copy: values are rounded (see coarsenPosition). */
  coarse?: boolean;
}

/**
 * `ping-monitor/<target>/<metric>` for target in 8.8.8.8 / 1.1.1.1 /
 * gateway, metric in rtt_ms / success -- per the IT-side report, retained,
 * on ping-monitor's existing minutely timer.
 */
export interface PingTargetState {
  rttMs?: number;
  success?: boolean;
  updatedAt?: number;
}

export interface ConnectivityState {
  targets: Record<string, PingTargetState>;
  ssid?: string;
  signalDbm?: number;
  apClients?: number;
}

export interface ConnectivitySummary {
  successPct?: number;
  avgRttMs?: number;
}

export interface ConnectivitySample {
  t: number;
  successPct?: number;
  avgRttMs?: number;
}

/** Chart point: the collector's 1-minute means (`latencyMs1m`/`pingDropPct1m`), not single samples. */
export interface StarlinkSample {
  t: number;
  latencyMs?: number;
  pingDropPct?: number;
}

export interface StarlinkOutageCause {
  count: number;
  s: number;
}

export interface StarlinkTelemetry {
  available?: boolean;
  state?: string;
  latencyMs?: number;
  pingDropPct?: number;
  downlinkMbps?: number;
  uplinkMbps?: number;
  obstructedPct?: number;
  currentlyObstructed?: boolean;
  alerts?: string[];
  heating?: boolean;
  updateState?: string;
  updateRebootReady?: boolean;
  downloadTodayMb?: number;
  uploadTodayMb?: number;
  energyTodayWh?: number;
  uptimeS?: number;
  gpsReady?: boolean;
  gpsSats?: number;
  softwareVersion?: string;
  hardwareVersion?: string;
  /** Outages overlapping the last 15 minutes, from the dish's outage log. */
  outages15mCount?: number;
  /** Outage seconds within the last 15 minutes. */
  outages15mS?: number;
  /** The same, per cause (e.g. "OBSTRUCTED"); empty when there were none. */
  outages15mByCause?: Record<string, StarlinkOutageCause>;
  pingDropPct1m?: number;
  latencyMs1m?: number;
  /** "CONNECTED" unless the last minute had 5 s or more of outage; then its main cause. */
  state1m?: string;
  history: StarlinkSample[];
}

export interface DashboardSnapshot {
  victron: {
    devices: Record<string, VictronDeviceState>;
    power: PowerSummary;
    /** The trend chart's time span and its 1-minute points (see chartWindow.ts). */
    chart: { start: number; end: number; samples: PowerSample[] };
    solarPeak: SolarPeakSummary;
    flows: EnergyFlows;
  };
  nowPlaying: NowPlayingState;
  position: PositionState;
  weather: WeatherState;
  connectivity: {
    targets: Record<string, PingTargetState>;
    summary: ConnectivitySummary;
    history: ConnectivitySample[];
    ssid?: string;
    signalDbm?: number;
    apClients?: number;
  };
  starlink?: StarlinkTelemetry;
  serverTime: number;
}

export interface SolarPeakSummary {
  /** Highest solar power ever seen (persisted); undefined until any reading arrives. */
  watts?: number;
  /** When that peak was recorded, epoch ms. */
  at?: number;
}

export interface PowerSample {
  t: number;
  soc?: number;
  voltage?: number;
  power?: number;
  solarPower?: number;
  /** Energy charged into the battery during this bucket, in Wh (charging only, never negative). */
  chargedWh?: number;
  /** Energy produced by all charge sources during this bucket, in Wh, including what went straight to loads. */
  producedWh?: number;
}
