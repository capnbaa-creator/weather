import { describe, expect, it } from "vitest";
import { fromToday, outlookUrl, parseOutlook } from "../src/data/outlook";
import { describeWeather } from "../src/lib/wmo";
import { dayLabel } from "../src/ui/outlook";

// NOTE: constructed, not recorded. The live service was rate-limited when this was written, so this
// follows the documented response shape; day boundaries match the real sunrise/sunset fixture (06:00Z).
const day = (iso: string) => Date.parse(iso) / 1000;
const sample = {
  daily_units: { time: "unixtime", weather_code: "wmo code", temperature_2m_max: "°F", temperature_2m_min: "°F", precipitation_sum: "inch", precipitation_probability_max: "%" },
  daily: {
    time: ["2026-12-27T06:00Z", "2026-12-28T06:00Z", "2026-12-29T06:00Z", "2026-12-30T06:00Z", "2026-12-31T06:00Z", "2027-01-01T06:00Z"].map(day),
    weather_code: [63, 3, 0, 2, 71, 95],
    temperature_2m_max: [56.2, 48.4, 51.9, 57.6, 34.1, 61],
    temperature_2m_min: [41.3, 33.2, 34.6, 43.5, 27.9, 50.2],
    precipitation_sum: [0.33, 0, 0, 0.004, 0.21, 1.1],
    precipitation_probability_max: [90, 10, 5, 20, 65, 95],
  },
};

describe("outlookUrl", () => {
  const q = new URL(outlookUrl(35.07, -90.03)).searchParams;
  it("asks for ten days ahead, plus yesterday so 'today' is always present", () => {
    expect([q.get("forecast_days"), q.get("past_days")]).toEqual(["10", "1"]);
  });
  it("asks for the documented daily fields in US units, on Central calendar days", () => {
    expect(q.get("daily")).toBe("weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max");
    expect(q.get("timezone")).toBe("America/Chicago");
    expect([q.get("precipitation_unit"), q.get("temperature_unit"), q.get("timeformat")]).toEqual(["inch", "fahrenheit", "unixtime"]);
  });
});

describe("parseOutlook", () => {
  const days = parseOutlook(sample);
  it("reads one entry per day", () => {
    expect(days).toHaveLength(6);
    expect(days[0]).toEqual({ start: day("2026-12-27T06:00Z"), code: 63, hi: 56.2, lo: 41.3, precipIn: 0.33, chance: 90 });
  });
  it("blanks a field whose unit is not the one requested", () => {
    const metric = parseOutlook({ ...sample, daily_units: { ...sample.daily_units, temperature_2m_max: "°C", precipitation_sum: "mm" } });
    expect(metric[0].hi).toBeNull();
    expect(metric[0].precipIn).toBeNull();
    expect(metric[0].lo).toBe(41.3);
  });
  it("blanks missing fields and non-numeric values without failing the rest", () => {
    const { weather_code: _drop, ...rest } = sample.daily;
    const d = parseOutlook({ ...sample, daily: { ...rest, precipitation_sum: [0.33, null, "x", 0, 0, 0] } });
    expect(d[0].code).toBeNull();
    expect(d.map((x) => x.precipIn)).toEqual([0.33, null, null, 0, 0, 0]);
    expect(d[0].hi).toBe(56.2);
  });
  it("throws on an error response, surfacing the reason", () => {
    expect(() => parseOutlook({ error: true, reason: "Daily API request limit exceeded." })).toThrow("Daily API request limit");
    expect(() => parseOutlook(null)).toThrow();
  });
});

describe("fromToday", () => {
  const days = parseOutlook(sample);
  it("starts at today by the Central calendar, even when the UTC date is already tomorrow", () => {
    const evening = new Date("2026-12-28T03:30:00Z"); // 9:30 PM CST on Dec 27
    const out = fromToday(days, evening);
    expect(out).toHaveLength(6);
    expect(out[0].start).toBe(day("2026-12-27T06:00Z"));
    expect(out.map((d, i) => dayLabel(d, i))).toEqual(["Today", "Mon 28", "Tue 29", "Wed 30", "Thu 31", "Fri 1"]);
    expect(fromToday(days, evening, 4)).toHaveLength(4);
  });
  it("moves on at Central midnight", () => {
    expect(fromToday(days, new Date("2026-12-28T05:59:00Z"))[0].start).toBe(day("2026-12-27T06:00Z"));
    expect(fromToday(days, new Date("2026-12-28T06:00:00Z"))[0].start).toBe(day("2026-12-28T06:00Z"));
  });
  it("returns fewer days near the end of the data and none when today is absent", () => {
    expect(fromToday(days, new Date("2026-12-31T18:00:00Z"))).toHaveLength(2);
    expect(fromToday(days, new Date("2027-02-01T18:00:00Z"))).toEqual([]);
  });
});

describe("describeWeather", () => {
  it("maps WMO codes to an icon and a label", () => {
    const icon = (c: number | null) => describeWeather(c).icon;
    expect([0, 1, 2, 3].map(icon)).toEqual(["clear", "mostly", "partly", "cloudy"]);
    expect([45, 48].map(icon)).toEqual(["fog", "fog"]);
    expect([51, 55, 61, 65, 80, 82].map(icon)).toEqual(["rain", "rain", "rain", "rain", "rain", "rain"]);
    expect([71, 77, 85, 86].map(icon)).toEqual(["snow", "snow", "snow", "snow"]);
    expect([95, 96, 99].map(icon)).toEqual(["storm", "storm", "storm"]);
  });
  it("flags freezing precipitation separately from rain", () => {
    expect(describeWeather(56).label).toBe("Freezing drizzle");
    expect(describeWeather(67).label).toBe("Freezing rain");
    expect([56, 57, 66, 67].map((c) => describeWeather(c).icon)).toEqual(["ice", "ice", "ice", "ice"]);
  });
  it("shows unknown for missing or undefined codes rather than guessing", () => {
    expect(describeWeather(null).icon).toBe("unknown");
    expect(describeWeather(42).icon).toBe("unknown");
    expect(describeWeather(100).icon).toBe("unknown");
  });
});
