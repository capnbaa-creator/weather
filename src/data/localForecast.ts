import { HOME_ZONE } from "../lib/time";
import { mbToInHg } from "../lib/units";
import { effectiveCloud, refineSkyCode } from "../lib/wmo";
import { MODELS } from "./openmeteo";

/** Choices for the local forecast: the service's own blend, or one named model. */
export const BEST_MATCH = "best";
export const LOCAL_MODELS: { id: string; label: string; note: string }[] = [
  { id: BEST_MATCH, label: "Best match", note: "automatic blend of models" },
  ...MODELS.map((m) => ({ id: m.id, label: m.label, note: m.ai ? `${m.note} (AI)` : m.note })),
];
export const modelLabel = (id: string): string => LOCAL_MODELS.find((m) => m.id === id)?.label ?? "Best match";

/** The stored choice if it is still offered, otherwise the automatic blend. */
export function readModelChoice(raw: string | null): string {
  return raw !== null && LOCAL_MODELS.some((m) => m.id === raw) ? raw : BEST_MATCH;
}

type Column = (number | null)[];

/** One forecast time series at a fixed step. Precipitation is the amount in the interval ENDING at each time. */
export interface ForecastSeries {
  time: number[]; // unix seconds
  temp: Column;      // °F
  precip: Column;    // inches per interval
  wind: Column;      // mph, sustained
  gust: Column;      // mph
  pressure: Column;  // inHg, sea level
  chance: Column;    // % precipitation probability (hourly only; nulls otherwise)
  snow: Column;      // inches of snowfall per interval (nulls if the service did not supply it)
  code: Column;      // WMO weather code (hourly only)
  isDay: Column;     // 1 in daylight, 0 at night (hourly only)
}

export interface SunDay { rise: number; set: number } // unix seconds

export interface LocalForecast {
  fine: ForecastSeries;   // 15-minute steps, next 24 h
  hourly: ForecastSeries; // hourly steps, next 7 days
  sun: SunDay[];
  /** True when the model supplied no 15-minute data and `fine` was worked out from its hourly values. */
  fineInterpolated: boolean;
  /** The last time (unix seconds) the model gives a temperature or precipitation for; some models stop after 2 days. */
  horizon: number | null;
}

const VARS = {
  temp: { name: "temperature_2m", unit: "°F" },
  precip: { name: "precipitation", unit: "inch" },
  wind: { name: "wind_speed_10m", unit: "mp/h" },
  gust: { name: "wind_gusts_10m", unit: "mp/h" },
  pressure: { name: "pressure_msl", unit: "hPa" },
  chance: { name: "precipitation_probability", unit: "%" },
  snow: { name: "snowfall", unit: "inch" },
  code: { name: "weather_code", unit: null },
  isDay: { name: "is_day", unit: null },
  cloud: { name: "cloud_cover", unit: "%" },
  cloudLow: { name: "cloud_cover_low", unit: "%" },
  cloudMid: { name: "cloud_cover_mid", unit: "%" },
  cloudHigh: { name: "cloud_cover_high", unit: "%" },
} as const;
type Key = keyof typeof VARS;

/** `extras` adds the optional fields (snowfall, sky condition, day/night) to the essential ones. */
export function localForecastUrl(lat: number, lon: number, tz = HOME_ZONE, extras = true, model = BEST_MATCH): string {
  const keys: Key[] = ["temp", "precip", "wind", "gust", "pressure"];
  if (extras) keys.push("snow");
  const base = keys.map((k) => VARS[k].name).join(",");
  const hourlyOnly = extras ? "," + (["code", "isDay", "cloud", "cloudLow", "cloudMid", "cloudHigh"] as Key[]).map((k) => VARS[k].name).join(",") : "";
  const q = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    minutely_15: base, hourly: `${base},${VARS.chance.name}${hourlyOnly}`, daily: "sunrise,sunset",
    forecast_minutely_15: "97", forecast_hours: "169", past_days: "1", forecast_days: "8",
    timeformat: "unixtime", timezone: tz,
    precipitation_unit: "inch", wind_speed_unit: "mph", temperature_unit: "fahrenheit",
    ...(model !== BEST_MATCH ? { models: model } : {}),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/**
 * A missing variable, or one in an unexpected unit, becomes nulls rather than a mislabeled number.
 * With a named model the service may label each variable plainly or with the model's name added
 * (as it does when several models are requested); both are accepted.
 */
function parseSeries(block: unknown, units: unknown, stepSec: number, model = BEST_MATCH): ForecastSeries {
  const b = block as Record<string, unknown> | undefined, u = units as Record<string, string> | undefined;
  const time = b?.time;
  if (!Array.isArray(time) || time.length < 2 || time.some((t) => typeof t !== "number")) throw new Error("Bad Open-Meteo response");
  if (time.some((t, i) => i > 0 && t - time[i - 1] !== stepSec)) throw new Error("Unexpected forecast time step");
  const col = (k: Key): Column => {
    const name = VARS[k].name in b! || model === BEST_MATCH ? VARS[k].name : `${VARS[k].name}_${model}`;
    const raw = b![name];
    const unit = VARS[k].unit; // null: a code or flag with no unit to check
    if (!Array.isArray(raw) || raw.length !== time.length || (unit !== null && u?.[name] !== unit)) return time.map(() => null);
    return raw.map((v) => (typeof v !== "number" || !isFinite(v) ? null : k === "pressure" ? mbToInHg(v) : v));
  };
  // Hours without precipitation or fog take their sky from effective cloud cover, matching the day tiles.
  const total = col("cloud"), low = col("cloudLow"), mid = col("cloudMid"), high = col("cloudHigh");
  const code = col("code").map((c, i) => refineSkyCode(c, effectiveCloud(total[i], low[i], mid[i], high[i])));
  return { time: time as number[], temp: col("temp"), precip: col("precip"), wind: col("wind"), gust: col("gust"), pressure: col("pressure"), chance: col("chance"), snow: col("snow"), code, isDay: col("isDay") };
}

const hasValues = (c: Column) => c.some((v) => v !== null);

/**
 * A 15-minute series worked out from hourly values, for a model that supplies none. Temperature,
 * wind and pressure are drawn straight between the hourly values; each hour's precipitation is
 * shared equally among its four quarter-hours. Sky, day/night and chance stay hourly-only.
 */
export function interpolateFine(hourly: ForecastSeries, steps = 97): ForecastSeries {
  const n = Math.min(steps, (hourly.time.length - 1) * 4 + 1);
  const time = Array.from({ length: n }, (_, i) => hourly.time[0] + i * 900);
  const between = (c: Column): Column => time.map((_, i) => {
    const h = Math.floor(i / 4), f = (i % 4) / 4, a = c[h];
    if (f === 0) return a;
    const z = c[h + 1];
    return a === null || z === null ? null : a + (z - a) * f;
  });
  // The hourly amount at hour h fell in the hour ENDING at h, so quarter-hour i belongs to hour ceil(i / 4).
  const shared = (c: Column): Column => time.map((_, i) => { const v = c[Math.ceil(i / 4)]; return v === null || v === undefined ? null : v / 4; });
  const none = time.map(() => null);
  return { time, temp: between(hourly.temp), precip: shared(hourly.precip), wind: between(hourly.wind), gust: between(hourly.gust), pressure: between(hourly.pressure), chance: none, snow: shared(hourly.snow), code: none, isDay: none };
}

export function parseLocalForecast(json: unknown, model = BEST_MATCH): LocalForecast {
  const j = json as { minutely_15?: unknown; minutely_15_units?: unknown; hourly?: unknown; hourly_units?: unknown;
    daily?: { sunrise?: unknown; sunset?: unknown }; reason?: string } | null;
  if (!j || !j.hourly) throw new Error(j?.reason ?? "Bad Open-Meteo response");
  const rise = j.daily?.sunrise, set = j.daily?.sunset;
  const sun: SunDay[] = Array.isArray(rise) && Array.isArray(set)
    ? rise.flatMap((r, i) => (typeof r === "number" && typeof set[i] === "number" && set[i] > r ? [{ rise: r, set: set[i] as number }] : []))
    : [];
  const hourly = parseSeries(j.hourly, j.hourly_units, 3600, model);
  if (!hasValues(hourly.temp) && !hasValues(hourly.precip)) throw new Error(`${modelLabel(model)} has no forecast for this place`);
  let fine: ForecastSeries, fineInterpolated = false;
  if (model === BEST_MATCH) fine = parseSeries(j.minutely_15, j.minutely_15_units, 900);
  else {
    // A named model may have no 15-minute output: fall back to its hourly values rather than fail.
    let own: ForecastSeries | null = null;
    try { own = parseSeries(j.minutely_15, j.minutely_15_units, 900, model); } catch { /* none supplied */ }
    if (own && (hasValues(own.temp) || hasValues(own.precip))) fine = own;
    else { fine = interpolateFine(hourly); fineInterpolated = true; }
  }
  let horizon: number | null = null;
  for (let i = hourly.time.length - 1; i >= 0 && horizon === null; i--) if (hourly.temp[i] !== null || hourly.precip[i] !== null) horizon = hourly.time[i];
  return { fine, hourly, sun, fineInterpolated, horizon };
}

export async function fetchLocalForecast(lat: number, lon: number, tz?: string, model = BEST_MATCH): Promise<LocalForecast> {
  const get = async (extras: boolean) => {
    const res = await fetch(localForecastUrl(lat, lon, tz, extras, model));
    const json = await res.json().catch(() => null);
    return { res, json };
  };
  let { res, json } = await get(true);
  // Snowfall and sky condition are extras. If the service rejects the request because of them, ask
  // again without them rather than lose the whole forecast. (A rate limit is not retried.)
  if (res.status === 400) ({ res, json } = await get(false));
  if (!res.ok || !json) throw new Error(json?.reason ?? `Open-Meteo returned ${res.status}`);
  return parseLocalForecast(json, model);
}
