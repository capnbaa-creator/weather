import { describe, expect, it } from "vitest";
import { MODELS, forecastUrl, parseForecast } from "../src/data/openmeteo";
import { accumulate, coverageHours, spreadAt } from "../src/lib/forecast";
import fixture from "./fixtures/openmeteo_models.json";

describe("forecastUrl", () => {
  const u = new URL(forecastUrl(35.07, -90.03));
  it("asks for every model in one request, in US units with unix times", () => {
    expect(u.searchParams.get("models")!.split(",")).toEqual(MODELS.map((m) => m.id));
    expect(u.searchParams.get("precipitation_unit")).toBe("inch");
    expect(u.searchParams.get("wind_speed_unit")).toBe("mph");
    expect(u.searchParams.get("temperature_unit")).toBe("fahrenheit");
    expect(u.searchParams.get("timeformat")).toBe("unixtime");
    expect(u.searchParams.get("forecast_hours")).toBe("168");
  });
});

describe("parseForecast (saved 7-model response)", () => {
  const f = parseForecast(fixture);
  it("has hourly unix times", () => {
    expect(f.time).toHaveLength(168);
    expect(new Date(f.time[0] * 1000).toISOString()).toBe("2026-12-26T01:00:00.000Z");
    expect(f.time[1] - f.time[0]).toBe(3600);
  });
  it("covers every model", () => {
    expect(Object.keys(f.models)).toEqual(MODELS.map((m) => m.id));
  });
  it("converts pressure to inHg and leaves other units as requested", () => {
    const gfs = f.models.gfs_global;
    expect(gfs.pressure[0]).toBeCloseTo(30.35, 2); // 1027.8 hPa
    expect(gfs.wind[0]).toBe(10.4);
    expect(gfs.temp[0]).toBe(43.3);
    expect(gfs.precip[0]).toBe(0);
  });
  it("ends short-range models where their data ends", () => {
    expect(coverageHours(f.models.ncep_hrrr_conus.precip)).toBe(41);
    expect(coverageHours(f.models.ncep_rrfs_conus.precip)).toBe(77);
    expect(coverageHours(f.models.gfs_global.precip)).toBe(167);
    expect(f.models.ncep_hrrr_conus.wind[60]).toBeNull();
  });
  it("reports NBM pressure as missing (the blend has none), not zero", () => {
    expect(f.models.ncep_nbm_conus.pressure.every((v) => v === null)).toBe(true);
    expect(f.models.ncep_nbm_conus.temp[0]).toBe(42.9);
  });
});

describe("parseForecast safety", () => {
  const base = { hourly: { time: [0, 3600], precipitation_gfs_global: [0.1, 0.2] }, hourly_units: { precipitation_gfs_global: "inch" } };
  it("nulls a column whose unit is not the one requested, instead of mislabeling it", () => {
    expect(parseForecast(base).models.gfs_global.precip).toEqual([0.1, 0.2]);
    const mm = { ...base, hourly_units: { precipitation_gfs_global: "mm" } };
    expect(parseForecast(mm).models.gfs_global.precip).toEqual([null, null]);
  });
  it("nulls columns of the wrong length and non-numeric values", () => {
    expect(parseForecast({ ...base, hourly: { ...base.hourly, precipitation_gfs_global: [0.1] } }).models.gfs_global.precip).toEqual([null, null]);
    expect(parseForecast({ ...base, hourly: { ...base.hourly, precipitation_gfs_global: [0.1, "x"] } }).models.gfs_global.precip).toEqual([0.1, null]);
  });
  it("throws on an error response, surfacing the API's reason", () => {
    expect(() => parseForecast({ error: true, reason: "Daily API request limit exceeded." })).toThrow("Daily API request limit");
    expect(() => parseForecast({})).toThrow();
    expect(() => parseForecast(null)).toThrow();
  });
});

describe("accumulate", () => {
  it("starts at zero, excluding the first (already past) hour", () => {
    expect(accumulate([0.5, 0.1, 0, 0.25])).toEqual([0, 0.1, 0.1, 0.35]);
  });
  it("stops where the model stops instead of flat-lining", () => {
    expect(accumulate([0, 0.1, 0.2, null, null])).toEqual([0, 0.1, 0.3, null, null]);
  });
  it("does not accumulate floating-point noise", () => {
    expect(accumulate([0, 0.1, 0.2])).toEqual([0, 0.1, 0.3]);
  });
  it("matches hand totals on real data", () => {
    const f = parseForecast(fixture);
    const total = (id: string) => accumulate(f.models[id].precip).filter((v) => v !== null).pop();
    expect(total("gfs_global")).toBeCloseTo(0.36, 2);
    expect(total("ecmwf_aifs025_single")).toBeCloseTo(0.5, 2);
    expect(total("ncep_nbm_conus")).toBeCloseTo(0.15, 2);
  });
});

describe("spreadAt", () => {
  it("is max minus min across models with data", () => {
    expect(spreadAt([[1, 5], [3, null], [2, 9]], 0)).toBe(2);
    expect(spreadAt([[1, 5], [3, null], [2, 9]], 1)).toBe(4);
  });
  it("is null with fewer than two models", () => {
    expect(spreadAt([[1], [null]], 0)).toBeNull();
    expect(spreadAt([], 0)).toBeNull();
  });
});
