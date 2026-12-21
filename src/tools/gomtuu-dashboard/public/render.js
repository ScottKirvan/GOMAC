/**
 * Pure formatting/geometry/SVG-string helpers for app.js -- no DOM access,
 * so they can be unit tested under vitest (see test/render.test.ts).
 */

import { createMixer } from "./color.js";

export function fmt(value, digits, unit) {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}${unit ?? ""}`;
}

export function fmtSigned(value, digits, unit) {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}${unit ?? ""}`;
}

export function formatAge(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return `${h}h ago`;
}

export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = m / 60;
  return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
}

export function formatClock(ms) {
  if (ms === undefined || Number.isNaN(ms)) return "--:--";
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Point on a circle of radius `r` around (cx, cy), where angle 0 is
 * straight up (12 o'clock / top dead center) and positive angles sweep
 * clockwise -- i.e. a plain clock-face angle, not the math convention
 * (0 = 3 o'clock, CCW positive) SVG/trig normally uses.
 */

export function polarPointFromTop(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}

const CHART_LEFT = 40;
// Leaves a gutter right of the plot for the end-of-line value labels
// (up to "12.34 kWh" at 11px monospace) inside the 600-wide viewBox.
const CHART_RIGHT = 536;
const END_LABEL_MIN_GAP = 12;

/**
 * Baseline y for the solar (above its point) and battery (below its point)
 * end labels, pushed apart symmetrically when the two lines finish close
 * enough that the labels would overlap.
 */
function separateLabelYs(solarPointY, battPointY) {
  let solarY = solarPointY === undefined ? undefined : solarPointY - 2;
  let battY = battPointY === undefined ? undefined : battPointY + 4;
  if (solarY !== undefined && battY !== undefined && Math.abs(solarY - battY) < END_LABEL_MIN_GAP) {
    const mid = (solarY + battY) / 2;
    const upper = mid - END_LABEL_MIN_GAP / 2;
    const lower = mid + END_LABEL_MIN_GAP / 2;
    if (solarY <= battY) {
      solarY = upper;
      battY = lower;
    } else {
      solarY = lower;
      battY = upper;
    }
  }
  return [solarY, battY];
}

/** Right-hand (Wh) scale headroom above the banked total, so its end label clears the scale label. */
const BANKED_SCALE_HEADROOM = 1.25;
const BANKED_SCALE_MIN_WH = 10;
const CHART_TOP = 10;
const CHART_BOTTOM = 150;

function energyLabel(wh) {
  return wh >= 1000 ? `${(wh / 1000).toFixed(2)} kWh` : `${Math.round(wh)} Wh`;
}

function clockLabel(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const SUN_SAMPLE_STEPS = 120;

/**
 * Builds the background SVG path/polygon for the day's sun inclination (0..90 deg)
 * across [t0, t1], anchored to 0 deg at sunrise/sunset.
 */
function buildSunOverlaySvg(t0, t1, xFor, position) {
  const lat = position?.latitude;
  const lon = position?.longitude;
  if (lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return "";
  }

  const yForSun = (deg) => CHART_BOTTOM - (Math.max(0, Math.min(90, deg)) / 90) * (CHART_BOTTOM - CHART_TOP);
  const samples = [];
  for (let i = 0; i <= SUN_SAMPLE_STEPS; i++) {
    const t = t0 + ((t1 - t0) * i) / SUN_SAMPLE_STEPS;
    const pos = calculateSolarPosition(lat, lon, t);
    if (!pos) return "";
    samples.push({ t, deg: pos.altitude });
  }

  const pts = [];
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    const prev = i > 0 ? samples[i - 1] : undefined;
    if (prev && ((prev.deg <= 0 && cur.deg > 0) || (prev.deg > 0 && cur.deg <= 0))) {
      const frac = -prev.deg / (cur.deg - prev.deg);
      pts.push({ t: prev.t + (cur.t - prev.t) * frac, deg: 0 });
    }
    if (cur.deg > 0) {
      pts.push({ t: cur.t, deg: Math.min(90, cur.deg) });
    }
  }

  if (pts.length < 2) return "";

  const linePts = pts.map((p) => `${xFor(p.t).toFixed(1)},${yForSun(p.deg).toFixed(1)}`).join(" ");
  const firstX = xFor(pts[0].t).toFixed(1);
  const lastX = xFor(pts[pts.length - 1].t).toFixed(1);

  return `
    <polygon class="chart-sun-area" points="${linePts} ${lastX},${CHART_BOTTOM} ${firstX},${CHART_BOTTOM}" />
    <polyline class="chart-sun-line" points="${linePts}" fill="none" />
    <text class="chart-axis-label chart-axis-sun" x="${CHART_LEFT + 4}" y="${CHART_TOP + 10}" text-anchor="start">90°</text>
    <text class="chart-axis-label chart-axis-sun" x="${CHART_LEFT + 4}" y="${CHART_BOTTOM - 5}" text-anchor="start">0°</text>
  `;
}

/**
 * Solar power (W, left scale), energy banked into the battery since the
 * window start (Wh, right scale, charging only), and optional GPS-adjusted
 * sun inclination (0-90 deg background overlay) across the chart window.
 * `chart` is the snapshot's { start, end, samples }; `nowMs` is the server
 * time, used to label the right edge "now" while the window is growing.
 */
export function buildChartSvg(chart, solarPeakW, nowMs, position) {
  const pts = chart.samples.filter((s) => s.solarPower !== undefined || s.chargedWh !== undefined);
  if (pts.length < 2) return undefined;

  const t0 = chart.start;
  const t1 = Math.max(chart.end, t0 + 1);
  const xFor = (t) => CHART_LEFT + ((t - t0) / (t1 - t0)) * (CHART_RIGHT - CHART_LEFT);

  // Fixed top at the all-time solar peak, so the scale is stable and
  // comparable from day to day instead of rescaling to what's visible.
  const solarMax = Math.max(1, solarPeakW ?? 0, ...pts.map((p) => p.solarPower ?? 0)) * 1.1;
  const yForSolar = (w) => CHART_BOTTOM - (w / solarMax) * (CHART_BOTTOM - CHART_TOP);

  let banked = 0;
  const bankedPts = pts.map((p) => {
    banked += p.chargedWh ?? 0;
    return { t: p.t, wh: banked };
  });
  const bankedMax = Math.max(BANKED_SCALE_MIN_WH, banked * BANKED_SCALE_HEADROOM);
  const yForBanked = (wh) => CHART_BOTTOM - (wh / bankedMax) * (CHART_BOTTOM - CHART_TOP);

  const solarPts = pts.filter((p) => p.solarPower !== undefined);
  const solarLine = solarPts.map((p) => `${xFor(p.t).toFixed(1)},${yForSolar(p.solarPower).toFixed(1)}`).join(" ");
  const bankedLine = bankedPts.map((p) => `${xFor(p.t).toFixed(1)},${yForBanked(p.wh).toFixed(1)}`).join(" ");

  const lastSolar = solarPts[solarPts.length - 1];
  const lastBanked = bankedPts[bankedPts.length - 1];
  const [solarLabelY, bankedLabelY] = separateLabelYs(
    lastSolar ? yForSolar(lastSolar.solarPower) : undefined,
    lastBanked ? yForBanked(lastBanked.wh) : undefined,
  );

  const growing = nowMs !== undefined && chart.end >= nowMs - 60_000;
  const sunOverlay = buildSunOverlaySvg(t0, t1, xFor, position);
  const solarArea = solarLine
    ? `<polygon points="${solarLine} ${xFor(lastSolar.t).toFixed(1)},${CHART_BOTTOM} ${xFor(solarPts[0].t).toFixed(1)},${CHART_BOTTOM}" fill="url(#solarChartGrad)" />`
    : "";

  return `
    <svg viewBox="0 0 600 180">
      <defs>
        <linearGradient id="solarChartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--solar)" stop-opacity="0.22" />
          <stop offset="100%" stop-color="var(--solar)" stop-opacity="0" />
        </linearGradient>
      </defs>
      <line class="chart-grid-line" x1="${CHART_LEFT}" y1="${CHART_TOP}" x2="${CHART_RIGHT}" y2="${CHART_TOP}" />
      <text class="chart-axis-label" x="34" y="${CHART_TOP + 3}" text-anchor="end">${Math.round(solarMax)}W</text>
      <text class="chart-axis-label chart-axis-banked" x="${CHART_RIGHT}" y="${CHART_TOP - 2}" text-anchor="end">${energyLabel(bankedMax)}</text>
      <line class="chart-baseline" x1="${CHART_LEFT}" y1="${CHART_BOTTOM}" x2="${CHART_RIGHT}" y2="${CHART_BOTTOM}" />
      <text class="chart-axis-label" x="34" y="${CHART_BOTTOM + 3}" text-anchor="end">0</text>
      ${sunOverlay}
      ${solarArea}
      ${solarLine ? `<polyline points="${solarLine}" fill="none" stroke="var(--solar)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />` : ""}
      ${lastSolar ? `<circle cx="${xFor(lastSolar.t).toFixed(1)}" cy="${yForSolar(lastSolar.solarPower).toFixed(1)}" r="4" fill="var(--solar)" /><text class="chart-endlabel" x="${(xFor(lastSolar.t) + 6).toFixed(1)}" y="${solarLabelY.toFixed(1)}" fill="var(--solar)">${Math.round(lastSolar.solarPower)}W</text>` : ""}
      <polyline points="${bankedLine}" fill="none" stroke="var(--battery)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx="${xFor(lastBanked.t).toFixed(1)}" cy="${yForBanked(lastBanked.wh).toFixed(1)}" r="4" fill="var(--battery)" /><text class="chart-endlabel" x="${(xFor(lastBanked.t) + 6).toFixed(1)}" y="${bankedLabelY.toFixed(1)}" fill="var(--battery)">${energyLabel(lastBanked.wh)}</text>
      <text class="chart-axis-label" x="${CHART_LEFT}" y="170" text-anchor="start">${clockLabel(chart.start)}</text>
      <text class="chart-axis-label" x="${CHART_RIGHT}" y="170" text-anchor="end">${growing ? "now" : clockLabel(chart.end)}</text>
    </svg>
  `;
}

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function compassLabel(deg) {
  if (deg === undefined) return "—";
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return COMPASS_POINTS[idx];
}

/**
 * Maps latency in ms to Pingd's absolute green -> amber -> red color scale
 * (#4caf50 <= 40ms, #ffc107 at 120ms, #f44336 >= 250ms).
 */
export function latencyColor(ms) {
  const lerpHex = (a, b, t) => {
    const c = Math.max(0, Math.min(1, t));
    const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
    const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
    const hex = pa.map((v, i) => Math.round(v + (pb[i] - v) * c).toString(16).padStart(2, "0")).join("");
    return `#${hex}`;
  };
  if (ms <= 40) return "#4caf50";
  if (ms <= 120) return lerpHex("#4caf50", "#ffc107", (ms - 40) / 80);
  if (ms <= 250) return lerpHex("#ffc107", "#f44336", (ms - 120) / 130);
  return "#f44336";
}

const CONN_GAP_MS = 150_000;

/**
 * Pingd-style ping success sparkline: blue -> violet -> pink horizontal
 * gradient sweep with subtle shaded bands across missing/offline gaps.
 */
export function buildPingSuccessSvg(history, gradientId = "connSuccessSweep", { shadeGaps = true } = {}) {
  const pts = history.filter((s) => s.successPct !== undefined).slice(-96);
  if (pts.length < 2) return undefined;

  const w = 240;
  const h = 44;
  const t0 = pts[0].t;
  const span = Math.max(pts[pts.length - 1].t - t0, 1);
  const xOf = (t) => ((t - t0) / span) * w;
  const yOf = (pct) => h - 4 - (Math.max(0, Math.min(100, pct)) / 100) * (h - 8);

  const segments = [];
  const gaps = [];
  let cur = [`${xOf(pts[0].t).toFixed(1)},${yOf(pts[0].successPct).toFixed(1)}`];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const p = pts[i];
    if (shadeGaps && p.t - prev.t > CONN_GAP_MS) {
      if (cur.length >= 2) segments.push(cur.join(" "));
      const gx = xOf(prev.t);
      const gw = Math.max(2, xOf(p.t) - gx);
      gaps.push(`<rect x="${gx.toFixed(1)}" y="2" width="${gw.toFixed(1)}" height="${h - 4}" fill="rgba(148,163,184,0.14)" />`);
      cur = [];
    }
    cur.push(`${xOf(p.t).toFixed(1)},${yOf(pts[i].successPct).toFixed(1)}`);
  }
  if (cur.length >= 2) segments.push(cur.join(" "));

  const last = pts[pts.length - 1];
  const polylines = segments
    .map((points) => `<polyline points="${points}" fill="none" stroke="url(#${gradientId})" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />`)
    .join("");

  return `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#3b82f6" />
          <stop offset="50%" stop-color="#8b5cf6" />
          <stop offset="100%" stop-color="#ec4899" />
        </linearGradient>
      </defs>
      ${gaps.join("")}
      ${polylines}
      <circle cx="${xOf(last.t).toFixed(1)}" cy="${yOf(last.successPct).toFixed(1)}" r="2.5" fill="#ec4899" />
    </svg>
  `;
}

/**
 * Pingd-style threshold-colored latency chart with min/avg/max summary and
 * Y-axis scale.
 */
export function buildLatencyChart(history, { shadeGaps = true } = {}) {
  const pts = history.filter((s) => s.avgRttMs !== undefined).slice(-96);
  if (pts.length < 2) return undefined;

  const rtts = pts.map((p) => p.avgRttMs);
  const minMs = Math.min(...rtts);
  const maxMs = Math.max(...rtts);
  const avgMs = rtts.reduce((a, b) => a + b, 0) / rtts.length;
  const scaleMax = Math.max(maxMs * 1.15, 20);

  const w = 240;
  const h = 44;
  const t0 = pts[0].t;
  const span = Math.max(pts[pts.length - 1].t - t0, 1);
  const xOf = (t) => ((t - t0) / span) * w;
  const yOf = (ms) => h - 4 - (ms / scaleMax) * (h - 8);

  const pieces = [];
  const gaps = [];
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    if (shadeGaps && p1.t - p0.t > CONN_GAP_MS) {
      const gx = xOf(p0.t);
      const gw = Math.max(2, xOf(p1.t) - gx);
      gaps.push(`<rect x="${gx.toFixed(1)}" y="2" width="${gw.toFixed(1)}" height="${h - 4}" fill="rgba(148,163,184,0.14)" />`);
      continue;
    }
    const color = latencyColor((p0.avgRttMs + p1.avgRttMs) / 2);
    pieces.push(
      `<line x1="${xOf(p0.t).toFixed(1)}" y1="${yOf(p0.avgRttMs).toFixed(1)}" x2="${xOf(p1.t).toFixed(1)}" y2="${yOf(p1.avgRttMs).toFixed(1)}" stroke="${color}" stroke-width="1.8" stroke-linecap="round" />`,
    );
  }

  const last = pts[pts.length - 1];
  const svg = `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <line x1="0" y1="4" x2="${w}" y2="4" stroke="rgba(255,255,255,0.06)" stroke-dasharray="2 3" stroke-width="1" />
      <text x="2" y="11" fill="var(--ink-mute)" font-family="'IBM Plex Mono', monospace" font-size="8">${Math.round(scaleMax)}ms</text>
      ${gaps.join("")}
      ${pieces.join("")}
      <circle cx="${xOf(last.t).toFixed(1)}" cy="${yOf(last.avgRttMs).toFixed(1)}" r="2.5" fill="${latencyColor(last.avgRttMs)}" />
    </svg>
  `;
  return { svg, minMs, avgMs, maxMs };
}

/** Splits ping targets into WAN (external) latency vs local gateway latency. */
export function summarizeConnectivityTargets(targets = {}) {
  const entries = Object.entries(targets);
  const wanRtts = entries
    .filter(([name, t]) => name !== "gateway" && t.success !== false && t.rttMs !== undefined)
    .map(([, t]) => t.rttMs);
  const wanRttMs = wanRtts.length > 0 ? wanRtts.reduce((a, b) => a + b, 0) / wanRtts.length : undefined;
  const gw = targets.gateway;
  const gatewaySuccess = gw?.success;
  const gatewayRttMs = gatewaySuccess === false ? undefined : gw?.rttMs;
  return {
    wanRttMs,
    gatewayRttMs,
    gatewaySuccess,
  };
}

function wifiSignalBarsHtml(dbm) {
  if (dbm === undefined || !Number.isFinite(dbm)) return "";
  const bars = dbm >= -60 ? 4 : dbm >= -70 ? 3 : dbm >= -80 ? 2 : 1;
  const quality = bars === 4 ? "good" : bars >= 2 ? "warn" : "crit";
  const rects = [1, 2, 3, 4]
    .map((n) => `<i class="${n <= bars ? "on" : ""}" style="height:${n * 3}px"></i>`)
    .join("");
  return `<span class="conn-sig ${quality}" title="WiFi signal: ${Math.round(dbm)} dBm"><span class="conn-sig-bars">${rects}</span>${Math.round(dbm)} dBm</span>`;
}

/**
 * Formats the WiFi AP / SSID row for private (tailnet/local) views, omitting
 * private infrastructure links on the public snapshot.
 */
export function connectivityWifiHtml(connectivity, { wifiUrl, isPublic = false } = {}) {
  if (isPublic) return "";
  const rawSsid = connectivity?.ssid ?? connectivity?.wifiSsid;
  const ssid = typeof rawSsid === "string" && rawSsid.trim() ? rawSsid.trim() : undefined;
  const label = ssid ? escapeHtml(ssid) : "WiFi";
  const link = wifiUrl
    ? `<a class="conn-wifi-pill" href="${escapeHtml(wifiUrl)}" target="_blank" rel="noopener noreferrer" title="${ssid ? `Connected AP: ${escapeHtml(ssid)} — manage WiFi in Cockpit` : "Manage WiFi in Cockpit"}">${label} ↗</a>`
    : `<span class="conn-wifi-label">${label}</span>`;
  const sig = wifiSignalBarsHtml(connectivity?.signalDbm);
  const ap = connectivity?.apClients !== undefined
    ? `<span class="conn-ap-pill" title="Clients connected to TheFlea's hotspot">${connectivity.apClients} on hotspot</span>`
    : "";
  return `<span class="conn-wifi-group">${link}${sig}${ap}</span>`;
}

function formatDataMb(mb) {
  if (mb === undefined || !Number.isFinite(mb)) return "—";
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

const OUTAGE_CAUSE_LABELS = {
  OBSTRUCTED: "obstruction",
  NO_DOWNLINK: "no downlink",
  NO_PINGS: "no pings",
  SKY_SEARCH: "sky search",
  BOOTING: "booting",
  STOWED: "stowed",
};

/**
 * Formats the 15-minute Starlink dropout summary line, returning "" when
 * outages15mCount is unknown (undefined).
 */
export function formatStarlinkOutages15m(starlink) {
  const count = starlink?.outages15mCount;
  if (count === undefined || !Number.isFinite(count)) return "";
  if (count === 0) return "No dropouts / 15 min";

  const s = starlink.outages15mS;
  const secPart = s !== undefined && Number.isFinite(s)
    ? ` · ${s < 10 ? s.toFixed(1) : Math.round(s)}s offline`
    : "";
  let causePart = "";
  const byCause = starlink.outages15mByCause;
  if (byCause && typeof byCause === "object") {
    let topCause;
    let topSec = -1;
    for (const [cause, entry] of Object.entries(byCause)) {
      if (entry && typeof entry.s === "number" && entry.s > topSec) {
        topSec = entry.s;
        topCause = cause;
      }
    }
    if (topCause) {
      const label = OUTAGE_CAUSE_LABELS[topCause] ?? topCause.toLowerCase().replace(/_/g, " ");
      causePart = ` (${escapeHtml(label)})`;
    }
  }
  return `${count} dropout${count === 1 ? "" : "s"}${secPart} / 15 min${causePart}`;
}

/**
 * Renders the Starlink dish telemetry block inside the Connectivity card.
 */
export function starlinkSectionHtml(starlink, flows) {
  const powerW = flows?.starlinkW;
  const hasStarlink = starlink && (
    starlink.state1m !== undefined ||
    starlink.state !== undefined ||
    starlink.available !== undefined ||
    starlink.latencyMs1m !== undefined ||
    starlink.latencyMs !== undefined ||
    starlink.pingDropPct1m !== undefined ||
    starlink.outages15mCount !== undefined ||
    starlink.history?.length > 0
  );
  if (!hasStarlink && !(powerW !== undefined && powerW > 0)) return "";

  const isOffline = starlink?.available === false;
  const state = starlink?.state1m ?? starlink?.state;
  const stateCls = isOffline
    ? "crit"
    : !state
      ? "good"
      : state === "CONNECTED"
        ? "good"
        : "warn";
  const stateLabel = isOffline ? "OFFLINE" : (state ?? "ONLINE");
  const watts = !isOffline && powerW !== undefined && powerW > 0 ? ` · ${Math.round(powerW)}W` : "";

  if (isOffline) {
    return `
      <div class="conn-starlink">
        <div class="conn-starlink-head">
          <span class="status-pill crit"><span class="dot"></span>Starlink · OFFLINE</span>
        </div>
      </div>
    `;
  }

  const warnings = [];
  if (starlink?.heating) warnings.push(`<span class="status-pill warn"><span class="dot"></span>HEATING</span>`);
  if (starlink?.updateRebootReady) warnings.push(`<span class="status-pill warn"><span class="dot"></span>REBOOT READY</span>`);
  if (starlink?.currentlyObstructed) warnings.push(`<span class="status-pill warn"><span class="dot"></span>OBSTRUCTED</span>`);
  if (Array.isArray(starlink?.alerts)) {
    for (const alert of starlink.alerts) {
      if (alert === "is_heating") continue;
      warnings.push(`<span class="status-pill warn"><span class="dot"></span>${escapeHtml(alert)}</span>`);
    }
  }

  const history = starlink?.history ?? [];
  const dropSvg = buildPingSuccessSvg(
    history.map((s) => ({ t: s.t, successPct: s.pingDropPct !== undefined ? Math.max(0, 100 - s.pingDropPct) : undefined })),
    "starlinkSuccessSweep",
    { shadeGaps: false },
  );
  const latChart = buildLatencyChart(
    history.map((s) => ({ t: s.t, avgRttMs: s.latencyMs })),
    { shadeGaps: false },
  );

  const dropPct = starlink?.pingDropPct1m ?? starlink?.pingDropPct;
  const usingDrop1m = starlink?.pingDropPct1m !== undefined;
  const dropDecimals = dropPct !== undefined && dropPct > 0 && dropPct < 1 ? 1 : 0;
  const dishOkLabel = dropPct !== undefined ? `${Math.max(0, 100 - dropPct).toFixed(dropDecimals)}%` : "—";
  const dropSub = dropPct !== undefined ? `${dropPct.toFixed(dropDecimals)}% drop${usingDrop1m ? " (1m)" : ""}` : "";

  const latMs = starlink?.latencyMs1m ?? starlink?.latencyMs;
  const usingLat1m = starlink?.latencyMs1m !== undefined;
  const dishLatLabel = latMs !== undefined ? `${Math.round(latMs)}ms` : "—";
  const dishRange = latChart ? `${Math.round(latChart.minMs)}–${Math.round(latChart.maxMs)}ms` : "";
  const latSub = [usingLat1m ? "1m avg" : "", dishRange].filter(Boolean).join(" · ");

  const fmtMbps = (v) => (v === undefined ? "—" : v < 10 ? v.toFixed(1) : v.toFixed(0));
  const metrics = [];
  if (starlink?.downlinkMbps !== undefined || starlink?.uplinkMbps !== undefined) {
    metrics.push(`↓${fmtMbps(starlink.downlinkMbps)} / ↑${fmtMbps(starlink.uplinkMbps)} Mbps`);
  }
  if (starlink?.obstructedPct !== undefined) {
    metrics.push(`obs ${starlink.obstructedPct.toFixed(1)}%`);
  }
  if (starlink?.downloadTodayMb !== undefined || starlink?.uploadTodayMb !== undefined) {
    metrics.push(`today ↓${formatDataMb(starlink.downloadTodayMb)} / ↑${formatDataMb(starlink.uploadTodayMb)}`);
  }
  const outagesLine = formatStarlinkOutages15m(starlink);

  const chartsHtml = (dropSvg || latChart || latMs !== undefined || dropPct !== undefined)
    ? `
      <div class="conn-charts">
        <div class="conn-mini-card">
          <div class="conn-mini-head">
            <span class="conn-mini-title">Dish Link</span>
            <span class="conn-mini-val">${dishOkLabel}</span>
          </div>
          ${dropSub ? `<div class="conn-mini-sub">${dropSub}</div>` : ""}
          ${dropSvg ?? ""}
        </div>
        <div class="conn-mini-card">
          <div class="conn-mini-head">
            <span class="conn-mini-title">Dish RTT</span>
            <span class="conn-mini-val">${dishLatLabel}</span>
          </div>
          ${latSub ? `<div class="conn-mini-sub">${latSub}</div>` : ""}
          ${latChart?.svg ?? ""}
        </div>
      </div>
    `
    : "";

  return `
    <div class="conn-starlink">
      <div class="conn-starlink-head">
        <span class="status-pill ${stateCls}"><span class="dot"></span>Starlink · ${escapeHtml(stateLabel)}${watts}</span>
        ${warnings.join("")}
      </div>
      ${chartsHtml}
      ${metrics.length > 0 ? `<div class="conn-starlink-stats mono">${metrics.join(" · ")}</div>` : ""}
      ${outagesLine ? `<div class="conn-starlink-stats mono">${outagesLine}</div>` : ""}
    </div>
  `;
}

/**
 * Google's documented cross-platform Maps URL
 * (https://developers.google.com/maps/documentation/urls/get-started#search-action).
 */
export function googleMapsUrl(latitude, longitude) {
  if (latitude === undefined || longitude === undefined) return undefined;
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", `${latitude},${longitude}`);
  return url.toString();
}

/** "charge" for positive battery current, "draw" for negative, else undefined. */
export function currentDirection(current) {
  if (current === undefined || Number.isNaN(current) || current === 0) return undefined;
  return current > 0 ? "charge" : "draw";
}

/**
 * Display tone for a Victron charge state (victron_ble's OperationMode
 * names, as published by victron-ble-monitor.py). Unrecognized states fall
 * back to "neutral" rather than going uncolored.
 */
const CHARGE_STATE_TONES = {
  BULK: "bulk",
  ABSORPTION: "absorption",
  REPEATED_ABSORPTION: "absorption",
  EQUALIZE_MANUAL: "absorption",
  RECONDITION: "absorption",
  FLOAT: "float",
  STORAGE: "storage",
  FAULT: "fault",
  OFF: "off",
  LOW_POWER: "off",
  NOT_AVAILABLE: "off",
};

export function chargeStateTone(state) {
  if (state === undefined || state === null) return undefined;
  return CHARGE_STATE_TONES[String(state).toUpperCase()] ?? "neutral";
}

/** Icon per WMO weather-code group (see src/weather.ts for the full code list). */
export function weatherIcon(code) {
  if (code === undefined || code === null) return "";
  if (code === 0 || code === 1) return "☀️";
  if (code === 2) return "⛅";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 51 && code <= 57) return "🌦️";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "🌧️";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "🌨️";
  if (code >= 95 && code <= 99) return "⛈️";
  return "";
}

export function forecastDayLabel(isoDate, index) {
  if (index === 0) return "Today";
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short" });
}

const GRADIENT_SEGMENT_DEG = 3;
// Each segment overlaps the next slightly so anti-aliasing doesn't leave
// hairline seams between them.
const GRADIENT_SEGMENT_OVERLAP_DEG = 0.6;

/**
 * A ring arc starting at 12 o'clock and sweeping `extentDeg` (clockwise
 * when positive), drawn as short segments so its color can follow the
 * curve -- SVG gradients only run in straight lines. The full gradient
 * runs along the visible arc, from `start` at 12 o'clock to `end` at the
 * tip, whatever the fill.
 */
export function gradientArcSvg({ cx, cy, r, strokeWidth, extentDeg, start, end }) {
  if (!extentDeg) return "";
  const sign = Math.sign(extentDeg);
  const total = Math.min(Math.abs(extentDeg), 359.9);
  const mix = createMixer(start, end);
  const colorAt = (deg) => mix(deg / total);
  const segments = [];
  for (let from = 0; from < total; from += GRADIENT_SEGMENT_DEG) {
    const to = Math.min(total, from + GRADIENT_SEGMENT_DEG + GRADIENT_SEGMENT_OVERLAP_DEG);
    const a = polarPointFromTop(cx, cy, r, sign * from);
    const b = polarPointFromTop(cx, cy, r, sign * to);
    segments.push(
      `<path d="M ${a.x.toFixed(3)} ${a.y.toFixed(3)} A ${r} ${r} 0 0 ${sign > 0 ? 1 : 0} ${b.x.toFixed(3)} ${b.y.toFixed(3)}" stroke="${colorAt((from + to) / 2)}" />`,
    );
  }
  const capR = strokeWidth / 2;
  const head = polarPointFromTop(cx, cy, r, 0);
  const tip = polarPointFromTop(cx, cy, r, sign * total);
  return `<g fill="none" stroke-width="${strokeWidth}" stroke-linecap="butt">${segments.join("")}</g>`
    + `<circle cx="${head.x.toFixed(3)}" cy="${head.y.toFixed(3)}" r="${capR}" fill="${colorAt(0)}" />`
    + `<circle cx="${tip.x.toFixed(3)}" cy="${tip.y.toFixed(3)}" r="${capR}" fill="${colorAt(total)}" />`;
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/**
 * Exponential ease of a displayed value toward its target: after `dtMs`,
 * the remaining gap shrinks by e^(-dt/tau). Snaps when either end is
 * missing, so a value appearing or disappearing isn't animated.
 */
export function easeToward(shown, target, dtMs, tauMs) {
  if (shown === undefined || target === undefined) return target;
  return shown + (target - shown) * (1 - Math.exp(-dtMs / tauMs));
}

/** easeToward for compass headings: turns the short way and stays in 0..360. */
export function easeAngleToward(shown, target, dtMs, tauMs) {
  if (shown === undefined || target === undefined) return target;
  const delta = ((target - shown + 540) % 360) - 180;
  const next = shown + delta * (1 - Math.exp(-dtMs / tauMs));
  return ((next % 360) + 360) % 360;
}

/**
 * Padlock icon for the header: closed when the page is talking to the
 * tailnet address (full data), open on the public one (approximate position).
 */
export function lockIconSvg(locked) {
  const shackle = locked ? "M5 7V5a3 3 0 0 1 6 0v2" : "M5 7V5a3 3 0 0 1 5.6-1.5";
  return `<svg class="net-lock-icon" viewBox="0 0 16 16" aria-hidden="true" data-lock="${locked ? "closed" : "open"}">`
    + `<path d="${shackle}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />`
    + `<rect x="3" y="7" width="10" height="7.5" rx="1.6" fill="currentColor" />`
    + `<circle cx="8" cy="10.6" r="1.1" fill="var(--surface)" />`
    + `</svg>`;
}

const ICON_PATHS = {
  voltage: "M13 2 4 14h7l-1 8 9-12h-7z",
  current: "M3 12h4l3-7 4 14 3-7h4",
  power: "M12 2v10M5.6 6.6a8 8 0 1 0 12.8 0",
  soc: "M3 7h15v10H3zM21 10v4M6 10v4M9 10v4",
  state: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  time: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  consumed: "M3 7h15v10H3zM21 10v4M7 12h7",
  yield: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  load: "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4",
};

function iconSvg(name) {
  return `<svg class="dc-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[name]}" /></svg>`;
}

/**
 * The BMV reports 14400 min (exactly 10 days) while it isn't discharging;
 * treated as its cap, shown as infinity like VictronConnect does.
 */
const REMAINING_MINS_CAP = 14400;

function formatRemaining(mins) {
  if (mins >= REMAINING_MINS_CAP) return { text: "∞" };
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return { text: h > 0 ? `${h}h ${m}m` : `${m}m` };
}

function formatEnergy(wh) {
  return wh >= 1000 ? { text: (wh / 1000).toFixed(2), unit: "kWh" } : { text: String(Math.round(wh)), unit: "Wh" };
}

/** "SWITCHED_OFF_REGISTER" -> "Switched off register". */
function humanize(text) {
  const words = String(text).replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatReading(metric, raw) {
  const n = raw === "" ? Number.NaN : Number(raw);
  if (!Number.isFinite(n)) return { text: humanize(raw) };
  if (metric === "remaining_mins") return formatRemaining(n);
  if (/yield/.test(metric)) return formatEnergy(n);
  if (metric === "consumed_ah") return { text: n.toFixed(1), unit: "Ah" };
  if (metric === "soc") return { text: n.toFixed(1), unit: "%" };
  if (/power/.test(metric)) return { text: n.toFixed(0), unit: "W" };
  if (/voltage/.test(metric)) return { text: n.toFixed(2), unit: "V" };
  if (/current|load/.test(metric)) return { text: n.toFixed(2), unit: "A" };
  return { text: String(raw) };
}

/**
 * The readings shown as tiles, in display order; a device shows the ones it
 * sends. Everything else it sends goes behind the expand arrow.
 */
const TILE_METRICS = [
  ["battery_voltage", "Battery voltage", "voltage"],
  ["voltage", "Battery voltage", "voltage"],
  ["input_voltage", "Input voltage", "voltage"],
  ["output_voltage1", "Voltage", "voltage"],
  ["current", "Current", "current"],
  ["output_current1", "Current", "current"],
  ["solar_power", "Power", "power"],
  ["soc", "State of charge", "soc"],
  ["charge_state", "State", "state"],
  ["remaining_mins", "Remaining time", "time"],
  ["consumed_ah", "Consumed", "consumed"],
  ["yield_today", "Yield today", "yield"],
  ["battery_charging_current", "Current", "current"],
  ["external_device_load", "Load current", "load"],
];
const TILE_METRIC_NAMES = new Set(TILE_METRICS.map(([metric]) => metric));

/**
 * Product photo by what the device reports, since each kind of reading set
 * belongs to exactly one of Gomtuu's devices.
 */
function devicePhoto(metrics) {
  if ("soc" in metrics) return "bmv-712";
  if ("solar_power" in metrics) return "smartsolar-mppt";
  if ("off_reason" in metrics || "input_voltage" in metrics) return "orion-smart";
  if ("output_voltage1" in metrics) return "blue-smart-ip22";
  return undefined;
}

function readingHtml(metric, raw) {
  const { text, unit } = formatReading(metric, raw);
  const tone = metric === "charge_state" ? ` charge-state cs-${chargeStateTone(raw)}` : "";
  return `<span class="dc-value${tone}">${escapeHtml(text)}${unit ? `<span class="u">${unit}</span>` : ""}</span>`;
}

/**
 * One Victron device as a VictronConnect-style card: photo, name, model and
 * an online/offline indicator, the key readings as tiles, and everything
 * else behind an expand arrow (`open` restores the viewer's choice). An
 * offline device keeps its last values, greyed out.
 */
export function deviceCardHtml(mac, device, open) {
  const offline = device.available === false;
  const photo = devicePhoto(device.metrics);
  const indicator = device.available === undefined
    ? ""
    : offline
      ? `<span class="status-pill warn" title="No reading from this device for over 30 seconds. Showing its last values."><span class="dot"></span>offline</span>`
      : `<span class="status-pill good"><span class="dot"></span>online</span>`;

  const tiles = TILE_METRICS
    .filter(([metric]) => metric in device.metrics)
    .map(([metric, label, icon]) => {
      const data = device.metrics[metric];
      return `<div class="dc-tile" title="Changed ${formatAge(data.updatedAt)}"><span class="dc-label">${label}</span><span class="dc-reading">${iconSvg(icon)}${readingHtml(metric, data.value)}</span></div>`;
    })
    .join("");

  const rest = Object.entries(device.metrics)
    .filter(([metric]) => !TILE_METRIC_NAMES.has(metric))
    .sort(([a], [b]) => a.localeCompare(b));
  const restRows = rest
    .map(([metric, data]) => `<div class="stat-row"><span class="k">${escapeHtml(humanize(metric))}</span><span class="v">${readingHtml(metric, data.value)}<span class="age">${formatAge(data.updatedAt)}</span></span></div>`)
    .join("");

  return `
    <div class="panel device-card${offline ? " is-offline" : ""}">
      <div class="dc-photo">${photo ? `<img src="img/victron/${photo}.webp" alt="" />` : ""}</div>
      <div class="dc-id">
        <div class="dc-name">${escapeHtml(device.name ?? mac)}</div>
        ${device.model ? `<div class="dc-model">${escapeHtml(device.model)}</div>` : ""}
      </div>
      <div class="dc-indicator">${indicator}</div>
      <div class="dc-tiles">${tiles}</div>
      <button class="dc-toggle" type="button" data-mac="${escapeHtml(mac)}" aria-expanded="${open ? "true" : "false"}" aria-label="All readings"><svg class="dc-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>
      <div class="dc-more mono"${open ? "" : " hidden"}>
        ${restRows}
        <div class="stat-row"><span class="k">MAC</span><span class="v">${escapeHtml(mac)}</span></div>
      </div>
    </div>
  `;
}

/** Formats an ISO local time string (e.g. "2026-11-27T07:15") into "7:15 AM" with optional timezone suffix. */
export function formatSunTime(isoTime, tzAbbr) {
  if (!isoTime) return "—";
  const timePart = isoTime.includes("T") ? isoTime.split("T")[1] : isoTime;
  const [hStr, mStr] = timePart.split(":");
  let hours = parseInt(hStr, 10);
  const minutes = mStr ? mStr.slice(0, 2) : "00";
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const base = `${hours}:${minutes} ${ampm}`;
  return tzAbbr ? `${base} ${tzAbbr}` : base;
}

/** Converts an ISO naive local time string to absolute epoch ms using the location's UTC offset. */
export function localTimeToEpoch(localIso, utcOffsetSeconds) {
  if (!localIso) return 0;
  if (utcOffsetSeconds === undefined) return new Date(localIso).getTime();
  return Date.parse(`${localIso}Z`) - utcOffsetSeconds * 1000;
}

/** Computes daylight progress percentage and status relative to the van's absolute time. */
export function calculateSunProgress(sunriseIso, sunsetIso, utcOffsetSeconds, nowMs = Date.now()) {
  if (!sunriseIso || !sunsetIso) return null;
  const sunriseMs = localTimeToEpoch(sunriseIso, utcOffsetSeconds);
  const sunsetMs = localTimeToEpoch(sunsetIso, utcOffsetSeconds);
  const totalMs = sunsetMs - sunriseMs;
  if (totalMs <= 0) return null;
  const pct = Math.min(100, Math.max(0, ((nowMs - sunriseMs) / totalMs) * 100));
  let state;
  let note;
  if (nowMs < sunriseMs) {
    state = "before_sunrise";
    note = `before sunrise — ${formatDuration(sunriseMs - nowMs)} to go`;
  } else if (nowMs > sunsetMs) {
    state = "after_sunset";
    note = "after sunset";
  } else {
    state = "daylight";
    note = `daylight ${pct.toFixed(0)}% elapsed · ${formatDuration(sunsetMs - nowMs)} to sunset`;
  }
  return { pct, state, note, sunriseMs, sunsetMs, totalMs };
}

/** Formats epoch ms into a clock string in the specified IANA timezone with optional abbreviation. */
export function formatClockInTimezone(epochMs, timezone, tzAbbr) {
  if (epochMs === undefined) return "—";
  if (!timezone) {
    return new Date(epochMs).toLocaleTimeString();
  }
  try {
    const formatted = new Intl.DateTimeFormat([], {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      timeZone: timezone,
    }).format(new Date(epochMs));
    return tzAbbr ? `${formatted} ${tzAbbr}` : formatted;
  } catch {
    return new Date(epochMs).toLocaleTimeString();
  }
}

/**
 * Computes the Sun's azimuth and inclination (altitude above horizon)
 * in degrees for a given GPS coordinate and epoch timestamp.
 *
 * Azimuth: degrees clockwise from true North (0° = N, 90° = E, 180° = S, 270° = W).
 * Inclination: degrees above horizon (positive = above, negative = below).
 */
export function calculateSolarPosition(lat, lon, date = Date.now()) {
  if (lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const epoch = typeof date === "number" ? date : date.getTime();
  const d = (epoch - 946728000000) / 86400000; // Days since J2000.0 (2000-01-01 12:00:00 UTC)

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;

  // Mean anomaly of the Sun
  const M = ((357.5291 + 0.98560028 * d) % 360 + 360) % 360;
  const Mrad = M * DEG;

  // Equation of center
  const C = 1.9148 * Math.sin(Mrad) + 0.02 * Math.sin(2 * Mrad) + 0.0003 * Math.sin(3 * Mrad);

  // Ecliptic longitude of the Sun
  const lambda = ((280.4665 + 0.98564736 * d + C) % 360 + 360) % 360;
  const lambdaRad = lambda * DEG;

  // Obliquity of the ecliptic
  const epsilon = (23.439 - 0.0000004 * d) * DEG;

  // Declination & Right Ascension
  const sinDelta = Math.sin(epsilon) * Math.sin(lambdaRad);
  const delta = Math.asin(sinDelta);
  const cosDelta = Math.cos(delta);
  const alpha = Math.atan2(Math.cos(epsilon) * Math.sin(lambdaRad), Math.cos(lambdaRad));

  // Sidereal time & local hour angle
  const gmst = ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360;
  const lst = (gmst + lon) * DEG;
  const H = lst - alpha;

  const latRad = lat * DEG;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);

  // Solar inclination / altitude
  const sinAlt = sinLat * sinDelta + cosLat * cosDelta * Math.cos(H);
  const altitude = Math.asin(sinAlt) * RAD;

  // Solar azimuth (clockwise from true North)
  const y = -Math.sin(H);
  const x = Math.tan(delta) * cosLat - sinLat * Math.cos(H);
  let azimuth = Math.atan2(y, x) * RAD;
  if (azimuth < 0) azimuth += 360;

  return { azimuth, altitude };
}

/** Converts Celsius to Fahrenheit. */
export function celsiusToFahrenheit(c) {
  if (c === undefined || Number.isNaN(c)) return undefined;
  return (c * 9) / 5 + 32;
}

/** Formats solar azimuth and inclination for display (e.g. "sun 195° az · 26° inc"). */
export function formatSolarPosition(sun) {
  if (!sun) return "";
  const az = Math.round(sun.azimuth);
  const inc = Math.round(sun.altitude);
  return `sun ${az}° az · ${inc}° inc`;
}

/**
 * Calculates rotation degrees for a floating dial compass.
 * In a floating dial compass, the dial rotates counter to the vehicle's course
 * so that the vehicle's heading remains at the top (12 o'clock / lubber line).
 */
export function floatingDialRotation(courseDeg) {
  if (courseDeg === undefined || Number.isNaN(courseDeg)) return 0;
  return ((-courseDeg % 360) + 360) % 360;
}

/** Converts meters to feet. */
export function metersToFeet(meters) {
  if (meters === undefined || !Number.isFinite(meters)) return 0;
  return meters * 3.28084;
}

function formatAltTick(ft) {
  if (Math.abs(ft) >= 1000) {
    return `${(ft / 1000).toFixed(ft % 1000 === 0 ? 0 : 1)}k`;
  }
  return String(ft);
}

/**
 * Builds an aviation-style scrolling altitude tape SVG centered on the given
 * altitude in meters (defaults to 0 when missing).
 */
export function buildAltitudeTapeSvg(altitudeM) {
  const known = altitudeM !== undefined && Number.isFinite(altitudeM);
  const altFt = known ? Math.round(metersToFeet(altitudeM)) : 0;
  const cy = 130;
  const pxPerFt = 0.14;
  const minTick = Math.floor((altFt - 1000) / 100) * 100;
  const maxTick = Math.ceil((altFt + 1000) / 100) * 100;

  const marks = [];
  for (let ft = minTick; ft <= maxTick; ft += 100) {
    const y = cy - (ft - altFt) * pxPerFt;
    const isMajor = ft % 500 === 0;
    const isZero = ft === 0;
    const stroke = isZero ? "rgba(77,208,225,0.65)" : isMajor ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.18)";
    marks.push(
      `<line x1="0" y1="${y.toFixed(1)}" x2="${isMajor ? 7 : 4}" y2="${y.toFixed(1)}" stroke="${stroke}" stroke-width="${isZero ? 1.5 : 1}" />`,
    );
    if (isMajor) {
      const fill = isZero ? "var(--position)" : "var(--ink-mute)";
      marks.push(
        `<text x="9" y="${y.toFixed(1)}" dominant-baseline="central" fill="${fill}" font-family="'IBM Plex Mono', monospace" font-size="7.5" font-weight="${isZero ? "600" : "500"}">${formatAltTick(ft)}</text>`,
      );
    }
  }

  const label = known ? String(altFt) : "—";
  const ariaLabel = known ? `Altitude ${altFt} ft` : "Altitude unknown";
  const fontSize = known && Math.abs(altFt) >= 10000 ? "8.5" : "9.5";
  return `
    <svg class="wx-alt-svg" viewBox="0 0 44 260" preserveAspectRatio="xMidYMid slice" aria-label="${ariaLabel}">
      ${marks.join("")}
      <polygon points="4,130 9,118 43,118 43,142 9,142" fill="#0d1117" stroke="var(--position)" stroke-width="1.2" />
      <text x="26" y="126" text-anchor="middle" dominant-baseline="central" fill="var(--ink)" font-family="'IBM Plex Mono', monospace" font-size="${fontSize}" font-weight="700">${label}</text>
      <text x="26" y="137" text-anchor="middle" dominant-baseline="central" fill="var(--ink-mute)" font-family="'IBM Plex Mono', monospace" font-size="7" font-weight="500">ft</text>
    </svg>
  `;
}

/**
 * Formats the location header HTML for the Location card, hyperlinking to
 * Google Maps when GPS coordinates are available.
 */
export function locationLinkHtml(locationInfo, position) {
  if (!locationInfo?.label) return "";
  const mapUrl = googleMapsUrl(position?.latitude, position?.longitude);
  const mapTitle = position?.coarse ? "Approximate location (about 11 km). Open in Google Maps" : "Open in Google Maps";
  const locContent = mapUrl
    ? `<a class="wx-location-link" href="${mapUrl}" target="_blank" rel="noopener noreferrer" title="${mapTitle}">${escapeHtml(locationInfo.label)} ↗</a>`
    : escapeHtml(locationInfo.label);
  return `<div class="wx-location">${locContent}</div>`;
}

const KPH_TO_MPH = 0.621371;
const MPS_TO_KPH = 3.6;
/** Minimum ground speed (m/s, ~3.4 mph) before showing driving effective wind. */
const DRIVING_SPEED_MIN_MPS = 1.5;

/**
 * Computes effective driving airspeed, headwind (+ = headwind, - = tailwind),
 * and crosswind in mph from either a true ambient wind source (NWS / Open-Meteo)
 * or an apparent-wind onboard sensor. Returns undefined when parked or missing inputs.
 */
export function computeEffectiveWind(weather, speedMps, courseDeg) {
  if (!weather || weather.windSpeedKph === undefined || weather.windDirectionDeg === undefined) {
    return undefined;
  }
  if (speedMps === undefined || !Number.isFinite(speedMps) || speedMps < DRIVING_SPEED_MIN_MPS) {
    return undefined;
  }

  const vehKph = speedMps * MPS_TO_KPH;
  const mode = weather.windMode ?? "true";

  let headwindKph;
  let crosswindKph;
  let airspeedKph;
  let airspeedDirectionDeg;

  if (mode === "apparent") {
    const relRad = (weather.windDirectionDeg * Math.PI) / 180;
    const apparentHeadKph = weather.windSpeedKph * Math.cos(relRad);
    crosswindKph = weather.windSpeedKph * Math.sin(relRad);
    airspeedKph = weather.windSpeedKph;
    headwindKph = apparentHeadKph - vehKph;
    if (courseDeg !== undefined && Number.isFinite(courseDeg)) {
      airspeedDirectionDeg = (((courseDeg + weather.windDirectionDeg) % 360) + 360) % 360;
    }
  } else {
    if (courseDeg === undefined || !Number.isFinite(courseDeg)) return undefined;
    const deltaRad = ((weather.windDirectionDeg - courseDeg) * Math.PI) / 180;
    headwindKph = weather.windSpeedKph * Math.cos(deltaRad);
    crosswindKph = weather.windSpeedKph * Math.sin(deltaRad);
    airspeedKph = Math.hypot(vehKph + headwindKph, crosswindKph);
    const relAngleDeg = (Math.atan2(crosswindKph, vehKph + headwindKph) * 180) / Math.PI;
    airspeedDirectionDeg = (((courseDeg + relAngleDeg) % 360) + 360) % 360;
  }

  return {
    airspeedMph: airspeedKph * KPH_TO_MPH,
    airspeedDirectionDeg,
    headwindMph: headwindKph * KPH_TO_MPH,
    crosswindMph: crosswindKph * KPH_TO_MPH,
  };
}

/**
 * Formats the live driving effective-wind line (airspeed, direction, headwind/tailwind,
 * and crosswind when >= 3 mph). Returns empty string when parked or unavailable.
 */
export function effectiveWindHtml(weather, speedMps, courseDeg) {
  const eff = computeEffectiveWind(weather, speedMps, courseDeg);
  if (!eff) return "";
  const dirLabel =
    eff.airspeedDirectionDeg !== undefined
      ? `, ${String(Math.round(eff.airspeedDirectionDeg) % 360).padStart(3, "0")}°`
      : "";
  const headRounded = Math.round(eff.headwindMph);
  const headLabel =
    headRounded > 0 ? `+${headRounded} headwind` : headRounded < 0 ? `${Math.abs(headRounded)} tailwind` : "0 headwind";
  const crossAbs = Math.round(Math.abs(eff.crosswindMph));
  const crossLabel = crossAbs >= 3 ? ` · ${crossAbs} xwind` : "";
  return `Airspeed <span class="v">${Math.round(eff.airspeedMph)}</span> mph${dirLabel} · ${headLabel}${crossLabel}`;
}


