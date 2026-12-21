import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildChartSvg,
  compassLabel,
  fmt,
  fmtSigned,
  formatClock,
  formatDuration,
  googleMapsUrl,
  currentDirection,
  chargeStateTone,
  weatherIcon,
  forecastDayLabel,
  gradientArcSvg,
  escapeHtml,
  easeToward,
  easeAngleToward,
  lockIconSvg,
  deviceCardHtml,
  formatSunTime,
  localTimeToEpoch,
  calculateSunProgress,
  formatClockInTimezone,
  calculateSolarPosition,
  formatSolarPosition,
  celsiusToFahrenheit,
  floatingDialRotation,
  metersToFeet,
  buildAltitudeTapeSvg,
  locationLinkHtml,
  computeEffectiveWind,
  effectiveWindHtml,
  latencyColor,
  buildPingSuccessSvg,
  buildLatencyChart,
  summarizeConnectivityTargets,
  connectivityWifiHtml,
  starlinkSectionHtml,
  formatStarlinkOutages15m,
} from "../public/render.js";

describe("fmt / fmtSigned", () => {
  it("renders an em dash for missing values", () => {
    expect(fmt(undefined, 1, " V")).toBe("—");
    expect(fmtSigned(Number.NaN, 1, " A")).toBe("—");
  });

  it("prefixes positive values with + only in fmtSigned", () => {
    expect(fmt(4.25, 1, " A")).toBe("4.3 A");
    expect(fmtSigned(4.25, 1, " A")).toBe("+4.3 A");
    expect(fmtSigned(-4.25, 1, " A")).toBe("-4.3 A");
  });
});

describe("formatDuration / formatClock", () => {
  it("formats durations at second, minute, and hour scale", () => {
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(5 * 60_000)).toBe("5m");
    expect(formatDuration(90 * 60_000)).toBe("1.5h");
  });

  it("formats a song clock as m:ss", () => {
    expect(formatClock(65_000)).toBe("1:05");
    expect(formatClock(undefined)).toBe("--:--");
  });
});

describe("compassLabel", () => {
  it("maps degrees to the nearest of 8 compass points", () => {
    expect(compassLabel(0)).toBe("N");
    expect(compassLabel(359)).toBe("N");
    expect(compassLabel(135)).toBe("SE");
    expect(compassLabel(-90)).toBe("W");
  });
});

// .chart-endlabel is 11px IBM Plex Mono; monospace glyphs advance 0.6em.
const END_LABEL_CHAR_WIDTH = 11 * 0.6;
const END_LABEL_FONT_SIZE = 11;

function endLabels(svg: string): { x: number; y: number; text: string }[] {
  const viewBoxWidth = Number(/viewBox="0 0 (\d+) /.exec(svg)?.[1]);
  expect(viewBoxWidth).toBeGreaterThan(0);
  return [...svg.matchAll(/<text class="chart-endlabel" x="([\d.-]+)" y="([\d.-]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    text: m[3] ?? "",
  }));
}

describe("buildChartSvg", () => {
  const start = Date.parse("2026-10-17T13:28:00Z");
  const minute = 60_000;
  const chart = (samples: { t: number; solarPower?: number; chargedWh?: number }[], end = start + 120 * minute) => ({
    start,
    end,
    samples,
  });

  it("returns undefined until there are at least two points", () => {
    expect(buildChartSvg(chart([{ t: start, solarPower: 10 }]), 100, start)).toBeUndefined();
  });

  it("keeps the end-of-line value labels inside the viewBox", () => {
    const svg = buildChartSvg(
      chart([
        { t: start, solarPower: 120, chargedWh: 400 },
        { t: start + 60 * minute, solarPower: 238, chargedWh: 900 },
      ]),
      238,
      start + 120 * minute,
    );
    const viewBoxWidth = Number(/viewBox="0 0 (\d+) /.exec(svg!)?.[1]);
    const labels = endLabels(svg!);
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(label.x + label.text.length * END_LABEL_CHAR_WIDTH).toBeLessThanOrEqual(viewBoxWidth);
    }
  });

  it("separates the two end labels when the lines finish close together", () => {
    // Banked ends at 80% of its scale (scale headroom is 1.25x); solar at 80% of 238W.
    const svg = buildChartSvg(
      chart([
        { t: start, solarPower: 0, chargedWh: 0 },
        { t: start + 60 * minute, solarPower: 0.8 * 238 / 1.1, chargedWh: 100 },
      ]),
      238,
      start + 120 * minute,
    );
    const [a, b] = endLabels(svg!);
    expect(Math.abs(a!.y - b!.y)).toBeGreaterThanOrEqual(END_LABEL_FONT_SIZE);
  });

  it("keeps a multi-kWh banked label inside the viewBox, shown in kWh", () => {
    const svg = buildChartSvg(chart([{ t: start, solarPower: 10, chargedWh: 1500 }, { t: start + minute, solarPower: 20, chargedWh: 1575 }]), 238, start + minute);
    const label = endLabels(svg!).find((l) => l.text.endsWith("kWh"))!;
    expect(label.text).toBe("3.08 kWh");
    expect(label.x + label.text.length * END_LABEL_CHAR_WIDTH).toBeLessThanOrEqual(600);
  });

  it("plots energy banked as a running total of charging since the window start", () => {
    const svg = buildChartSvg(
      chart([
        { t: start, solarPower: 50, chargedWh: 1.5 },
        { t: start + minute, solarPower: 60 },
        { t: start + 2 * minute, solarPower: 70, chargedWh: 2 },
      ]),
      238,
      start + 2 * minute,
    );
    const labels = endLabels(svg!).map((l) => l.text);
    expect(labels).toContain("4 Wh");
    expect(labels).toContain("70W");
  });

  it("labels the axis with the window's clock times, and 'now' while it's still growing", () => {
    const growing = buildChartSvg(chart([{ t: start, solarPower: 1 }, { t: start + minute, solarPower: 2 }], start + minute), 238, start + minute)!;
    expect(growing).toMatch(/>now<\/text>/);
    const finished = buildChartSvg(chart([{ t: start, solarPower: 1 }, { t: start + minute, solarPower: 2 }]), 238, start + 600 * minute)!;
    expect(finished).not.toMatch(/>now<\/text>/);
  });

  it("overlays GPS-adjusted sun inclination (0-90 deg) in the background when position is known", () => {
    // 2026-06-21 daylight in San Francisco (~05:45 to 20:35 local PDT = 12:45Z to 03:35Z next day)
    const dayStart = Date.parse("2026-06-21T12:00:00Z");
    const dayEnd = Date.parse("2026-06-22T04:00:00Z");
    const dayChart = {
      start: dayStart,
      end: dayEnd,
      samples: [
        { t: dayStart + 60 * minute, solarPower: 50, chargedWh: 20 },
        { t: dayStart + 480 * minute, solarPower: 220, chargedWh: 500 },
      ],
    };

    const withoutPos = buildChartSvg(dayChart, 250, dayEnd)!;
    expect(withoutPos).not.toContain("chart-sun-area");

    const withPos = buildChartSvg(dayChart, 250, dayEnd, { latitude: 37.77, longitude: -122.42 })!;
    expect(withPos).toContain("chart-sun-area");
    expect(withPos).toContain("chart-sun-line");
    expect(withPos).toContain(">90°</text>");
    expect(withPos).toContain(">0°</text>");
    // Background overlay is rendered before the solar power area
    expect(withPos.indexOf("chart-sun-area")).toBeLessThan(withPos.indexOf("url(#solarChartGrad)"));
  });
});

describe("googleMapsUrl", () => {
  it("builds a Google Maps search URL centered on the coordinates", () => {
    expect(googleMapsUrl(44.05207, -123.08675)).toBe(
      "https://www.google.com/maps/search/?api=1&query=44.05207%2C-123.08675",
    );
  });

  it("returns undefined without a full fix", () => {
    expect(googleMapsUrl(undefined, -123.1)).toBeUndefined();
    expect(googleMapsUrl(44.1, undefined)).toBeUndefined();
  });
});

describe("currentDirection", () => {
  it("classifies signed battery current as charge or draw", () => {
    expect(currentDirection(4.3)).toBe("charge");
    expect(currentDirection(-1.2)).toBe("draw");
  });

  it("is undefined for zero or missing current", () => {
    expect(currentDirection(0)).toBeUndefined();
    expect(currentDirection(undefined)).toBeUndefined();
    expect(currentDirection(Number.NaN)).toBeUndefined();
  });
});

describe("chargeStateTone", () => {
  it("gives bulk, absorption, and float each their own charging tone", () => {
    expect(chargeStateTone("BULK")).toBe("bulk");
    expect(chargeStateTone("ABSORPTION")).toBe("absorption");
    expect(chargeStateTone("FLOAT")).toBe("float");
  });

  it("groups absorption-like stages with absorption", () => {
    expect(chargeStateTone("REPEATED_ABSORPTION")).toBe("absorption");
    expect(chargeStateTone("EQUALIZE_MANUAL")).toBe("absorption");
    expect(chargeStateTone("RECONDITION")).toBe("absorption");
  });

  it("marks storage as resting, fault as fault, and off-like states as off", () => {
    expect(chargeStateTone("STORAGE")).toBe("storage");
    expect(chargeStateTone("FAULT")).toBe("fault");
    expect(chargeStateTone("OFF")).toBe("off");
    expect(chargeStateTone("LOW_POWER")).toBe("off");
    expect(chargeStateTone("NOT_AVAILABLE")).toBe("off");
  });

  it("is case-insensitive and falls back to neutral for anything unrecognized", () => {
    expect(chargeStateTone("bulk")).toBe("bulk");
    expect(chargeStateTone("INVERTING")).toBe("neutral");
    expect(chargeStateTone("SOMETHING_NEW")).toBe("neutral");
    expect(chargeStateTone(undefined)).toBeUndefined();
  });
});

describe("weatherIcon", () => {
  it("maps WMO code groups to an icon", () => {
    expect(weatherIcon(0)).toBe("☀️");
    expect(weatherIcon(2)).toBe("⛅");
    expect(weatherIcon(3)).toBe("☁️");
    expect(weatherIcon(45)).toBe("🌫️");
    expect(weatherIcon(55)).toBe("🌦️");
    expect(weatherIcon(63)).toBe("🌧️");
    expect(weatherIcon(73)).toBe("🌨️");
    expect(weatherIcon(95)).toBe("⛈️");
  });

  it("is empty for missing or unknown codes", () => {
    expect(weatherIcon(undefined)).toBe("");
    expect(weatherIcon(12345)).toBe("");
  });
});

describe("forecastDayLabel", () => {
  it("labels the first day Today and the rest by local weekday", () => {
    expect(forecastDayLabel("2026-10-15", 0)).toBe("Today");
    // 2026-10-16 is a Friday; parsed as a local date, not UTC midnight.
    expect(forecastDayLabel("2026-10-16", 1)).toBe("Fri");
  });
});

describe("gradientArcSvg", () => {
  const base = { cx: 64, cy: 64, r: 47, strokeWidth: 7, start: "#000000", end: "#ffffff" };

  it("draws nothing for an empty or zero-extent arc", () => {
    expect(gradientArcSvg({ ...base, extentDeg: 0 })).toBe("");
  });

  it("runs the gradient from the start color at 12 o'clock to the end color at the tip", () => {
    const svg = gradientArcSvg({ ...base, extentDeg: 90 });
    const caps = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3.5" fill="(#[0-9a-f]{6})"/g)];
    expect(caps).toHaveLength(2);
    expect(Number(caps[0]![1])).toBeCloseTo(64, 3);
    expect(Number(caps[0]![2])).toBeCloseTo(17, 3);
    expect(caps[0]![3]).toBe("#000000");
    // Even a short arc spans the whole gradient: the tip is the end color.
    expect(caps[1]![3]).toBe("#ffffff");
  });

  it("sweeps counter-clockwise for negative extents", () => {
    const svg = gradientArcSvg({ ...base, extentDeg: -90 });
    const caps = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)"/g)];
    // Tip at 9 o'clock.
    expect(Number(caps[1]![1])).toBeCloseTo(17, 3);
    expect(Number(caps[1]![2])).toBeCloseTo(64, 3);
    expect(svg).toMatch(/ 0 0 0 /);
  });
});

describe("escapeHtml", () => {
  it("escapes markup-significant characters", () => {
    expect(escapeHtml(`<b>"Van" & 'co'</b>`)).toBe("&lt;b&gt;&quot;Van&quot; &amp; &#39;co&#39;&lt;/b&gt;");
  });

  it("passes plain names through unchanged", () => {
    expect(escapeHtml("BSC IP22 12/15...HQ24237J9QY")).toBe("BSC IP22 12/15...HQ24237J9QY");
  });
});

describe("easeToward", () => {
  it("moves part of the way toward the target each frame, more with more elapsed time", () => {
    const short = easeToward(0, 10, 16, 120);
    const long = easeToward(0, 10, 100, 120);
    expect(short).toBeGreaterThan(0);
    expect(short).toBeLessThan(long);
    expect(long).toBeLessThan(10);
  });

  it("snaps when there's nothing to ease from or to", () => {
    expect(easeToward(undefined, 7, 16, 120)).toBe(7);
    expect(easeToward(5, undefined, 16, 120)).toBeUndefined();
  });

  it("never overshoots", () => {
    expect(easeToward(0, 10, 10_000, 120)).toBeLessThanOrEqual(10);
  });
});

describe("easeAngleToward", () => {
  it("turns the short way across north", () => {
    const next = easeAngleToward(350, 10, 50, 120);
    expect(next > 350 || next < 10).toBe(true);
  });

  it("stays within 0..360", () => {
    for (const [from, to] of [[350, 10], [10, 350], [180, 0]] as const) {
      const next = easeAngleToward(from, to, 50, 120)!;
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(360);
    }
  });
});

describe("lockIconSvg", () => {
  it("draws a closed shackle when locked and an open one when unlocked", () => {
    const locked = lockIconSvg(true);
    const unlocked = lockIconSvg(false);
    expect(locked).toMatch(/^<svg[^>]*viewBox="0 0 16 16"/);
    expect(locked).toContain('data-lock="closed"');
    expect(unlocked).toContain('data-lock="open"');
    expect(locked).not.toBe(unlocked);
  });
});

describe("deviceCardHtml", () => {
  const at = (value: string) => ({ value, updatedAt: Date.now() - 5000 });
  const shunt = {
    mac: "e0b42569296f",
    name: "Shunt",
    model: "BMV-712 Smart",
    available: true,
    metrics: {
      alarm: at("NO_ALARM"),
      aux_mode: at("DISABLED"),
      consumed_ah: at("-51.6"),
      current: at("-1.862"),
      remaining_mins: at("14400"),
      soc: at("75.4"),
      voltage: at("13.26"),
    },
  };
  const solar = {
    mac: "dd1cc7607ae4",
    name: "Solar",
    available: true,
    metrics: {
      battery_charging_current: at("2.4"),
      battery_voltage: at("13.27"),
      charge_state: at("BULK"),
      charger_error: at("NO_ERROR"),
      external_device_load: at("0.0"),
      solar_power: at("35"),
      yield_today: at("1250"),
    },
  };
  const tileLabels = (html: string) => [...html.matchAll(/class="dc-label">([^<]+)</g)].map((m) => m[1]);
  const moreSection = (html: string) => html.slice(html.indexOf('class="dc-more '));

  it("shows the name, the model line, and an online indicator", () => {
    const html = deviceCardHtml(shunt.mac, shunt, false);
    expect(html).toContain(">Shunt<");
    expect(html).toContain(">BMV-712 Smart<");
    expect(html).toMatch(/status-pill good[^]*>online</);
    expect(html).not.toContain("is-offline");
  });

  it("leaves out the model line until the model is known", () => {
    expect(deviceCardHtml(solar.mac, solar, false)).not.toContain("dc-model");
  });

  it("shows the key readings as tiles in a fixed order, with units", () => {
    const html = deviceCardHtml(solar.mac, solar, false);
    expect(tileLabels(html)).toEqual(["Battery voltage", "Power", "State", "Yield today", "Current", "Load current"]);
    expect(html).toContain("13.27<span class=\"u\">V</span>");
    expect(html).toContain("35<span class=\"u\">W</span>");
    expect(html).toContain("1.25<span class=\"u\">kWh</span>");
    expect(html).toMatch(/cs-bulk[^>]*>Bulk</);
  });

  it("shows the shunt's capped remaining time as infinity", () => {
    const html = deviceCardHtml(shunt.mac, shunt, false);
    expect(tileLabels(html)).toEqual(["Battery voltage", "Current", "State of charge", "Remaining time", "Consumed"]);
    expect(html).toContain(">∞<");
    expect(html).toContain("-1.86<span class=\"u\">A</span>");
    expect(html).toContain("75.4<span class=\"u\">%</span>");
  });

  it("formats an uncapped remaining time as hours and minutes", () => {
    const html = deviceCardHtml(shunt.mac, { ...shunt, metrics: { remaining_mins: at("605") } }, false);
    expect(html).toContain("10h 5m");
  });

  it("puts every other reading and the MAC behind the expand arrow, collapsed unless asked", () => {
    const html = deviceCardHtml(shunt.mac, shunt, false);
    const more = moreSection(html);
    expect(more).toContain("Alarm");
    expect(more).toContain("No alarm");
    expect(more).toContain("Aux mode");
    expect(more).toContain("e0b42569296f");
    expect(more).not.toContain("State of charge");
    expect(html).toContain('<button class="dc-toggle" type="button" data-mac="e0b42569296f" aria-expanded="false"');
    expect(html).toContain('<div class="dc-more mono" hidden>');
    const open = deviceCardHtml(shunt.mac, shunt, true);
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('<div class="dc-more mono">');
  });

  it("picks the product photo from the readings the device sends", () => {
    expect(deviceCardHtml(shunt.mac, shunt, false)).toContain('src="img/victron/bmv-712.webp"');
    expect(deviceCardHtml(solar.mac, solar, false)).toContain('src="img/victron/smartsolar-mppt.webp"');
    expect(deviceCardHtml("x", { mac: "x", metrics: { input_voltage: at("13.2"), off_reason: at("NONE") } }, false)).toContain('src="img/victron/orion-smart.webp"');
    expect(deviceCardHtml("x", { mac: "x", metrics: { output_voltage1: at("13.2") } }, false)).toContain('src="img/victron/blue-smart-ip22.webp"');
    expect(deviceCardHtml("x", { mac: "x", metrics: { unknown: at("1") } }, false)).not.toContain("<img");
  });

  it("greys out an offline device and labels it, keeping its last values", () => {
    const html = deviceCardHtml(shunt.mac, { ...shunt, available: false }, false);
    expect(html).toContain("is-offline");
    expect(html).toMatch(/status-pill warn[^]*>offline</);
    expect(html).toContain("75.4");
  });

  it("shows no indicator while availability is unknown, and falls back to the MAC as the name", () => {
    const html = deviceCardHtml("x", { mac: "x", metrics: {} }, false);
    expect(html).not.toContain("status-pill");
    expect(html).toContain('class="dc-name">x<');
  });

  it("escapes names and models", () => {
    const html = deviceCardHtml("x", { mac: "x", name: "<b>", model: "a&b", metrics: {} }, false);
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("a&amp;b");
  });
});

describe("formatSunTime", () => {
  it("formats ISO local time string without timezone drift", () => {
    expect(formatSunTime("2026-11-27T07:15")).toBe("7:15 AM");
    expect(formatSunTime("2026-11-27T17:42", "PST")).toBe("5:42 PM PST");
    expect(formatSunTime("2026-11-27T00:05", "MST")).toBe("12:05 AM MST");
    expect(formatSunTime("2026-11-27T12:30")).toBe("12:30 PM");
  });

  it("handles missing values", () => {
    expect(formatSunTime(undefined)).toBe("—");
    expect(formatSunTime("")).toBe("—");
  });
});

describe("localTimeToEpoch", () => {
  it("converts ISO naive time and UTC offset to epoch ms", () => {
    const epoch = localTimeToEpoch("2026-11-27T12:00", -28800);
    expect(new Date(epoch).toISOString()).toBe("2026-11-27T20:00:00.000Z");
  });
});

describe("calculateSunProgress", () => {
  const sunrise = "2026-11-27T07:00";
  const sunset = "2026-11-27T17:00";
  const offset = -28800; // PST
  const sunriseMs = localTimeToEpoch(sunrise, offset);
  const sunsetMs = localTimeToEpoch(sunset, offset);

  it("returns null when sunrise or sunset is missing", () => {
    expect(calculateSunProgress(undefined, sunset, offset)).toBeNull();
    expect(calculateSunProgress(sunrise, undefined, offset)).toBeNull();
  });

  it("detects before sunrise with duration remaining", () => {
    const now = sunriseMs - 30 * 60 * 1000;
    const res = calculateSunProgress(sunrise, sunset, offset, now);
    expect(res?.state).toBe("before_sunrise");
    expect(res?.pct).toBe(0);
    expect(res?.note).toBe("before sunrise — 30m to go");
  });

  it("computes daylight elapsed percentage accurately", () => {
    const now = sunriseMs + 5 * 60 * 60 * 1000;
    const res = calculateSunProgress(sunrise, sunset, offset, now);
    expect(res?.state).toBe("daylight");
    expect(res?.pct).toBe(50);
    expect(res?.note).toContain("daylight 50% elapsed");
  });

  it("detects after sunset", () => {
    const now = sunsetMs + 10 * 60 * 1000;
    const res = calculateSunProgress(sunrise, sunset, offset, now);
    expect(res?.state).toBe("after_sunset");
    expect(res?.pct).toBe(100);
    expect(res?.note).toBe("after sunset");
  });
});

describe("formatClockInTimezone", () => {
  it("formats epoch time in the designated IANA timezone with abbreviation", () => {
    const epoch = Date.parse("2026-11-27T20:00:00.000Z");
    const formatted = formatClockInTimezone(epoch, "America/Los_Angeles", "PST");
    expect(formatted).toContain("12:00:00");
    expect(formatted).toContain("PST");
  });

  it("falls back gracefully when timezone is omitted", () => {
    const epoch = Date.parse("2026-11-27T20:00:00.000Z");
    expect(formatClockInTimezone(epoch)).toBe(new Date(epoch).toLocaleTimeString());
    expect(formatClockInTimezone(undefined)).toBe("—");
  });
});

describe("calculateSolarPosition & formatSolarPosition", () => {
  it("returns null when coordinates are missing or invalid", () => {
    expect(calculateSolarPosition(undefined, -72.9)).toBeNull();
    expect(calculateSolarPosition(41.3, undefined)).toBeNull();
    expect(calculateSolarPosition(Number.NaN, -72.9)).toBeNull();
  });

  it("calculates accurate solar azimuth and inclination for a known location and time", () => {
    // 2026-11-27 17:36:00 UTC (~12:36 PM EST) in New Haven CT (41.3 N, 72.9 W)
    const epoch = Date.parse("2026-11-27T17:36:00.000Z");
    const pos = calculateSolarPosition(41.3, -72.9, epoch);
    expect(pos).not.toBeNull();
    if (pos) {
      // Just after solar noon in late November in northern hemisphere:
      // Sun is in the SSW (~190-200 degrees) and ~25-27 degrees above horizon
      expect(pos.azimuth).toBeGreaterThan(180);
      expect(pos.azimuth).toBeLessThan(210);
      expect(pos.altitude).toBeGreaterThan(20);
      expect(pos.altitude).toBeLessThan(30);

      const formatted = formatSolarPosition(pos);
      expect(formatted).toBe("sun 195° az · 26° inc");
    }
  });

  it("calculates negative inclination at night", () => {
    // Midnight EST (05:00 UTC)
    const epoch = Date.parse("2026-11-27T05:00:00.000Z");
    const pos = calculateSolarPosition(41.3, -72.9, epoch);
    expect(pos).not.toBeNull();
    if (pos) {
      expect(pos.altitude).toBeLessThan(0);
      const formatted = formatSolarPosition(pos);
      expect(formatted).toMatch(/sun \d+° az · -\d+° inc/);
    }
  });

  it("formats empty string for null solar position", () => {
    expect(formatSolarPosition(null)).toBe("");
  });
});

describe("celsiusToFahrenheit", () => {
  it("converts Celsius to Fahrenheit correctly", () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(celsiusToFahrenheit(-40)).toBe(-40);
    expect(Math.round(celsiusToFahrenheit(11.7)!)).toBe(53);
    expect(Math.round(celsiusToFahrenheit(20)!)).toBe(68);
  });

  it("handles undefined and NaN gracefully", () => {
    expect(celsiusToFahrenheit(undefined)).toBeUndefined();
    expect(celsiusToFahrenheit(Number.NaN)).toBeUndefined();
  });
});

function checkJsUndeclared(filePath: string): string[] {
  const tscBin = join(__dirname, "../node_modules/typescript/bin/tsc");
  try {
    execFileSync(
      process.execPath,
      [tscBin, "--noEmit", "--allowJs", "--checkJs", "--target", "ES2022", "--module", "ESNext", filePath],
      { cwd: tmpdir(), encoding: "utf8", stdio: "pipe" },
    );
    return [];
  } catch (err) {
    const out =
      err && typeof err === "object" && "stdout" in err
        ? String((err as { stdout?: unknown }).stdout ?? "")
        : "";
    const undeclared = out
      .split(/\r?\n/)
      .filter((line) => /error TS(2304|2552):/.test(line));
    if (undeclared.length === 0 && /error TS5\d+:/.test(out)) {
      throw new Error(`tsc configuration error:\n${out}`);
    }
    return undeclared;
  }
}

describe("app.js scope & syntax", () => {
  it("has no undeclared variable references in app.js", () => {
    const filePath = join(__dirname, "../public/app.js");
    expect(checkJsUndeclared(filePath)).toEqual([]);
  });

  it("detects missing currentLocation declaration as an error (red/green regression test)", () => {
    const filePath = join(__dirname, "../public/app.js");
    const source = readFileSync(filePath, "utf8");
    // Simulate the bug where let currentLocation was missing
    const buggySource = source.replace(/let currentLocation;\r?\n/, "");
    expect(buggySource).not.toContain("let currentLocation;");

    const dir = mkdtempSync(join(tmpdir(), "gomac-render-ts-"));
    const tempFile = join(dir, "app.js");
    try {
      writeFileSync(tempFile, buggySource, "utf8");
      const errors = checkJsUndeclared(tempFile);
      expect(errors.some((msg) => msg.includes("currentLocation"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("safely handles undefined locationInfo with defined position (regression test)", () => {
    const position = { latitude: 41.3, longitude: -72.9, coarse: true };
    expect(locationLinkHtml(undefined, position)).toBe("");

    const link = locationLinkHtml({ label: "Near Philadelphia, PA" }, position);
    expect(link).toContain(`href="${googleMapsUrl(position.latitude, position.longitude)}"`);
    expect(link).toContain("Near Philadelphia, PA ↗</a>");

    // Without coordinates, renders plain escaped label without a link
    expect(locationLinkHtml({ label: "Philly & Co" }, undefined)).toBe('<div class="wx-location">Philly &amp; Co</div>');
  });
});

describe("floatingDialRotation", () => {
  it("keeps North at 12 o'clock when heading is 0°", () => {
    expect(floatingDialRotation(0)).toBe(0);
  });

  it("counter-rotates dial so heading is at top (12 o'clock)", () => {
    // Heading 90° (East): dial rotates -90° (270°), bringing E to 12 o'clock
    expect(floatingDialRotation(90)).toBe(270);
    // Heading 180° (South): dial rotates -180° (180°), bringing S to 12 o'clock
    expect(floatingDialRotation(180)).toBe(180);
    // Heading 270° (West): dial rotates -270° (90°), bringing W to 12 o'clock
    expect(floatingDialRotation(270)).toBe(90);
    // Heading 45° (NE): dial rotates 315°
    expect(floatingDialRotation(45)).toBe(315);
  });

  it("handles undefined and NaN gracefully by defaulting to 0", () => {
    expect(floatingDialRotation(undefined)).toBe(0);
    expect(floatingDialRotation(Number.NaN)).toBe(0);
  });
});

describe("index.html card layout", () => {
  it("has Location card and has removed Position card", () => {
    const html = readFileSync(join(__dirname, "../public/index.html"), "utf8");
    expect(html).toContain("Location");
    expect(html).not.toContain("Position");
    expect(html).not.toContain("positionBody");
    expect(html).not.toContain("positionMeta");
  });

  it("includes hamburger menu with links to Docs and GitHub", () => {
    const html = readFileSync(join(__dirname, "../public/index.html"), "utf8");
    expect(html).toContain('id="menuToggle"');
    expect(html).toContain('id="navDropdown"');
    expect(html).toContain('href="https://www.scottkirvan.com/GOMAC/"');
    expect(html).toContain('href="https://github.com/ScottKirvan/GOMAC"');
  });
});

describe("buildAltitudeTapeSvg", () => {
  it("renders unknown altitude as em dash rather than 0 ft when altitudeM is undefined or NaN", () => {
    expect(metersToFeet(undefined)).toBe(0);
    const svg = buildAltitudeTapeSvg(undefined);
    expect(svg).toContain('aria-label="Altitude unknown"');
    expect(svg).toContain(">—</text>");
    expect(svg).not.toContain('aria-label="Altitude 0 ft"');
  });

  it("converts meters to feet and centers the readout box", () => {
    // 1000 m ≈ 3281 ft
    const svg = buildAltitudeTapeSvg(1000);
    expect(svg).toContain('aria-label="Altitude 3281 ft"');
    expect(svg).toContain(">3281</text>");
    expect(svg).toContain(">3k</text>");
    expect(svg).toContain(">3.5k</text>");
  });
});

describe("connectivity helpers", () => {
  it("maps latency ms to green -> amber -> red scale", () => {
    expect(latencyColor(20)).toBe("#4caf50");
    expect(latencyColor(120)).toBe("#ffc107");
    expect(latencyColor(300)).toBe("#f44336");
  });

  it("splits WAN targets from local gateway latency and drops failed gateway RTT", () => {
    const res = summarizeConnectivityTargets({
      gateway: { rttMs: 2, success: true },
      "1.1.1.1": { rttMs: 36, success: true },
      "8.8.8.8": { rttMs: 44, success: true },
    });
    expect(res.gatewayRttMs).toBe(2);
    expect(res.wanRttMs).toBe(40);

    const failedGw = summarizeConnectivityTargets({
      gateway: { rttMs: 0, success: false },
      "1.1.1.1": { rttMs: 36, success: true },
    });
    expect(failedGw.gatewayRttMs).toBeUndefined();
    expect(failedGw.gatewaySuccess).toBe(false);
  });

  it("renders Pingd-style success sweep and gap shading", () => {
    const t0 = 1_700_000_000_000;
    const svg = buildPingSuccessSvg([
      { t: t0, successPct: 100 },
      { t: t0 + 60_000, successPct: 100 },
      // 5 minute gap (> 150s)
      { t: t0 + 360_000, successPct: 67 },
      { t: t0 + 420_000, successPct: 100 },
    ]);
    expect(svg).toContain('id="connSuccessSweep"');
    expect(svg).toContain("<rect ");
  });

  it("renders threshold-colored latency chart with min/max summary", () => {
    const t0 = 1_700_000_000_000;
    const chart = buildLatencyChart([
      { t: t0, avgRttMs: 25 },
      { t: t0 + 60_000, avgRttMs: 280 },
    ]);
    expect(chart).toBeDefined();
    expect(chart?.minMs).toBe(25);
    expect(chart?.maxMs).toBe(280);
    expect(chart?.svg).toContain("<line ");
  });

  it("renders SSID, signal, and hotspot pill privately and hides WiFi link on public snapshot", () => {
    const html = connectivityWifiHtml(
      { ssid: "Skynet", signalDbm: -53, apClients: 1 },
      { wifiUrl: "https://theflea:9090/wifi", isPublic: false },
    );
    expect(html).toContain('href="https://theflea:9090/wifi"');
    expect(html).toContain("Skynet ↗</a>");
    expect(html).toContain("-53 dBm");
    expect(html).toContain("1 on hotspot");

    expect(connectivityWifiHtml({ ssid: "Skynet" }, { wifiUrl: "https://theflea:9090/wifi", isPublic: true })).toBe("");
  });

  it("renders Starlink dish state, warnings, and metrics", () => {
    const html = starlinkSectionHtml(
      {
        available: true,
        state: "NO_DOWNLINK",
        latencyMs: 52,
        pingDropPct: 30,
        downlinkMbps: 0.21,
        uplinkMbps: 0.12,
        obstructedPct: 2.4,
        heating: true,
        alerts: ["is_heating", "thermal_throttle"],
        downloadTodayMb: 2048,
        uploadTodayMb: 512,
        history: [
          { t: 1_700_000_000_000, latencyMs: 40, pingDropPct: 0 },
          { t: 1_700_000_300_000, latencyMs: 52, pingDropPct: 30 },
        ],
      },
      { starlinkW: 65 },
    );
    expect(html).toContain("Starlink · NO_DOWNLINK · 65W");
    expect(html).toContain("HEATING");
    expect(html).not.toContain("is_heating");
    expect(html).toContain('<span class="status-pill warn"><span class="dot"></span>thermal_throttle</span>');
    expect(html).toContain("↓0.2 / ↑0.1 Mbps");
    expect(html).toContain("2.0 GB");
    expect(html).toContain('id="starlinkSuccessSweep"');
    // Steady/change-only dish history should not shade gaps as outages
    expect(html).not.toContain("<rect ");

    const offlineHtml = starlinkSectionHtml(
      { available: false, state: "CONNECTED", latencyMs: 40, downlinkMbps: 100, history: [] },
      { starlinkW: 40 },
    );
    expect(offlineHtml).toContain("Starlink · OFFLINE");
    expect(offlineHtml).not.toContain("CONNECTED");
    expect(offlineHtml).not.toContain("Mbps");
  });

  it("prefers 1-minute windowed Starlink fields and renders 15-minute outage summaries", () => {
    // Renders even when state1m alone is present
    const stateOnly = starlinkSectionHtml({ state1m: "OBSTRUCTED" }, {});
    expect(stateOnly).toContain("Starlink · OBSTRUCTED");
    expect(stateOnly).toContain("status-pill warn");

    // Prefers state1m, latencyMs1m, pingDropPct1m over single-instant values
    const html = starlinkSectionHtml(
      {
        state: "NO_DOWNLINK",
        state1m: "CONNECTED",
        latencyMs: 99,
        latencyMs1m: 41,
        pingDropPct: 100,
        pingDropPct1m: 0.5,
        outages15mCount: 4,
        outages15mS: 6.2,
        outages15mByCause: { OBSTRUCTED: { count: 3, s: 5.4 }, NO_DOWNLINK: { count: 1, s: 0.8 } },
        history: [],
      },
      {},
    );
    expect(html).toContain("Starlink · CONNECTED");
    expect(html).not.toContain("NO_DOWNLINK");
    expect(html).toContain("41ms");
    expect(html).toContain("1m avg");
    expect(html).toContain("0.5% drop (1m)");
    expect(html).toContain("4 dropouts · 6.2s offline / 15 min (obstruction)");

    expect(formatStarlinkOutages15m({ outages15mCount: 1, outages15mS: 0.4 })).toBe("1 dropout · 0.4s offline / 15 min");
    expect(formatStarlinkOutages15m({ outages15mCount: 2, outages15mS: 12.7 })).toBe("2 dropouts · 13s offline / 15 min");
    expect(formatStarlinkOutages15m(undefined)).toBe("");
    expect(formatStarlinkOutages15m({ outages15mCount: 0, outages15mByCause: {} })).toBe("No dropouts / 15 min");
  });
});

describe("effective driving wind", () => {
  it("returns undefined / empty string when parked or missing inputs", () => {
    const wx = { windSpeedKph: 20, windDirectionDeg: 0, windMode: "true" };
    expect(computeEffectiveWind(wx, 0.5, 0)).toBeUndefined();
    expect(effectiveWindHtml(wx, 0.5, 0)).toBe("");
    expect(computeEffectiveWind(wx, 25, undefined)).toBeUndefined();
  });

  it("computes headwind, tailwind, and crosswind from true ambient wind", () => {
    // Driving north (0 deg) at 26.8224 m/s (60 mph) into a 16.0934 km/h (10 mph) north wind -> 70 mph airspeed
    const head = computeEffectiveWind({ windSpeedKph: 16.0934, windDirectionDeg: 0, windMode: "true" }, 26.8224, 0);
    expect(head?.headwindMph).toBeCloseTo(10, 1);
    expect(head?.airspeedMph).toBeCloseTo(70, 1);
    expect(head?.airspeedDirectionDeg).toBeCloseTo(0, 1);
    expect(effectiveWindHtml({ windSpeedKph: 16.0934, windDirectionDeg: 0 }, 26.8224, 0)).toBe(
      'Airspeed <span class="v">70</span> mph, 000° · +10 headwind',
    );

    // Same wind from south (180 deg) -> 10 mph tailwind, 50 mph airspeed, still coming from 000°
    expect(effectiveWindHtml({ windSpeedKph: 16.0934, windDirectionDeg: 180 }, 26.8224, 0)).toBe(
      'Airspeed <span class="v">50</span> mph, 000° · 10 tailwind',
    );

    // Pure crosswind from east (90 deg) while driving north (0 deg) -> airspeed angled ~9° east
    const xwindHtml = effectiveWindHtml({ windSpeedKph: 16.0934, windDirectionDeg: 90 }, 26.8224, 0);
    expect(xwindHtml).toContain("009°");
    expect(xwindHtml).toContain("0 headwind");
    expect(xwindHtml).toContain("10 xwind");
  });

  it("uses apparent wind directly when an onboard sensor is active", () => {
    // Driving at 60 mph (96.56 kph), apparent headwind sensor reads 112.65 kph (70 mph) straight ahead (0 deg)
    const eff = computeEffectiveWind({ windSpeedKph: 112.654, windDirectionDeg: 0, windMode: "apparent" }, 26.8224, 123);
    expect(eff?.airspeedMph).toBeCloseTo(70, 1);
    expect(eff?.headwindMph).toBeCloseTo(10, 1);
    expect(eff?.airspeedDirectionDeg).toBeCloseTo(123, 1);
  });
});
