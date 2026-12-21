import {
  fmt,
  fmtSigned,
  formatAge,
  formatDuration,
  formatClock,
  polarPointFromTop,
  buildChartSvg,
  compassLabel,
  buildPingSuccessSvg,
  buildLatencyChart,
  summarizeConnectivityTargets,
  connectivityWifiHtml,
  starlinkSectionHtml,
  currentDirection,
  weatherIcon,
  forecastDayLabel,
  gradientArcSvg,
  easeToward,
  easeAngleToward,
  lockIconSvg,
  deviceCardHtml,
  formatSunTime,
  calculateSunProgress,
  formatClockInTimezone,
  calculateSolarPosition,
  formatSolarPosition,
  celsiusToFahrenheit,
  floatingDialRotation,
  buildAltitudeTapeSvg,
  metersToFeet,
  locationLinkHtml,
  effectiveWindHtml,
  escapeHtml,
} from "./render.js";
import { resolveLocation } from "./location.js";
import { loadCachedSnapshot, saveCachedSnapshot } from "./snapshotCache.js";
import { gradientPair } from "./color.js";

/**
 * Shared concentric-ring dial geometry for the Battery gauge: power (outer) /
 * SOC (middle) / produced (inner), all centered on the same point; the
 * Charge and Draw gauges use the same radii (see FLOW_RINGS). Radii/stroke-widths are chosen
 * for even breathing room between all three rings at the current viewBox
 * size -- see public/index.html's <svg viewBox="0 0 128 128"> for the
 * matching static markup (track circles and the empty ring groups that
 * gradientArcSvg fills).
 */
const DIAL_CENTER = 64;
const SOC_RING_RADIUS = 47;
const SOC_RING_STROKE = 7;
const INNER_RING_RADIUS = 35;
const INNER_RING_STROKE = 6;
const BATTERY_POWER_STROKE = 7;

/**
 * Gradient endpoints for each ring, derived from the theme's base colors
 * in style.css (see public/color.js gradientPair). Read once: the CSS
 * variables don't change at runtime.
 */
let ringGradients;
function getRingGradients() {
  if (!ringGradients) {
    const css = getComputedStyle(document.documentElement);
    const pairFor = (name) => {
      const value = css.getPropertyValue(name).trim();
      return /^#[0-9a-f]{6}$/i.test(value) ? gradientPair(value) : { start: value, end: value };
    };
    ringGradients = {
      charge: pairFor("--good"),
      draw: pairFor("--crit"),
      soc: pairFor("--battery"),
      produced: pairFor("--produced"),
      solarW: pairFor("--solar"),
      alternatorW: pairFor("--alternator"),
      shoreW: pairFor("--shore"),
      starlinkW: pairFor("--connectivity"),
      loadW: pairFor("--audio"),
      ghostW: pairFor("--ghost"),
    };
  }
  return ringGradients;
}

/**
 * Battery power ring scale: +-BATTERY_POWER_FULL_SCALE_W maps to a full 360
 * degree fill. Scott's observed real-world peaks are ~30 A on both draw and
 * charge, about 400 W at 13.3 V -- a starting point to tune, not a spec.
 */
const BATTERY_POWER_FULL_SCALE_W = 400;
const BATTERY_POWER_RADIUS = 58;

/**
 * Battery pack nominal capacity, used to convert the BMV-712's hardware
 * consumed_ah reading into the SOC ring's "Ah remaining" center readout.
 * A named, tunable constant like BATTERY_POWER_FULL_SCALE_W above -- this is
 * Scott's stated assumption for his system, not a value read off the
 * device itself (the BMV-712 has its own internally configured capacity
 * setting, which this may not exactly match -- see renderPowerGauge).
 */
const BATTERY_CAPACITY_AH = 200;
/** Two Battle Born 12 V LiFePO4 batteries: Ah remaining becomes Wh at this nominal voltage, not the live one, which sags under load. */
const BATTERY_NOMINAL_V = 12.8;

/** Full scale of the Battery gauge's inner ring: energy produced by all charge sources today. */
const PRODUCED_FULL_SCALE_WH = 1000;

/**
 * Charge and Draw gauge rings, outer to inner, each full at its device's
 * rated maximum at ~14.4 V (Starlink Mini's typical maximum; the ghost
 * load's scale was picked from a day's history). Rings aren't comparable
 * with each other by eye: the watts are in each key entry's tooltip.
 */
const FLOW_RINGS = [
  { key: "solarW", label: "Solar", group: "chargeSolarRing", keyEl: "keySolar", valEl: "valSolar", r: 58, stroke: 7, fullW: 215 },
  { key: "alternatorW", label: "Alternator", group: "chargeAlternatorRing", keyEl: "keyAlternator", valEl: "valAlternator", r: 47, stroke: 7, fullW: 430 },
  { key: "shoreW", label: "Shore", group: "chargeShoreRing", keyEl: "keyShore", valEl: "valShore", r: 35, stroke: 6, fullW: 215 },
  { key: "starlinkW", label: "Starlink", group: "drawStarlinkRing", keyEl: "keyStarlink", valEl: "valStarlink", r: 58, stroke: 7, fullW: 40 },
  { key: "loadW", label: "Load output", group: "drawLoadRing", keyEl: "keyLoad", valEl: "valLoad", r: 47, stroke: 7, fullW: 215 },
  { key: "ghostW", label: "Ghost load", group: "drawGhostRing", keyEl: "keyGhost", valEl: "valGhost", r: 35, stroke: 6, fullW: 260 },
];
const FLOW_KEYS = [...FLOW_RINGS.map((ring) => ring.key), "starlinkPeakW"];
const STARLINK_RING = FLOW_RINGS.find((ring) => ring.key === "starlinkW");

function ringSvg(r, stroke, fraction, gradient) {
  const clamped = Math.min(1, Math.max(0, fraction ?? 0));
  return gradientArcSvg({ cx: DIAL_CENTER, cy: DIAL_CENTER, r, strokeWidth: stroke, extentDeg: clamped * 360, ...gradient });
}

function energyText(wh) {
  return wh >= 1000 ? `${(wh / 1000).toFixed(2)} kWh` : `${Math.round(wh)} Wh`;
}

function renderPowerGauge(power, chart) {
  const soc = power.soc;
  const socPct = soc === undefined ? 0 : Math.min(100, Math.max(0, soc));
  const gradients = getRingGradients();
  document.getElementById("socRing").innerHTML = gradientArcSvg({
    cx: DIAL_CENTER, cy: DIAL_CENTER, r: SOC_RING_RADIUS, strokeWidth: SOC_RING_STROKE,
    extentDeg: (socPct / 100) * 360, ...gradients.soc,
  });

  /**
   * Ah remaining is derived from the BMV-712's own consumed_ah reading
   * (Victron's negative-since-full convention -- e.g. -31.0 means 31Ah
   * drawn since the last full charge), not from soc% * capacity: the two
   * can disagree. Confirmed live: soc=85.2% would naively imply 170.4Ah
   * of a 200Ah pack, but consumed_ah=-31.0 against the same 200Ah
   * assumption gives 169Ah -- because the BMV-712's own internally
   * configured capacity setting isn't necessarily exactly
   * BATTERY_CAPACITY_AH. consumed_ah is the more faithful source for
   * "Ah left out of a 200Ah pack" as Scott defined it.
   *
   * Falls back to the soc%-derived estimate (flagged as such in the
   * tooltip) only if consumed_ah itself isn't being reported -- still
   * shows a number rather than going blank, since soc is otherwise
   * present whenever this dial has anything to render at all.
   */
  const consumedAh = power.consumedAh;
  let remainingAh;
  let remainingAhIsEstimate = false;
  if (consumedAh !== undefined && !Number.isNaN(consumedAh)) {
    remainingAh = BATTERY_CAPACITY_AH - Math.abs(consumedAh);
  } else if (soc !== undefined) {
    remainingAh = (socPct / 100) * BATTERY_CAPACITY_AH;
    remainingAhIsEstimate = true;
  }

  const socNum = document.getElementById("socNum");
  if (remainingAh === undefined) {
    socNum.textContent = "—";
    socNum.title = "";
  } else {
    const wh = Math.min(BATTERY_CAPACITY_AH, Math.max(0, remainingAh)) * BATTERY_NOMINAL_V;
    socNum.innerHTML = wh >= 1000 ? `${(wh / 1000).toFixed(2)}<span class="unit">kWh</span>` : `${Math.round(wh)}<span class="unit">Wh</span>`;
    const capacity = `${BATTERY_CAPACITY_AH}Ah × ${BATTERY_NOMINAL_V}V nominal`;
    socNum.title = remainingAhIsEstimate
      ? `Energy remaining, estimated as ${Math.round(soc)}% of ${capacity} -- the battery monitor isn't reporting consumed_ah right now, which is the more accurate source this normally uses.`
      : `Energy remaining: ${capacity}, minus ${Math.abs(consumedAh).toFixed(1)}Ah consumed since last full charge (consumed_ah).`;
  }

  document.getElementById("keySoc").title = soc === undefined ? "State of charge" : `State of charge: ${fmt(soc, 1, "%")}`;

  const samples = chart?.samples ?? [];
  const hasProduced = samples.some((s) => s.producedWh !== undefined);
  const producedWh = samples.reduce((sum, s) => sum + (s.producedWh ?? 0), 0);
  document.getElementById("producedRing").innerHTML = ringSvg(INNER_RING_RADIUS, INNER_RING_STROKE, producedWh / PRODUCED_FULL_SCALE_WH, gradients.produced);
  document.getElementById("producedSub").textContent = hasProduced ? energyText(producedWh) : "—";
  document.getElementById("keyProduced").title =
    `Produced by solar, alternator and shore since an hour before sunrise, including what went straight to loads: ${energyText(producedWh)} of ${energyText(PRODUCED_FULL_SCALE_WH)} full scale`;

  const sourceEl = document.getElementById("powerSourceMac");
  const sourceName = power.batteryDeviceName ?? power.batteryDeviceMac ?? "no data yet";
  sourceEl.textContent = power.batteryOnline === false ? `${sourceName} · offline` : sourceName;
  sourceEl.classList.toggle("offline-label", power.batteryOnline === false);
  sourceEl.title = [power.batteryDeviceName ? power.batteryDeviceMac : "", power.batteryOnline === false ? "Battery monitor offline: showing its last values." : ""].filter(Boolean).join(" · ");
}

/**
 * Bidirectional battery power ring: 0 W sits at top dead center with an
 * empty bar. Charging fills clockwise in green; drawing fills
 * counter-clockwise in red. +-BATTERY_POWER_FULL_SCALE_W is a full 360
 * degree fill. Outermost of the Battery gauge's rings (power / SOC /
 * produced). Values beyond full scale are capped visually at 100% (not
 * wrapped) but a small pulsing dot marks the pegged end of the bar -- the
 * numeric reading in the dial center is always the real, uncapped value.
 */
function renderBatteryPower(watts) {
  const arc = document.getElementById("batteryArc");
  const overflowDot = document.getElementById("batteryOverflowDot");
  const reading = document.getElementById("batteryReading");

  const direction = currentDirection(watts === undefined ? undefined : Math.round(watts));
  reading.textContent = fmtSigned(watts, 0, " W");
  reading.classList.remove("is-charge", "is-draw");
  if (direction) reading.classList.add(`is-${direction}`);
  reading.title = direction === "charge" ? "charging" : direction === "draw" ? "drawing" : "";
  document.getElementById("keyPower").title = `Battery power: ${fmtSigned(watts, 0, " W")} of ±${BATTERY_POWER_FULL_SCALE_W} W full scale`;

  if (!direction) {
    arc.innerHTML = "";
    arc.classList.remove("battery-arc-overflow");
    overflowDot.setAttribute("r", "0");
    return;
  }

  const magnitude = Math.abs(watts);
  const pct = Math.min(1, magnitude / BATTERY_POWER_FULL_SCALE_W);
  const overflowing = magnitude > BATTERY_POWER_FULL_SCALE_W;
  const extent = (direction === "charge" ? 1 : -1) * pct * 360;
  const gradient = getRingGradients()[direction];

  arc.innerHTML = gradientArcSvg({
    cx: DIAL_CENTER, cy: DIAL_CENTER, r: BATTERY_POWER_RADIUS, strokeWidth: BATTERY_POWER_STROKE,
    extentDeg: extent, ...gradient,
  });
  arc.classList.toggle("battery-arc-overflow", overflowing);

  if (overflowing) {
    const tip = polarPointFromTop(DIAL_CENTER, DIAL_CENTER, BATTERY_POWER_RADIUS, extent);
    overflowDot.setAttribute("cx", tip.x.toFixed(3));
    overflowDot.setAttribute("cy", tip.y.toFixed(3));
    overflowDot.setAttribute("fill", gradient.end);
    overflowDot.setAttribute("r", "3.5");
    reading.title = `${reading.title}, pegged — exceeds the ±${BATTERY_POWER_FULL_SCALE_W} W gauge scale`;
  } else {
    overflowDot.setAttribute("r", "0");
  }
}

function sumOrUndefined(values) {
  return values.some((v) => v === undefined) ? undefined : values.reduce((a, b) => a + b, 0);
}

function renderFlowGauges(shown, ghostEstimated) {
  const gradients = getRingGradients();
  for (const ring of FLOW_RINGS) {
    const w = shown[ring.key];
    document.getElementById(ring.group).innerHTML = ringSvg(ring.r, ring.stroke, w === undefined ? 0 : w / ring.fullW, gradients[ring.key]);
    const estimate = ring.key === "ghostW" && ghostEstimated ? ", estimated: held from before the Orion started charging" : "";
    const inferred = ring.key === "alternatorW" ? ", inferred from the battery balance" : "";
    document.getElementById(ring.keyEl).title = `${ring.label}: ${fmt(w, 0, " W")} of ${ring.fullW} W full scale${inferred}${estimate}`;

    // Outer ring's value is the large number (with a small unit), as on the Battery gauge.
    const val = document.getElementById(ring.valEl);
    const approx = ring.key === "ghostW" && ghostEstimated && w !== undefined ? "~" : "";
    if (w === undefined) val.textContent = "—";
    else if (ring.r === BATTERY_POWER_RADIUS) val.innerHTML = `${Math.round(w)}<span class="unit">W</span>`;
    else val.textContent = `${approx}${Math.round(w)} W`;
    val.title = document.getElementById(ring.keyEl).title;
  }

  const peakDot = document.getElementById("starlinkPeakDot");
  if (shown.starlinkPeakW === undefined) {
    peakDot.setAttribute("r", "0");
  } else {
    const at = polarPointFromTop(DIAL_CENTER, DIAL_CENTER, STARLINK_RING.r, Math.min(1, shown.starlinkPeakW / STARLINK_RING.fullW) * 360);
    peakDot.setAttribute("cx", at.x.toFixed(3));
    peakDot.setAttribute("cy", at.y.toFixed(3));
    peakDot.setAttribute("r", "3");
    peakDot.setAttribute("fill", gradients.starlinkW.end);
  }
  document.getElementById("keyStarlink").title += shown.starlinkPeakW === undefined ? "" : `, peak ${fmt(shown.starlinkPeakW, 0, " W")} in the last 2 minutes (dot)`;

  const chargeW = sumOrUndefined([shown.solarW, shown.alternatorW, shown.shoreW]);
  const drawW = sumOrUndefined([shown.starlinkW, shown.loadW, shown.ghostW]);
  document.getElementById("chargeTitle").title = `Total charge: ${fmt(chargeW, 0, " W")}`;
  document.getElementById("drawTitle").title = `Total draw: ${fmt(drawW, 0, " W")}`;
  document.getElementById("ghostTrack").classList.toggle("is-estimate", ghostEstimated === true);
}

let currentWeather;

function renderMotion(speedMps, courseDeg) {
  const mph = speedMps !== undefined ? speedMps * 2.23694 : undefined;

  const wxMotion = document.getElementById("wxMotion");
  if (wxMotion) {
    const dir = courseDeg === undefined ? "—" : `${Math.round(courseDeg)}° ${compassLabel(courseDeg)}`;
    const vel = mph === undefined ? "—" : `${Math.round(mph)} mph`;
    wxMotion.innerHTML = `<span class="wx-motion-dir">${dir}</span><span class="wx-motion-vel">${vel}</span>`;
    const wxDial = document.getElementById("wxDial");
    if (wxDial) {
      const rot = floatingDialRotation(courseDeg);
      wxDial.setAttribute("transform", `rotate(${rot.toFixed(1)} 32 32)`);
    }
  }

  const wxEffWind = document.getElementById("wxEffectiveWind");
  if (wxEffWind) {
    wxEffWind.innerHTML = effectiveWindHtml(currentWeather, speedMps, courseDeg);
  }
}

/**
 * Fast-changing readings shown with smoothing. Targets come from the live
 * stream while it's connected, and from each snapshot poll otherwise.
 * Displayed values ease toward their targets (EASE_TAU_MS) at up to
 * MAX_FRAME_RATE, and the animation stops once everything has settled.
 */
const LIVE_KEYS = ["current", "voltage", "speedMps", "courseDeg", ...FLOW_KEYS];
const SETTLE_EPSILON = { current: 0.01, voltage: 0.001, speedMps: 0.01, courseDeg: 0.1, ...Object.fromEntries(FLOW_KEYS.map((key) => [key, 0.2])) };
const EASE_TAU_MS = 120;
const MIN_FRAME_MS = 1000 / 30;
const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const live = { streaming: false, targets: {}, shown: {}, ghostEstimated: false, frame: undefined, lastFrameAt: 0 };

function renderLiveFields() {
  const { shown } = live;
  renderBatteryPower(shown.current === undefined || shown.voltage === undefined ? undefined : shown.current * shown.voltage);
  renderFlowGauges(shown, live.ghostEstimated);
  renderMotion(shown.speedMps, shown.courseDeg);
}

function isSettled(key) {
  const { shown, targets } = live;
  if (shown[key] === undefined || targets[key] === undefined) return shown[key] === targets[key];
  const gap = key === "courseDeg" ? Math.abs(((targets[key] - shown[key] + 540) % 360) - 180) : Math.abs(targets[key] - shown[key]);
  return gap < SETTLE_EPSILON[key];
}

function animateLive(now) {
  const dt = now - live.lastFrameAt;
  if (dt < MIN_FRAME_MS) {
    live.frame = requestAnimationFrame(animateLive);
    return;
  }
  live.lastFrameAt = now;
  for (const key of LIVE_KEYS) {
    const ease = key === "courseDeg" ? easeAngleToward : easeToward;
    live.shown[key] = isSettled(key) ? live.targets[key] : ease(live.shown[key], live.targets[key], dt, EASE_TAU_MS);
  }
  const settled = LIVE_KEYS.every(isSettled);
  if (settled) Object.assign(live.shown, live.targets);
  renderLiveFields();
  live.frame = settled ? undefined : requestAnimationFrame(animateLive);
}

function setLiveTargets(values) {
  for (const key of LIVE_KEYS) live.targets[key] = values[key];
  if (prefersReducedMotion || document.hidden) {
    Object.assign(live.shown, live.targets);
    renderLiveFields();
    return;
  }
  if (live.frame === undefined) {
    live.lastFrameAt = performance.now();
    live.frame = requestAnimationFrame(animateLive);
  }
}

function renderChart(victron, serverTime, position) {
  // A server from before the daylight window sends a one-hour `history` instead of `chart`.
  const chart = victron.chart ?? {
    start: victron.history?.[0]?.t ?? serverTime,
    end: victron.history?.at(-1)?.t ?? serverTime,
    samples: victron.history ?? [],
  };
  const el = document.getElementById("powerChart");
  const svg = buildChartSvg(chart, victron.solarPeak?.watts, serverTime, position);
  el.innerHTML = svg ?? `<div class="chart-empty">collecting data — check back once a few readings have come in</div>`;
  const span = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  document.getElementById("historyMeta").textContent = `${span(chart.start)} – ${chart.end >= serverTime - 60_000 ? "now" : span(chart.end)}`;
}

function renderSensorTables(devices) {
  const container = document.getElementById("sensorTables");
  const macs = Object.keys(devices);
  if (macs.length === 0) {
    container.innerHTML = `<div class="panel"><div class="empty-state">no Victron devices seen yet — waiting for victron-ble-monitor.py's next publish cycle</div></div>`;
    return;
  }

  container.innerHTML = macs.map((mac) => deviceCardHtml(mac, devices[mac], isCardOpen(mac))).join("");
}

const CARD_OPEN_KEY_PREFIX = "gomac.deviceCard.open.";

function isCardOpen(mac) {
  try {
    return localStorage.getItem(CARD_OPEN_KEY_PREFIX + mac) === "1";
  } catch {
    return false;
  }
}

// The cards are re-rendered on every update, so the stored choice is what
// keeps them open.
document.getElementById("sensorTables").addEventListener("click", (event) => {
  const toggle = event.target.closest?.(".dc-toggle");
  if (!toggle) return;
  const open = toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(open));
  toggle.closest(".device-card").querySelector(".dc-more").hidden = !open;
  try {
    if (open) localStorage.setItem(CARD_OPEN_KEY_PREFIX + toggle.dataset.mac, "1");
    else localStorage.removeItem(CARD_OPEN_KEY_PREFIX + toggle.dataset.mac);
  } catch {
    // Storage unavailable (private window, blocked site data): cards just start collapsed.
  }
});

function renderNowPlaying(np) {
  const el = document.getElementById("nowPlaying");
  if (!np.title) {
    el.innerHTML = `<div class="empty-state">nothing playing right now</div>`;
    return;
  }

  const pct =
    np.songDurationMs && np.songPlayedMs ? Math.min(100, (np.songPlayedMs / np.songDurationMs) * 100) : 0;

  el.innerHTML = `
    <div class="np-art"></div>
    <span class="np-live"><span class="dot"></span>on air</span>
    <div class="np-track">
      <div class="np-title">${np.title}</div>
      <div class="np-artist">${[np.artist, np.album].filter(Boolean).join(" · ")}</div>
    </div>
    <div class="np-fields">
      <span><span class="k">Station</span><span class="v">${np.station ?? "—"}</span></span>
      <span><span class="k">Rating</span><span class="v">${np.rating ?? "—"}</span></span>
    </div>
    <div class="np-progress">
      <span>${formatClock(np.songPlayedMs)}</span>
      <div class="np-bar"><div class="np-bar-fill" style="width:${pct}%"></div></div>
      <span>${formatClock(np.songDurationMs)}</span>
    </div>
  `;
}

function renderConnectivity(connectivity, flows, serverTime, starlink, isPublic) {
  const body = document.getElementById("connectivityBody");
  const { targets, summary, history } = connectivity;
  const targetNames = Object.keys(targets);
  const metaEl = document.getElementById("connectivityMeta");

  if (history.length >= 2) {
    const valid = history.filter((s) => s.successPct !== undefined);
    const avgUp = valid.length > 0 ? valid.reduce((sum, s) => sum + s.successPct, 0) / valid.length : undefined;
    const spanMs = history[history.length - 1].t - history[0].t;
    metaEl.textContent = avgUp !== undefined ? `${avgUp.toFixed(1)}% up · ${formatDuration(spanMs)}` : `${history.length} samples`;
  } else {
    metaEl.textContent = `${history.length} sample${history.length === 1 ? "" : "s"}`;
  }

  if (targetNames.length === 0) {
    body.innerHTML = `<div class="empty-state">no ping-monitor data seen yet</div>`;
    return;
  }

  const now = serverTime ?? Date.now();
  const fmtClock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const stripSamples = history.slice(-60);
  const cells = stripSamples
    .map((s) => {
      const cls = s.successPct === undefined ? "" : s.successPct >= 90 ? "" : s.successPct >= 50 ? "warn" : "crit";
      const pct = s.successPct !== undefined ? `${s.successPct.toFixed(0)}% up` : "—";
      const rtt = s.avgRttMs !== undefined ? ` · ${Math.round(s.avgRttMs)}ms` : "";
      return `<div class="conn-cell ${cls}" title="${fmtClock(s.t)} · ${pct}${rtt}"></div>`;
    })
    .join("");

  const stripLabels = stripSamples.length > 0
    ? `<div class="conn-labels"><span>${fmtClock(stripSamples[0].t)}</span><span>${now - stripSamples[stripSamples.length - 1].t < 120_000 ? "now" : fmtClock(stripSamples[stripSamples.length - 1].t)}</span></div>`
    : "";

  const successSvg = buildPingSuccessSvg(history);
  const latency = buildLatencyChart(history);
  const { wanRttMs, gatewayRttMs } = summarizeConnectivityTargets(targets);
  const wanLabel = wanRttMs !== undefined ? `${Math.round(wanRttMs)}ms` : "—";
  const gwLabel = gatewayRttMs !== undefined ? `${Math.round(gatewayRttMs)}ms` : "—";
  const rangeLabel = latency ? ` · ${Math.round(latency.minMs)}–${Math.round(latency.maxMs)}ms` : "";

  const wifiHtml = connectivityWifiHtml(connectivity, { wifiUrl: window.GOMAC_WIFI_URL, isPublic });
  const starlinkHtml = starlinkSectionHtml(starlink, flows);

  const targetPills = targetNames
    .map((name) => {
      const t = targets[name];
      const stale = t.updatedAt !== undefined && now - t.updatedAt > 150_000;
      const cls = t.success === undefined ? "warn" : t.success ? "good" : "crit";
      const label = name === "gateway" ? "Gateway" : name;
      const rtt = t.rttMs !== undefined && t.success !== false ? ` ${Math.round(t.rttMs)}ms` : "";
      return `<span class="status-pill ${cls}${stale ? " stale" : ""}" title="${stale ? "Stale reading (>2.5m old)" : name}"><span class="dot"></span>${label}${rtt}</span>`;
    })
    .join("");

  body.innerHTML = `
    ${wifiHtml ? `<div class="conn-top-row">${wifiHtml}</div>` : ""}
    ${cells ? `<div class="conn-strip">${cells}</div>${stripLabels}` : `<div class="empty-state">collecting history…</div>`}
    <div class="conn-charts">
      <div class="conn-mini-card">
        <div class="conn-mini-head">
          <span class="conn-mini-title">Success</span>
          <span class="conn-mini-val">${summary.successPct !== undefined ? `${summary.successPct.toFixed(0)}%` : "—"}</span>
        </div>
        ${successSvg ?? ""}
      </div>
      <div class="conn-mini-card">
        <div class="conn-mini-head">
          <span class="conn-mini-title">WAN</span>
          <span class="conn-mini-val">${wanLabel}</span>
        </div>
        <div class="conn-mini-sub">GW ${gwLabel}${rangeLabel}</div>
        ${latency?.svg ?? ""}
      </div>
    </div>
    <div class="conn-targets">${targetPills}</div>
    ${starlinkHtml}
  `;
}

function renderWeather(weather, locationInfo, serverTime, position) {
  currentWeather = weather;
  const body = document.getElementById("weatherBody");
  const meta = document.getElementById("weatherMeta");

  if (!weather || weather.temperatureC === undefined) {
    body.innerHTML = `<div class="empty-state">no weather data yet</div>`;
    meta.textContent = "no data yet";
    return;
  }

  const tzPrefix = locationInfo?.timezoneAbbreviation ? `${locationInfo.timezoneAbbreviation} · ` : "";
  meta.textContent = `${tzPrefix}updated ${formatAge(weather.updatedAt)}`;

  const locHtml = locationLinkHtml(locationInfo, position);

  let barSection = "";
  if (weather.sunrise && weather.sunset) {
    const progress = calculateSunProgress(weather.sunrise, weather.sunset, weather.utcOffsetSeconds, serverTime ?? Date.now());
    const pct = progress ? progress.pct : 0;
    const sunriseLabel = formatSunTime(weather.sunrise);
    const sunsetLabel = formatSunTime(weather.sunset);

    let note = progress ? progress.note : "";
    const lat = position?.latitude;
    const lon = position?.longitude;
    if (lat !== undefined && lon !== undefined) {
      const sun = calculateSolarPosition(lat, lon, serverTime ?? Date.now());
      if (sun) {
        const sunText = formatSolarPosition(sun);
        note = note ? `${note} · ${sunText}` : sunText;
      }
    }

    barSection = `
      <div class="wx-bar-row">
        <span>${sunriseLabel}</span>
        <div class="wx-bar"><div class="wx-bar-fill" style="width:${pct}%"></div><div class="wx-bar-dot" style="left:${pct}%"></div></div>
        <span>${sunsetLabel}</span>
      </div>
      <div class="wx-note">${note}</div>
    `;
  }

  const tempF = weather.temperatureC !== undefined ? Math.round(celsiusToFahrenheit(weather.temperatureC)) : undefined;
  const feelsC = weather.apparentTemperatureC !== undefined ? Math.round(weather.apparentTemperatureC) : undefined;
  let feelsText = "";
  if (feelsC !== undefined && tempF !== undefined) {
    feelsText = `feels ${feelsC}° · ${tempF}°F`;
  } else if (feelsC !== undefined) {
    feelsText = `feels ${feelsC}°`;
  } else if (tempF !== undefined) {
    feelsText = `${tempF}°F`;
  }
  const feelsHtml = feelsText ? `<span class="wx-feels">${feelsText}</span>` : "";

  const hasAlt = position?.altitudeM !== undefined && Number.isFinite(position.altitudeM);
  const altTitle = hasAlt
    ? `Altitude: ${Math.round(metersToFeet(position.altitudeM))} ft (${Math.round(position.altitudeM)} m)`
    : "Altitude: unknown";

  body.innerHTML = `
    <div class="wx-content">
      ${locHtml}
      <div class="wx-main-row">
        <div class="wx-main-left">
          <div class="wx-top">
            <span class="wx-icon" aria-hidden="true">${weatherIcon(weather.conditionCode)}</span>
            <span class="wx-temp">${Math.round(weather.temperatureC)}°C</span>
            <div class="wx-top-text">
              <span class="wx-cond">${weather.condition ?? "—"}</span>
              ${feelsHtml}
            </div>
          </div>
          ${renderWind(weather)}
          <div id="wxEffectiveWind" class="wx-wind-eff"></div>
        </div>
        <div class="wx-motion-block">
          <svg class="wx-compass" viewBox="0 0 64 64" aria-label="Heading compass">
            <circle cx="32" cy="32" r="29.5" fill="none" stroke="rgba(212,175,55,0.45)" stroke-width="1.6" stroke-dasharray="2 1.5" />
            <circle cx="32" cy="32" r="27.5" fill="#0d1117" stroke="rgba(255,255,255,0.14)" stroke-width="1" />
            <line x1="32" y1="2" x2="32" y2="8" stroke="var(--position)" stroke-width="2" stroke-linecap="round" />
            <polygon points="30,2 34,2 32,6" fill="var(--position)" />
            <g id="wxDial" transform="rotate(${floatingDialRotation(live.shown?.courseDeg).toFixed(1)} 32 32)">
              <circle cx="32" cy="32" r="25" fill="#131922" stroke="rgba(255,255,255,0.18)" stroke-width="1" />
              <polygon points="32,7.5 37.5,14.5 34.5,14 34.5,19.5 29.5,19.5 29.5,14 26.5,14.5" fill="#4ade80" />
              <text x="32" y="14" text-anchor="middle" dominant-baseline="central" class="wx-dial-label" transform="rotate(90 32 32)">E</text>
              <text x="32" y="14" text-anchor="middle" dominant-baseline="central" class="wx-dial-label" transform="rotate(180 32 32)">S</text>
              <text x="32" y="14" text-anchor="middle" dominant-baseline="central" class="wx-dial-label" transform="rotate(270 32 32)">W</text>
              <circle cx="32" cy="32" r="3.5" fill="#c69214" stroke="#eab308" stroke-width="0.7" />
              <circle cx="32" cy="32" r="1.5" fill="#fef08a" />
            </g>
          </svg>
          <div id="wxMotion" class="wx-motion-sub"></div>
        </div>
      </div>
      ${barSection}
      ${renderForecast(weather.forecast)}
    </div>
    <div class="wx-alt-tape" title="${altTitle}">
      ${buildAltitudeTapeSvg(position?.altitudeM)}
    </div>
  `;

  renderMotion(live.shown?.speedMps, live.shown?.courseDeg);
}

function renderWind(weather) {
  if (weather.windSpeedKph === undefined) return "";
  const dir = weather.windDirectionDeg;
  // Open-Meteo and NWS report where the wind blows FROM; the arrow points where it's going.
  const arrow =
    dir === undefined || weather.windMode === "apparent"
      ? ""
      : `<svg class="wx-wind-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2 L12 13 L8 10.5 L4 13 Z" fill="currentColor" transform="rotate(${(dir + 180) % 360} 8 8)" /></svg>`;
  const from =
    dir === undefined || weather.windMode === "apparent" ? "" : ` from ${compassLabel(dir)}`;
  const gusts = weather.windGustKph === undefined ? "" : ` · gusts ${Math.round(weather.windGustKph)}`;
  let sourceLabel = "";
  if (weather.windSource === "sensor") {
    sourceLabel = "Sensor";
  } else if (weather.windSource === "nws") {
    sourceLabel = weather.windStation ? `NWS ${escapeHtml(weather.windStation)}` : "NWS";
  } else if (weather.windSource === "open-meteo") {
    sourceLabel = "Open-Meteo";
  }
  const sourceHtml = sourceLabel ? `<span class="wx-wind-src">(${sourceLabel})</span>` : "";
  return `
    <div class="wx-wind" title="${dir === undefined ? "" : `${Math.round(dir)}°`}">
      ${arrow}<span>Wind <span class="v">${Math.round(weather.windSpeedKph)}</span> km/h${from}${gusts}</span>${sourceHtml}
    </div>
  `;
}

function renderForecast(forecast) {
  if (!forecast || forecast.length === 0) return "";
  const days = forecast
    .map(
      (day, i) => `
        <div class="wx-day" title="${day.condition ?? ""}">
          <span class="wx-day-name">${forecastDayLabel(day.date, i)}</span>
          <span class="wx-day-icon" aria-hidden="true">${weatherIcon(day.conditionCode)}</span>
          <span class="wx-day-temps"><span class="hi">${fmt(day.highC, 0, "°")}</span> <span class="lo">${fmt(day.lowC, 0, "°")}</span></span>
          <span class="wx-day-precip">${day.precipitationChancePct === undefined ? "" : `${Math.round(day.precipitationChancePct)}%`}</span>
        </div>`,
    )
    .join("");
  return `<div class="wx-forecast">${days}</div>`;
}

function render(snapshot, { fromCache = false } = {}) {
  if (!fromCache) {
    lastLiveSnapshot = snapshot;
    cachedAt = snapshot.serverTime ?? Date.now();
    showingCached = false;
    saveCachedSnapshot(snapshot, currentLocation, cachedAt);
  }
  live.lastSnapshotPosition = live.streaming ? { ...snapshot.position, ...definedOnly(live.position) } : snapshot.position;
  if (!live.streaming) {
    const { power, flows } = snapshot.victron;
    live.ghostEstimated = flows?.ghostEstimated === true;
    setLiveTargets({ current: power.current, voltage: power.voltage, ...flows, speedMps: snapshot.position.speedMps, courseDeg: snapshot.position.courseDeg });
  }
  renderPowerGauge(snapshot.victron.power, snapshot.victron.chart);
  renderChart(snapshot.victron, snapshot.serverTime, live.lastSnapshotPosition);
  renderSensorTables(snapshot.victron.devices);
  renderNowPlaying(snapshot.nowPlaying);
  renderConnectivity(snapshot.connectivity, snapshot.victron?.flows, snapshot.serverTime, snapshot.starlink, network === "public" || snapshot.position?.coarse === true);
  renderWeather(snapshot.weather, currentLocation, snapshot.serverTime, live.lastSnapshotPosition);

  renderClock(snapshot.serverTime, currentLocation?.timezone, currentLocation?.timezoneAbbreviation);
  renderLiveFields();
  document.getElementById("footerNote").textContent = fromCache
    ? "offline — showing last recorded data from this browser"
    : live.streaming
      ? "live readings streaming, everything else polled every 10s, weather via Open-Meteo"
      : "polling /snapshot.json every 10s, weather via Open-Meteo";

  const lat = snapshot.position?.latitude;
  const lon = snapshot.position?.longitude;
  const isCoarse = snapshot.position?.coarse === true;
  if (lat !== undefined && lon !== undefined && !(fromCache && currentLocation?.label)) {
    resolveLocation(lat, lon, isCoarse).then((loc) => {
      if (loc && (loc.label !== currentLocation?.label || loc.timezone !== currentLocation?.timezone)) {
        currentLocation = loc;
        renderWeather(snapshot.weather, currentLocation, snapshot.serverTime, live.lastSnapshotPosition);
        renderClock(snapshot.serverTime, currentLocation.timezone, currentLocation.timezoneAbbreviation);
        if (!showingCached && lastLiveSnapshot) {
          saveCachedSnapshot(lastLiveSnapshot, currentLocation, cachedAt);
        }
      }
    });
  }
}

/** The header clock shows the server time of the newest data received, in Gomtuu's timezone when available. */
let latestServerTime = 0;
let latestTimezone;
let latestTzAbbr;
let currentLocation;
let lastLiveSnapshot;
let cachedAt;
let showingCached = false;

function renderClock(serverTime, timezone = latestTimezone, tzAbbr = latestTzAbbr) {
  if (timezone !== undefined) latestTimezone = timezone;
  if (tzAbbr !== undefined) latestTzAbbr = tzAbbr;
  if (serverTime === undefined || serverTime < latestServerTime) return;
  latestServerTime = serverTime;
  const el = document.getElementById("serverTime");
  el.textContent = formatClockInTimezone(serverTime, latestTimezone, latestTzAbbr);
  if (latestTimezone) {
    el.title = `Gomtuu local time (${latestTimezone})`;
  }
}

function definedOnly(obj) {
  return Object.fromEntries(Object.entries(obj ?? {}).filter(([, v]) => v !== undefined));
}

const POLL_INTERVAL_MS = 10000;
const PROBE_TIMEOUT_MS = 3000;

function setConnState(state) {
  const el = document.getElementById("connState");
  el.className = "badge";
  if (state === "live") {
    el.textContent = live.streaming ? "live · streaming" : "live";
    el.title = live.streaming ? "Power and motion readings update as they change" : "Readings refresh every 10 seconds";
    el.classList.add("ok");
  } else if (state === "connecting") {
    el.textContent = showingCached ? "connecting… · cached" : "connecting…";
    el.title = showingCached ? "Connecting to Gomtuu; showing last recorded readings" : "";
  } else if (state === "cached") {
    const age = cachedAt !== undefined ? ` · ${formatAge(cachedAt)}` : "";
    el.textContent = `offline · cached${age}`;
    el.title = "Gomtuu is currently unreachable; showing the last recorded readings from this browser";
    el.classList.add("warn");
  } else {
    el.textContent = "unreachable — retrying";
    el.title = "";
    el.classList.add("err");
  }
}

/**
 * Whether the tailnet-only address (full data, real position) answers.
 * With no timeout the request can wait as long as the browser needs:
 * Chrome holds requests from a public page to a private-network address
 * (tailnet addresses count) behind a "connect to devices on your local
 * network" permission prompt, so a short timeout would give up while the
 * prompt is still on screen.
 */
async function tailnetAnswers(privateBase, timeoutMs) {
  const controller = new AbortController();
  const timeout = timeoutMs === undefined ? undefined : setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${privateBase}/snapshot.json`, { cache: "no-store", signal: controller.signal });
    return res.ok;
  } catch {
    // Not reachable: not on the tailnet, or the browser's local-network
    // permission isn't granted. Expected for most visitors, not an error.
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Picks the backend at startup: the tailnet address if it answers within
 * PROBE_TIMEOUT_MS, otherwise the public one. In the second case it keeps
 * trying the tailnet address in the background and switches over when it
 * answers. When neither is configured (running locally on TheFlea, or
 * `npm run dev`), same-origin is already correct and there's nothing to probe.
 */
async function resolveApiBase() {
  const privateBase = window.GOMAC_API_BASE_PRIVATE;
  const publicBase = window.GOMAC_API_BASE_PUBLIC;
  if (!privateBase && !publicBase) {
    return { base: "", network: "local" };
  }
  if (!privateBase) {
    return { base: publicBase, network: "public" };
  }
  if (!publicBase || (await tailnetAnswers(privateBase, PROBE_TIMEOUT_MS))) {
    return { base: privateBase, network: "tailnet" };
  }
  return { base: publicBase, network: "public" };
}

let tailnetRetryInFlight = false;
async function retryTailnetInBackground() {
  const privateBase = window.GOMAC_API_BASE_PRIVATE;
  if (network !== "public" || !privateBase || tailnetRetryInFlight) return;
  tailnetRetryInFlight = true;
  const answered = await tailnetAnswers(privateBase);
  tailnetRetryInFlight = false;
  if (!answered || network !== "public") return;
  apiBase = privateBase;
  setNetwork("tailnet");
  closeStream();
  await poll();
  openStream();
}

function setNetwork(next) {
  network = next;
  const el = document.getElementById("netLock");
  el.hidden = next === "local";
  el.classList.toggle("tailnet", next === "tailnet");
  el.innerHTML = lockIconSvg(next === "tailnet");
  el.title =
    next === "tailnet"
      ? "On the tailnet: full data, including exact position"
      : "Public view: position is approximate. On the tailnet? Your browser may need permission to connect to devices on your local network.";
}

let apiBase = "";
let network = "local";

async function poll() {
  try {
    const res = await fetch(`${apiBase}/snapshot.json`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    render(await res.json());
    setConnState("live");
  } catch (err) {
    console.error("failed to fetch dashboard snapshot", err);
    if (lastLiveSnapshot || showingCached) {
      showingCached = true;
      setStreaming(false);
      setConnState("cached");
      document.getElementById("footerNote").textContent = "offline — showing last recorded data from this browser";
    } else {
      setConnState("disconnected");
    }
  }
}

/**
 * Live stream of the fast-changing readings (server's /stream). Closed
 * while the page is hidden to save the van's uplink. EventSource reconnects
 * on its own after a dropped connection; if the server refuses outright
 * (e.g. at its connection cap), retry after STREAM_RETRY_MS. Polling keeps
 * running throughout, so the page never depends on the stream.
 */
const STREAM_RETRY_MS = 60_000;
let eventSource;
let streamRetryTimer;

function setStreaming(streaming) {
  if (live.streaming === streaming) return;
  live.streaming = streaming;
  if (document.getElementById("connState").classList.contains("ok")) setConnState("live");
}

function openStream() {
  if (eventSource || document.hidden || typeof EventSource === "undefined") return;
  const es = new EventSource(`${apiBase}/stream`);
  eventSource = es;
  es.addEventListener("live", (event) => {
    const update = JSON.parse(event.data);
    if (update.v !== 1) return;
    setStreaming(true);
    renderClock(update.t);
    live.position = update.position;
    live.ghostEstimated = update.flows?.ghostEstimated === true;
    setLiveTargets({ current: update.power.current, voltage: update.power.voltage, ...update.flows, speedMps: update.position.speedMps, courseDeg: update.position.courseDeg });
    const { latitude, longitude } = update.position;
    if (latitude !== live.lastSnapshotPosition?.latitude || longitude !== live.lastSnapshotPosition?.longitude) {
      live.lastSnapshotPosition = { ...live.lastSnapshotPosition, ...definedOnly(update.position) };
    }
  });
  es.addEventListener("error", () => {
    setStreaming(false);
    if (es.readyState === EventSource.CLOSED) {
      eventSource = undefined;
      clearTimeout(streamRetryTimer);
      streamRetryTimer = setTimeout(openStream, STREAM_RETRY_MS);
    }
  });
}

function closeStream() {
  clearTimeout(streamRetryTimer);
  eventSource?.close();
  eventSource = undefined;
  setStreaming(false);
}

async function start() {
  const cached = loadCachedSnapshot();
  if (cached) {
    showingCached = true;
    cachedAt = cached.savedAt ?? cached.snapshot.serverTime;
    if (cached.locationInfo) currentLocation = cached.locationInfo;
    render(cached.snapshot, { fromCache: true });
  }
  setConnState("connecting");
  const resolved = await resolveApiBase();
  apiBase = resolved.base;
  setNetwork(resolved.network);
  await poll();
  void retryTailnetInBackground();
  setInterval(poll, POLL_INTERVAL_MS);
  openStream();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      closeStream();
    } else {
      poll();
      openStream();
      void retryTailnetInBackground();
    }
  });
}

function setupNavMenu() {
  const toggle = document.getElementById("menuToggle");
  const dropdown = document.getElementById("navDropdown");
  if (!toggle || !dropdown) return;

  const setOpen = (open) => {
    dropdown.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(dropdown.hidden);
  });

  dropdown.addEventListener("click", () => setOpen(false));
  document.addEventListener("click", (event) => {
    if (!dropdown.hidden && !event.target.closest?.(".nav-menu")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dropdown.hidden) setOpen(false);
  });
}

setupNavMenu();
start();
