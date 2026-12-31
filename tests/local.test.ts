import { describe, expect, it } from "vitest";
import { localForecastUrl, parseLocalForecast } from "../src/data/localForecast";
import { nightBands, precipOnset, totalBetween, totalOver } from "../src/lib/forecast";
import { formatTime } from "../src/lib/time";
import fixture from "./fixtures/openmeteo_local.json";

const iso = (s: number) => new Date(s * 1000).toISOString().slice(0, 16) + "Z";

describe("localForecastUrl", () => {
  const q = new URL(localForecastUrl(35.07, -90.03)).searchParams;
  it("asks for 15-minute and hourly data plus sun times, in US units", () => {
    expect(q.get("minutely_15")).toBe("temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,pressure_msl,snowfall");
    expect(q.get("hourly")).toContain("precipitation_probability");
    expect(q.get("hourly")).toContain("weather_code,is_day");
    expect(q.get("minutely_15")).not.toContain("weather_code");
    expect(q.get("daily")).toBe("sunrise,sunset");
    expect(q.get("timeformat")).toBe("unixtime");
    expect([q.get("precipitation_unit"), q.get("wind_speed_unit"), q.get("temperature_unit")]).toEqual(["inch", "mph", "fahrenheit"]);
  });
});

describe("parseLocalForecast (saved response)", () => {
  const f = parseLocalForecast(fixture);
  it("has a 24-hour series at 15-minute steps", () => {
    expect(f.fine.time).toHaveLength(97);
    expect(iso(f.fine.time[0])).toBe("2026-12-27T01:30Z");
    expect(iso(f.fine.time[96])).toBe("2026-12-28T01:30Z");
    expect(f.fine.time[1] - f.fine.time[0]).toBe(900);
  });
  it("has a 7-day series at hourly steps", () => {
    expect(f.hourly.time).toHaveLength(169);
    expect(f.hourly.time[1] - f.hourly.time[0]).toBe(3600);
  });
  it("converts pressure to inHg and keeps the other requested units", () => {
    expect(f.fine.pressure[0]).toBeCloseTo(30.15, 2); // 1021.0 hPa
    expect(f.fine.temp[0]).toBe(50.2);
    expect(f.fine.wind[0]).toBe(11);
    expect(f.fine.gust[0]).toBe(19.5);
    expect(f.hourly.precip[3]).toBe(0.043);
    expect(f.hourly.chance[4]).toBe(74);
  });
  it("has no precipitation probability at 15-minute steps (it is hourly only)", () => {
    expect(f.fine.chance.every((v) => v === null)).toBe(true);
  });
  it("reads sunrise and sunset as true instants (7:06 AM and 4:55 PM Central on Dec 27)", () => {
    const day = f.sun.find((d) => iso(d.rise).startsWith("2026-12-27"))!;
    expect(formatTime(new Date(day.rise * 1000))).toBe("7:06 AM CST");
    expect(formatTime(new Date(day.set * 1000))).toBe("4:55 PM CST");
    expect(f.sun).toHaveLength(9);
  });
});

describe("parseLocalForecast safety", () => {
  const block = (extra: object = {}) => ({ time: [0, 900, 1800], precipitation: [0, 0.1, 0.2], ...extra });
  const hourly = { time: [0, 3600], precipitation: [0, 0.1] };
  const wrap = (m15: object, units: object) => ({ minutely_15: m15, minutely_15_units: units, hourly, hourly_units: { precipitation: "inch" } });
  it("nulls a variable whose unit is not the one requested", () => {
    expect(parseLocalForecast(wrap(block(), { precipitation: "inch" })).fine.precip).toEqual([0, 0.1, 0.2]);
    expect(parseLocalForecast(wrap(block(), { precipitation: "mm" })).fine.precip).toEqual([null, null, null]);
  });
  it("rejects a series whose time step is not the expected one", () => {
    expect(() => parseLocalForecast(wrap(block({ time: [0, 900, 2700] }), {}))).toThrow("time step");
    expect(() => parseLocalForecast(wrap({ time: [0, 3600, 7200] }, {}))).toThrow("time step");
  });
  it("throws on error responses, surfacing the reason", () => {
    expect(() => parseLocalForecast({ error: true, reason: "Daily API request limit exceeded." })).toThrow("Daily API request limit");
    expect(() => parseLocalForecast(null)).toThrow();
  });
  it("drops sun entries that are missing or out of order", () => {
    const f = parseLocalForecast({ ...wrap(block(), {}), daily: { sunrise: [100, null, 900], sunset: [500, 700, 800] } });
    expect(f.sun).toEqual([{ rise: 100, set: 500 }]);
  });
});

describe("totalOver", () => {
  it("sums the next N intervals, excluding the one already ended", () => {
    expect(totalOver([9, 0.1, 0.2, 0.3, 0.4, 5], 4)).toBe(1);
    expect(totalOver([9, 0.1, 0.2], 96)).toBe(0.3);
  });
  it("is zero when dry and null when there is no data", () => {
    expect(totalOver([0, 0, 0], 2)).toBe(0);
    expect(totalOver([0, null, null], 2)).toBeNull();
    expect(totalOver([], 4)).toBeNull();
  });
  it("gives consistent totals on real data: 24 h at 15-minute steps is close to 24 h at hourly steps", () => {
    const f = parseLocalForecast(fixture);
    const fine = totalOver(f.fine.precip, 96)!, hourly = totalOver(f.hourly.precip, 24)!;
    expect(fine).toBe(0.325);
    expect(hourly).toBe(0.323);
    expect(Math.abs(fine - hourly)).toBeLessThan(0.02); // two independent series agree
    expect(totalOver(f.fine.precip, 4)!).toBeLessThanOrEqual(totalOver(f.fine.precip, 24)!);
  });
});

describe("precipOnset", () => {
  const time = [0, 900, 1800, 2700];
  it("returns the START of the first measurable interval", () => {
    expect(precipOnset(time, [0, 0, 0.02, 0.1])).toBe(900);
  });
  it("ignores the already-ended first interval, trace amounts, and gaps", () => {
    expect(precipOnset(time, [0.5, 0, 0, 0])).toBeNull();
    expect(precipOnset(time, [0, 0.005, null, 0.009])).toBeNull();
    expect(precipOnset(time, [0, null, 0.01, 0])).toBe(900);
  });
});

describe("nightBands", () => {
  const sun = [{ rise: 100, set: 200 }, { rise: 300, set: 400 }];
  it("returns sunset-to-sunrise spans clipped to the window", () => {
    expect(nightBands(sun, 150, 350)).toEqual([[200, 300]]);
    expect(nightBands(sun, 0, 500)).toEqual([[0, 100], [200, 300], [400, 500]]);
  });
  it("handles windows that start at night or in daytime", () => {
    expect(nightBands(sun, 250, 320)).toEqual([[250, 300]]);
    expect(nightBands(sun, 120, 180)).toEqual([]);
  });
  it("is empty without sun data and tolerates unsorted input", () => {
    expect(nightBands([], 0, 500)).toEqual([]);
    expect(nightBands([sun[1], sun[0]], 150, 350)).toEqual([[200, 300]]);
  });
  it("on real data, the first band of a 24-hour evening window ends at sunrise", () => {
    const f = parseLocalForecast(fixture);
    const bands = nightBands(f.sun, f.fine.time[0], f.fine.time[96]);
    expect(bands.map(([a, b]) => [iso(a), iso(b)])).toEqual([
      ["2026-12-27T01:30Z", "2026-12-27T13:06Z"],
      ["2026-12-27T22:55Z", "2026-12-28T01:30Z"],
    ]);
  });
});

describe("totalBetween", () => {
  const time = [100, 200, 300, 400];
  it("sums intervals ending after the start and at or before the end", () => {
    expect(totalBetween(time, [1, 2, 4, 8], 100, 300)).toBe(6);
    expect(totalBetween(time, [1, 2, 4, 8], 0, 1000)).toBe(15);
  });
  it("is null when nothing in the window has data", () => {
    expect(totalBetween(time, [1, 2, 4, 8], 400, 900)).toBeNull();
    expect(totalBetween(time, [1, null, null, 8], 100, 300)).toBeNull();
  });
  it("lets a 3-day total be built that is never below the 24-hour total", () => {
    const f = parseLocalForecast(fixture);
    const day1 = totalOver(f.fine.precip, 96)!;
    const later = totalBetween(f.hourly.time, f.hourly.precip, f.fine.time[96], f.fine.time[0] + 72 * 3600)!;
    expect(later).toBeGreaterThanOrEqual(0);
    expect(day1 + later).toBeGreaterThanOrEqual(day1);
  });
});
