import { afterEach, describe, expect, it } from "vitest";
import { moonPhase, uvCategory } from "../src/lib/sky";
import { parseSky, skyToday, skyUrl } from "../src/data/outlook";
import { parseCurrents, parseHistory } from "../src/data/observations";
import { bannerText, sunText, visibilityText } from "../src/ui/conditions";
import { splitBySnow } from "../src/lib/forecast";
import { conditionLabel, iconKey } from "../src/ui/icons";
import { hourLabel } from "../src/lib/time";
import { localForecastUrl, parseLocalForecast } from "../src/data/localForecast";
import { setDisplayZone } from "../src/lib/time";

describe("moonPhase", () => {
  // Checked against two eclipses, whose times are known exactly: a solar eclipse is a new moon, a lunar eclipse a full moon.
  it("is new at the 8 April 2024 solar eclipse", () => {
    const m = moonPhase(new Date("2024-04-08T18:21:00Z"));
    expect(m.name).toBe("New moon");
    expect(m.illumination).toBeLessThan(0.02);
  });
  it("is full at the 14 March 2025 lunar eclipse", () => {
    const m = moonPhase(new Date("2025-03-14T06:55:00Z"));
    expect(m.name).toBe("Full moon");
    expect(m.illumination).toBeGreaterThan(0.98);
  });
  it("names the quarters and the phases between, in order through one cycle", () => {
    const start = Date.parse("2024-04-08T18:21:00Z"), day = 86_400_000;
    const at = (d: number) => moonPhase(new Date(start + d * day)).name;
    expect([3.5, 7.4, 11, 14.8, 18.5, 22.1, 26].map(at)).toEqual(
      ["Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"]);
  });
  it("is about half lit at the quarters and stays within 0 to 1", () => {
    const q = moonPhase(new Date(Date.parse("2024-04-08T18:21:00Z") + 7.38 * 86_400_000));
    expect(q.illumination).toBeGreaterThan(0.45);
    expect(q.illumination).toBeLessThan(0.55);
    for (let d = 0; d < 60; d += 1.7) {
      const m = moonPhase(new Date(Date.UTC(1999, 0, 1) + d * 86_400_000)); // before the reference date too
      expect(m.fraction).toBeGreaterThanOrEqual(0); expect(m.fraction).toBeLessThan(1);
      expect(m.illumination).toBeGreaterThanOrEqual(0); expect(m.illumination).toBeLessThanOrEqual(1);
    }
  });
});

describe("uvCategory", () => {
  it("uses the WHO bands", () => {
    expect([0, 2, 3, 5, 6, 7, 8, 10, 11, 14].map(uvCategory)).toEqual(
      ["Low", "Low", "Moderate", "Moderate", "High", "High", "Very high", "Very high", "Extreme", "Extreme"]);
  });
  it("rounds to the nearest whole index first, as published", () => {
    expect(uvCategory(2.4)).toBe("Low");
    expect(uvCategory(2.5)).toBe("Moderate");
  });
});

describe("sun and UV data", () => {
  afterEach(() => { setDisplayZone("America/Chicago"); });
  // Constructed to the documented shape; the sunrise and sunset instants are real values from the saved forecast response.
  const sample = { daily: { time: [1798351200, 1798437600, 1798524000], sunrise: [1798376817, 1798463235, 1798549650], sunset: [1798412138, 1798498576, 1798585015], uv_index_max: [2.65, 3.1, null] } };
  it("asks for sun times and UV in the place's zone", () => {
    const q = new URL(skyUrl(40.7, -74, "America/New_York")).searchParams;
    expect(q.get("daily")).toBe("sunrise,sunset,uv_index_max");
    expect(q.get("timezone")).toBe("America/New_York");
  });
  it("reads each day and finds today by the local calendar", () => {
    const days = parseSky(sample);
    expect(days[1]).toEqual({ start: 1798437600, sunrise: 1798463235, sunset: 1798498576, uvMax: 3.1 });
    expect(days[2].uvMax).toBeNull();
    expect(skyToday(days, new Date("2026-12-27T20:00:00Z"))?.start).toBe(1798351200); // 2 PM CST on Dec 27
    expect(skyToday(days, new Date("2026-12-28T05:30:00Z"))?.start).toBe(1798351200); // 11:30 PM CST, still Dec 27
    expect(skyToday(days, new Date("2026-12-28T06:30:00Z"))?.start).toBe(1798437600); // 12:30 AM CST on Dec 28
    expect(skyToday(days, new Date("2027-03-01T00:00:00Z"))).toBeNull();
  });
  it("drops sun times that are missing or out of order, and impossible UV values", () => {
    const d = parseSky({ daily: { time: [1, 2, 3], sunrise: [100, 500, null], sunset: [50, 900, 800], uv_index_max: [-1, 99, 11.2] } });
    expect(d.map((x) => [x.sunrise, x.sunset])).toEqual([[null, null], [500, 900], [null, null]]);
    expect(d.map((x) => x.uvMax)).toEqual([null, null, 11.2]);
  });
  it("tolerates a response missing the UV field entirely", () => {
    expect(parseSky({ daily: { time: [1], sunrise: [10], sunset: [20] } })[0]).toEqual({ start: 1, sunrise: 10, sunset: 20, uvMax: null });
  });
  it("throws on an error response", () => {
    expect(() => parseSky({ error: true, reason: "Daily API request limit exceeded." })).toThrow("Daily API request limit");
    expect(() => parseSky(null)).toThrow();
  });
});

describe("humidity, dew point, feels-like, and visibility from the station feed", () => {
  // Values as returned by the live feed for Nashville on 28 Dec 2026.
  const row = { station: "BNA", network: "TN_ASOS", utc_valid: "2026-12-28T21:53:00Z", local_valid: "2026-12-28T15:53:00", tmpf: 43, dwpf: 31, relh: 62.29345, feel: 41.26356, vsby: 10, sknt: 3 };
  it("reads the extra fields", () => {
    const o = parseCurrents({ data: [row] }).get("BNA")!.obs;
    expect([o.tempF, o.feelsF, o.dewF, o.visMi]).toEqual([43, 41.26356, 31, 10]);
    expect(o.humidity).toBeCloseTo(62.3, 1);
  });
  it("keeps them null when a report omits them, as five-minute reports do", () => {
    const o = parseHistory({ data: [{ utc_valid: "2026-12-28T22:00Z", tmpf: null, dwpf: null, relh: null, feel: null, vsby: 10 }] })[0];
    expect([o.tempF, o.feelsF, o.dewF, o.humidity, o.visMi]).toEqual([null, null, null, null, 10]);
  });
  it("gives the zone once for sunrise and sunset, unless they differ", () => {
    expect(sunText("7:07 AM CST", "4:55 PM CST")).toBe("7:07 AM – 4:55 PM CST");
    expect(sunText("1:58 AM CST", "6:02 PM CDT")).toBe("1:58 AM CST – 6:02 PM CDT");
  });
  it("formats visibility with more precision when it is low", () => {
    expect(visibilityText(10)).toBe("10 mi");
    expect(visibilityText(3)).toBe("3 mi");
    expect(visibilityText(2.5)).toBe("2.5 mi");
    expect(visibilityText(2)).toBe("2 mi");
    expect(visibilityText(0.75)).toBe("0.75 mi");
    expect(visibilityText(0.5)).toBe("0.5 mi");
    expect(visibilityText(0.25)).toBe("0.25 mi");
  });
});

describe("rain versus snow", () => {
  it("marks an interval as snow when any snowfall is forecast in it", () => {
    const s = splitBySnow([0, 0.1, 0.05, 0.2, null], [0, 0, 0.4, 1.5, null]);
    expect(s.rain).toEqual([0, 0.1, null, null, null]);
    expect(s.snowy).toEqual([null, null, 0.05, 0.2, null]);
    expect(s.anySnow).toBe(true);
  });
  it("treats everything as rain when there is no snowfall data", () => {
    const s = splitBySnow([0, 0.1, 0.2], [null, null, null]);
    expect(s.rain).toEqual([0, 0.1, 0.2]);
    expect(s.anySnow).toBe(false);
    expect(splitBySnow([0.1], []).anySnow).toBe(false);
  });
  it("does not call a dry interval snow", () => {
    expect(splitBySnow([0], [0.1]).anySnow).toBe(false);
  });
  it("requests snowfall by default, and can leave it out for the fallback request", () => {
    expect(new URL(localForecastUrl(35, -90)).searchParams.get("minutely_15")).toContain("snowfall");
    expect(new URL(localForecastUrl(35, -90)).searchParams.get("hourly")).toContain("snowfall");
    expect(new URL(localForecastUrl(35, -90, "America/Chicago", false)).search).not.toContain("snowfall");
    expect(new URL(localForecastUrl(35, -90, "America/Chicago", false)).search).not.toContain("weather_code");
  });
  it("reads snowfall when present and in inches, and blanks it otherwise", () => {
    const base = (unit: string | null) => ({
      minutely_15: { time: [0, 900], precipitation: [0, 0.1], ...(unit ? { snowfall: [0, 0.7] } : {}) },
      minutely_15_units: { precipitation: "inch", ...(unit ? { snowfall: unit } : {}) },
      hourly: { time: [0, 3600], precipitation: [0, 0.1] }, hourly_units: { precipitation: "inch" },
    });
    expect(parseLocalForecast(base("inch")).fine.snow).toEqual([0, 0.7]);
    expect(parseLocalForecast(base("cm")).fine.snow).toEqual([null, null]);
    expect(parseLocalForecast(base(null)).fine.snow).toEqual([null, null]);
    expect(parseLocalForecast(base(null)).fine.precip).toEqual([0, 0.1]);
  });
});

describe("conditions banner", () => {
  const ob = (extra: object) => ({ time: new Date(), windFromDeg: null, windMph: null, gustMph: null, pressureInHg: null, tempF: null, feelsF: null, dewF: null, humidity: null, visMi: null, ...extra });
  it("gives temperature and wind on one line", () => {
    expect(bannerText([ob({ tempF: 43.4, windFromDeg: 45, windMph: 5.2 })])).toBe("43°F · NE 5 mph");
    expect(bannerText([ob({ tempF: 91, windFromDeg: 315, windMph: 20, gustMph: 35 })])).toBe("91°F · NW 20 mph G35");
    expect(bannerText([ob({ tempF: 30, windMph: 0 })])).toBe("30°F · Calm");
  });
  it("takes each value from the newest report that has it", () => {
    expect(bannerText([ob({ windFromDeg: 180, windMph: 8 }), ob({ tempF: 51 })])).toBe("51°F · S 8 mph");
  });
  it("shows what it has, and says so when there is nothing", () => {
    expect(bannerText([ob({ tempF: 51 })])).toBe("51°F");
    expect(bannerText([ob({})])).toBe("No report");
    expect(bannerText([])).toBe("No report");
  });
});

describe("sky condition icons", () => {
  afterEach(() => { setDisplayZone("America/Chicago"); });
  it("shows the moon in place of the sun at night, for all three sun-bearing skies", () => {
    expect([iconKey(0, true), iconKey(0, false)]).toEqual(["clear", "clear-night"]);
    expect([iconKey(1, true), iconKey(1, false)]).toEqual(["mostly", "mostly-night"]);
    expect([iconKey(2, true), iconKey(2, false)]).toEqual(["partly", "partly-night"]);
  });
  it("uses a different icon for each of the four sky levels", () => {
    expect(new Set([0, 1, 2, 3].map((c) => iconKey(c))).size).toBe(4);
    expect([0, 1, 2, 3].map((c) => conditionLabel(c))).toEqual(["Sunny", "Mostly sunny", "Mostly cloudy", "Cloudy"]);
    expect([0, 1, 2, 3].map((c) => conditionLabel(c, false))).toEqual(["Clear", "Mostly clear", "Mostly cloudy", "Cloudy"]);
  });
  it("uses the same icon day and night for everything else", () => {
    for (const code of [3, 45, 61, 66, 71, 95]) expect(iconKey(code, false)).toBe(iconKey(code, true));
    expect(iconKey(3, false)).toBe("cloudy");
  });
  it("defaults to the daytime icon, and to 'unknown' without a code", () => {
    expect(iconKey(0)).toBe("clear");
    expect(iconKey(null, false)).toBe("unknown");
  });
  it("reads hourly sky condition and day/night, without requiring a unit label", () => {
    const f = parseLocalForecast({
      minutely_15: { time: [0, 900], precipitation: [0, 0] }, minutely_15_units: { precipitation: "inch" },
      hourly: { time: [0, 3600, 7200], precipitation: [0, 0, 0], weather_code: [0, 2, 61], is_day: [1, 0, 0] },
      hourly_units: { precipitation: "inch", weather_code: "wmo code", is_day: "" },
    });
    expect(f.hourly.code).toEqual([0, 2, 61]);
    expect(f.hourly.isDay).toEqual([1, 0, 0]);
    expect(f.fine.code).toEqual([null, null]); // 15-minute data carries no sky condition
  });
  it("labels hours in the place's time zone", () => {
    const t = new Date("2026-12-31T21:00:00Z");
    expect(hourLabel(t)).toBe("3 PM");
    setDisplayZone("America/New_York");
    expect(hourLabel(t)).toBe("4 PM");
    expect(hourLabel(new Date("2026-12-31T05:00:00Z"))).toBe("12 AM");
  });
});
