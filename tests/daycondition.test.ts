import { describe, expect, it } from "vitest";
import { dayCondition, effectiveCloud, refineSkyCode, skyCodeFromCloud, type HourSky } from "../src/lib/wmo";
import { outlookUrl, parseOutlook } from "../src/data/outlook";
import { parseLocalForecast } from "../src/data/localForecast";

const hour = (code: number | null, isDay: boolean, cloud: number | null = null): HourSky => ({ code, isDay, cloud });
/** A day with 7 night hours, 10 daylight hours, then 7 night hours. */
const day = (night: HourSky, daylight: HourSky[]): HourSky[] => [...Array(7).fill(night), ...daylight, ...Array(7).fill(night)];

describe("dayCondition", () => {
  it("does not let early fog and an overcast night label a mostly sunny day (the Houston case)", () => {
    // NWS hourly sky cover for Houston, 7 AM to 4 PM on 31 Dec 2026, when NWS forecast "Patchy Fog then Mostly Sunny".
    const cover = [44, 40, 42, 34, 19, 25, 39, 21, 29, 29];
    const daylight = [45, 45, 2, 2, 1, 1, 2, 1, 2, 2].map((c, i) => hour(c, true, cover[i]));
    const hours = day(hour(45, false, 100), daylight);
    expect(Math.max(...hours.map((h) => h.code!))).toBe(45);   // "most severe of the day" would have reported fog
    expect(dayCondition(hours)).toBe(1);                         // mostly sunny, as NWS called it: 32% average cover
  });
  it("calls it sunny when daylight cover is low, whatever the night was like", () => {
    const daylight = [45, 1, 1, 0, 0, 0, 0, 0, 0, 0].map((c, i) => hour(c, true, [60, 20, 15, 10, 5, 5, 5, 5, 5, 5][i]));
    expect(dayCondition(day(hour(45, false, 100), daylight))).toBe(0);
  });
  it("ignores an overcast night around a clear day", () => {
    expect(dayCondition(day(hour(3, false, 100), Array(10).fill(hour(0, true, 5))))).toBe(0);
  });
  it("reports rain when it falls in at least two daylight hours", () => {
    const daylight = [0, 0, 0, 61, 63, 0, 0, 0, 0, 0].map((c) => hour(c, true, 40));
    expect(dayCondition(day(hour(0, false, 0), daylight))).toBe(63);
  });
  it("does not let a single showery hour label the whole day", () => {
    const daylight = [0, 0, 0, 80, 0, 0, 0, 0, 0, 0].map((c) => hour(c, true, 10));
    expect(dayCondition(day(hour(0, false, 0), daylight))).toBe(0);
  });
  it("ignores rain that falls only at night", () => {
    expect(dayCondition(day(hour(63, false, 100), Array(10).fill(hour(2, true, 60))))).toBe(2);
  });
  it("reports the most severe kind of precipitation seen in daylight", () => {
    const daylight = [61, 61, 95, 61, 3, 3, 3, 3, 3, 3].map((c) => hour(c, true, 90));
    expect(dayCondition(day(hour(3, false, 100), daylight))).toBe(95);
    const wintry = [71, 66, 3, 3, 3, 3, 3, 3, 3, 3].map((c) => hour(c, true, 95));
    expect(dayCondition(day(hour(3, false, 100), wintry))).toBe(71);
  });
  it("reports fog only when it lasts at least half the daylight hours", () => {
    const some = [45, 45, 45, 45, 0, 0, 0, 0, 0, 0].map((c) => hour(c, true, 10));
    const most = [45, 45, 45, 45, 45, 0, 0, 0, 0, 0].map((c) => hour(c, true, 10));
    expect(dayCondition(day(hour(0, false, 0), some))).toBe(0);
    expect(dayCondition(day(hour(0, false, 0), most))).toBe(45);
  });
  it("grades the sky by average daylight cloud cover", () => {
    const at = (pct: number) => dayCondition(day(hour(3, false, 100), Array(10).fill(hour(2, true, pct))));
    expect([5, 25, 26, 40, 50, 51, 87, 88, 100].map(at)).toEqual([0, 0, 1, 1, 1, 2, 2, 3, 3]);
  });
  it("without cloud cover, takes the middle of the hourly sky codes, not the worst", () => {
    const daylight = [3, 0, 0, 0, 0, 0, 1, 1, 2, 3].map((c) => hour(c, true));
    expect(dayCondition(day(hour(3, false), daylight))).toBe(0);
  });
  it("uses all hours when there is no daylight, and returns null with nothing to go on", () => {
    expect(dayCondition(Array(24).fill(hour(3, false, 95)))).toBe(3);
    expect(dayCondition([])).toBeNull();
    expect(dayCondition(Array(24).fill(hour(null, true, 10)))).toBeNull();
  });
});

describe("cloud cover helpers", () => {
  it("counts thin high cloud at half, and never exceeds the total", () => {
    expect(effectiveCloud(100, 0, 0, 100)).toBe(50);   // cirrus overcast: the sun still gets through
    expect(effectiveCloud(100, 90, 0, 100)).toBe(90);
    expect(effectiveCloud(30, 30, 10, 0)).toBe(30);
    expect(effectiveCloud(20, 40, 0, 0)).toBe(20);
  });
  it("falls back to the total when the layers are missing", () => {
    expect(effectiveCloud(70, null, 10, 10)).toBe(70);
    expect(effectiveCloud(null, null, null, null)).toBeNull();
    expect(effectiveCloud(null, 10, 20, 100)).toBe(50);
  });
  it("maps cover to the four sky levels: sunny to 25%, mostly sunny to 50%, mostly cloudy to 87%, then cloudy", () => {
    expect([0, 25, 26, 50, 51, 87, 88, 100].map(skyCodeFromCloud)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
  it("restates sky-only hours from cloud cover but never overrides precipitation or fog", () => {
    expect(refineSkyCode(3, 50)).toBe(1);
    expect(refineSkyCode(3, 60)).toBe(2);
    expect(refineSkyCode(0, 95)).toBe(3);
    expect(refineSkyCode(61, 10)).toBe(61);
    expect(refineSkyCode(45, 10)).toBe(45);
    expect(refineSkyCode(3, null)).toBe(3);
    expect(refineSkyCode(null, 50)).toBeNull();
  });
});

describe("day tiles with hourly sky data", () => {
  const d0 = Date.parse("2026-12-31T06:00:00Z") / 1000; // Central midnight
  const daily = {
    daily_units: { temperature_2m_max: "°F", temperature_2m_min: "°F", precipitation_sum: "inch", precipitation_probability_max: "%" },
    daily: { time: [d0, d0 + 86400], weather_code: [45, 3], temperature_2m_max: [71, 75], temperature_2m_min: [61, 63], precipitation_sum: [0, 0], precipitation_probability_max: [5, 5] },
  };
  const hourly = (codes: number[], cover: number[]) => ({
    time: [...Array(48)].map((_, i) => d0 + i * 3600),
    weather_code: codes, is_day: [...Array(48)].map((_, i) => (i % 24 >= 7 && i % 24 < 17 ? 1 : 0)),
    cloud_cover: cover, cloud_cover_low: cover, cloud_cover_mid: cover.map(() => 0), cloud_cover_high: cover.map(() => 0),
  });
  it("asks for hourly sky data by default and can leave it out for the fallback request", () => {
    expect(new URL(outlookUrl(29.76, -95.37)).searchParams.get("hourly")).toBe("weather_code,is_day,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high");
    expect(new URL(outlookUrl(29.76, -95.37, "America/Chicago", false)).searchParams.has("hourly")).toBe(false);
  });
  it("replaces the 'most severe' daily code with the prevailing daytime condition", () => {
    const codes = [...Array(48)].map((_, i) => (i % 24 < 7 ? 45 : 1)), cover = [...Array(48)].map((_, i) => (i % 24 < 7 ? 100 : 20));
    const days = parseOutlook({ ...daily, hourly: hourly(codes, cover) });
    expect(days.map((d) => d.code)).toEqual([0, 0]);   // the service's daily codes were 45 (fog) and 3 (overcast)
    expect(days[0].hi).toBe(71);
  });
  it("keeps each day's hours separate", () => {
    const codes = [...Array(48)].map((_, i) => (i < 24 ? 0 : 63)), cover = [...Array(48)].map((_, i) => (i < 24 ? 5 : 100));
    expect(parseOutlook({ ...daily, hourly: hourly(codes, cover) }).map((d) => d.code)).toEqual([0, 63]);
  });
  it("falls back to the service's daily code when hourly data is absent or malformed", () => {
    expect(parseOutlook(daily).map((d) => d.code)).toEqual([45, 3]);
    expect(parseOutlook({ ...daily, hourly: { time: [d0], weather_code: [0, 1], is_day: [1] } }).map((d) => d.code)).toEqual([45, 3]);
    expect(parseOutlook({ ...daily, hourly: { time: [d0, "x"], weather_code: [0, 1], is_day: [1, 1] } }).map((d) => d.code)).toEqual([45, 3]);
  });
  it("falls back per day when a day has no usable hours", () => {
    const h = hourly([...Array(48)].map(() => 1), [...Array(48)].map(() => 20));
    h.time = h.time.slice(0, 24); h.weather_code = h.weather_code.slice(0, 24); h.is_day = h.is_day.slice(0, 24);
    for (const k of ["cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"] as const) h[k] = h[k].slice(0, 24);
    expect(parseOutlook({ ...daily, hourly: h }).map((d) => d.code)).toEqual([0, 3]);
  });
});

describe("hour-by-hour sky in the Forecast screen", () => {
  it("restates sky-only hours from effective cloud cover and leaves precipitation alone", () => {
    const f = parseLocalForecast({
      minutely_15: { time: [0, 900], precipitation: [0, 0] }, minutely_15_units: { precipitation: "inch" },
      hourly: { time: [0, 3600, 7200], precipitation: [0, 0, 0.1], weather_code: [3, 3, 61], is_day: [1, 1, 1],
        cloud_cover: [100, 100, 100], cloud_cover_low: [0, 95, 0], cloud_cover_mid: [0, 0, 0], cloud_cover_high: [100, 100, 100] },
      hourly_units: { precipitation: "inch", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%" },
    });
    expect(f.hourly.code).toEqual([1, 3, 61]); // high cloud only -> mostly sunny; low overcast -> cloudy; rain unchanged
  });
});
