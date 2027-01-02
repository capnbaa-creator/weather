import { describe, expect, it } from "vitest";
import { BEST_MATCH, interpolateFine, LOCAL_MODELS, localForecastUrl, modelLabel, parseLocalForecast, readModelChoice, type ForecastSeries } from "../src/data/localForecast";
import recorded from "./fixtures/openmeteo_local.json";

// Constructed responses (not recorded): the service refuses requests from the build machine, so the
// single-model formats are exercised with made-up values in the documented layout.
const T0 = 1_800_000_000; // on the hour
const hours = (n: number) => Array.from({ length: n }, (_, i) => T0 + i * 3600);
const single = (opts: { suffix?: string; hoursOfData?: number; fine?: boolean } = {}) => {
  const sfx = opts.suffix ?? "", n = 169, upto = opts.hoursOfData ?? n;
  const vals = (f: (i: number) => number) => hours(n).map((_, i) => (i < upto ? f(i) : null));
  const j: any = {
    hourly_units: { time: "unixtime", [`temperature_2m${sfx}`]: "°F", [`precipitation${sfx}`]: "inch", [`wind_speed_10m${sfx}`]: "mp/h", [`wind_gusts_10m${sfx}`]: "mp/h", [`pressure_msl${sfx}`]: "hPa" },
    hourly: { time: hours(n), [`temperature_2m${sfx}`]: vals((i) => 40 + i), [`precipitation${sfx}`]: vals((i) => (i === 2 ? 0.4 : 0)), [`wind_speed_10m${sfx}`]: vals(() => 8), [`wind_gusts_10m${sfx}`]: vals(() => 15), [`pressure_msl${sfx}`]: vals(() => 1016) },
    daily: { sunrise: [T0 + 3600], sunset: [T0 + 40000] },
  };
  if (opts.fine) {
    const t = Array.from({ length: 97 }, (_, i) => T0 + i * 900);
    j.minutely_15_units = { time: "unixtime", [`temperature_2m${sfx}`]: "°F", [`precipitation${sfx}`]: "inch" };
    j.minutely_15 = { time: t, [`temperature_2m${sfx}`]: t.map(() => 41), [`precipitation${sfx}`]: t.map(() => 0.01) };
  }
  return j;
};

describe("model choice", () => {
  it("offers the automatic blend first, then each model, with AI models marked", () => {
    expect(LOCAL_MODELS[0]).toMatchObject({ id: BEST_MATCH, label: "Best match" });
    expect(LOCAL_MODELS.map((m) => m.label)).toEqual(["Best match", "HRRR", "RRFS", "NBM", "GFS", "ECMWF", "AIFS", "AIGFS"]);
    expect(LOCAL_MODELS.filter((m) => m.note.includes("(AI)")).map((m) => m.label)).toEqual(["AIFS", "AIGFS"]);
  });
  it("falls back to the blend for a missing or unknown stored choice", () => {
    expect(readModelChoice(null)).toBe(BEST_MATCH);
    expect(readModelChoice("retired_model")).toBe(BEST_MATCH);
    expect(readModelChoice("gfs_global")).toBe("gfs_global");
    expect(modelLabel("gfs_global")).toBe("GFS");
    expect(modelLabel("nonsense")).toBe("Best match");
  });
  it("names the model in the request only when one is chosen", () => {
    expect(new URL(localForecastUrl(35, -90)).searchParams.has("models")).toBe(false);
    expect(new URL(localForecastUrl(35, -90, "America/Chicago", true, BEST_MATCH)).searchParams.has("models")).toBe(false);
    expect(new URL(localForecastUrl(35, -90, "America/Chicago", true, "ncep_hrrr_conus")).searchParams.get("models")).toBe("ncep_hrrr_conus");
  });
});

describe("parseLocalForecast with a named model", () => {
  it("leaves the automatic blend exactly as before (recorded response)", () => {
    const a = parseLocalForecast(recorded), b = parseLocalForecast(recorded, BEST_MATCH);
    expect(b.hourly).toEqual(a.hourly);
    expect(a.fineInterpolated).toBe(false);
    expect(a.horizon).toBe(a.hourly.time[a.hourly.time.length - 1]);
  });
  it("reads variables labeled plainly or with the model's name added", () => {
    const plain = parseLocalForecast(single({ fine: true }), "gfs_global");
    const tagged = parseLocalForecast(single({ fine: true, suffix: "_gfs_global" }), "gfs_global");
    expect(plain.hourly.temp.slice(0, 3)).toEqual([40, 41, 42]);
    expect(tagged.hourly).toEqual(plain.hourly);
    expect(tagged.fine).toEqual(plain.fine);
    expect(plain.hourly.pressure[0]).toBeCloseTo(1016 * 0.02953, 3);
  });
  it("does not read another model's columns", () => {
    expect(() => parseLocalForecast(single({ suffix: "_ecmwf_ifs025" }), "gfs_global")).toThrow(/GFS has no forecast/);
  });
  it("reports how far ahead a short-range model reaches", () => {
    const f = parseLocalForecast(single({ hoursOfData: 49, fine: true }), "ncep_hrrr_conus");
    expect(f.horizon).toBe(T0 + 48 * 3600);
    expect(f.hourly.temp[48]).toBe(88);
    expect(f.hourly.temp[49]).toBeNull();
  });
  it("uses the model's own 15-minute data when it has some", () => {
    const f = parseLocalForecast(single({ fine: true }), "ncep_hrrr_conus");
    expect(f.fineInterpolated).toBe(false);
    expect(f.fine.temp[5]).toBe(41);
  });
  it("works the 15-minute view out from hourly values when the model supplies none", () => {
    const f = parseLocalForecast(single(), "ecmwf_ifs025");
    expect(f.fineInterpolated).toBe(true);
    expect(f.fine.time).toHaveLength(97);
    expect(f.fine.time[1] - f.fine.time[0]).toBe(900);
  });
  it("fails clearly when the model has nothing for the place", () => {
    expect(() => parseLocalForecast(single({ hoursOfData: 0 }), "ncep_rrfs_conus")).toThrow("RRFS has no forecast for this place");
  });
});

describe("interpolateFine", () => {
  const h: ForecastSeries = {
    time: hours(4), temp: [40, 44, null, 50], precip: [0, 0.4, 0.2, null], wind: [8, 12, 12, 12], gust: [10, 10, 10, 10], pressure: [30, 30.04, 30.04, 30.04],
    chance: [10, 20, 30, 40], snow: [0, 0, 0.8, 0], code: [1, 1, 1, 1], isDay: [1, 1, 1, 1],
  };
  const f = interpolateFine(h);
  it("covers the hourly span in quarter-hour steps", () => {
    expect(f.time).toHaveLength(13);
    expect(f.time[12]).toBe(h.time[3]);
  });
  it("draws temperature and wind straight between hourly values, keeping the hourly values themselves", () => {
    expect(f.temp.slice(0, 5)).toEqual([40, 41, 42, 43, 44]);
    expect(f.wind.slice(0, 5)).toEqual([8, 9, 10, 11, 12]);
  });
  it("leaves a gap where an hourly value is missing", () => {
    expect(f.temp.slice(5, 8)).toEqual([null, null, null]); // between 44 and a missing hour
    expect(f.temp[8]).toBeNull();
    expect(f.temp[12]).toBe(50);
  });
  it("shares each hour's precipitation among its four quarter-hours, conserving the total", () => {
    expect(f.precip.slice(1, 5)).toEqual([0.1, 0.1, 0.1, 0.1]);   // the 0.4 in ending at hour 1
    expect(f.precip.slice(5, 9)).toEqual([0.05, 0.05, 0.05, 0.05]);
    expect(f.precip.slice(9, 13)).toEqual([null, null, null, null]);
    const sum = (a: (number | null)[]) => a.reduce((x: number, y) => x + (y ?? 0), 0);
    expect(sum(f.precip.slice(1, 9))).toBeCloseTo(0.6, 9);
    expect(sum(f.snow.slice(5, 9))).toBeCloseTo(0.8, 9);
  });
  it("keeps sky, daylight and chance as hourly-only", () => {
    expect(f.chance.every((v) => v === null)).toBe(true);
    expect(f.code.every((v) => v === null)).toBe(true);
  });
});
