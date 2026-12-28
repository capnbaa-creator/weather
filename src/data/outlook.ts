import { HOME_ZONE, sameLocalDay } from "../lib/time";

/** One calendar day's summary at the home point. */
export interface DayOutlook {
  start: number;          // unix seconds, local midnight
  code: number | null;    // WMO weather code
  hi: number | null;      // °F
  lo: number | null;      // °F
  precipIn: number | null;
  chance: number | null;  // %, the day's maximum
}

const FIELDS = {
  code: { name: "weather_code", unit: null },
  hi: { name: "temperature_2m_max", unit: "°F" },
  lo: { name: "temperature_2m_min", unit: "°F" },
  precipIn: { name: "precipitation_sum", unit: "inch" },
  chance: { name: "precipitation_probability_max", unit: "%" },
} as const;

// Kept separate from the hourly forecast request so a problem with one cannot break the other.
export function outlookUrl(lat: number, lon: number, tz = HOME_ZONE): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    daily: Object.values(FIELDS).map((f) => f.name).join(","),
    past_days: "1", forecast_days: "10", timeformat: "unixtime", timezone: tz,
    precipitation_unit: "inch", temperature_unit: "fahrenheit",
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** A value that is missing, or in a unit other than the one requested, becomes null rather than a wrong number. */
export function parseOutlook(json: unknown): DayOutlook[] {
  const j = json as { daily?: Record<string, unknown>; daily_units?: Record<string, string>; reason?: string } | null;
  const time = j?.daily?.time;
  if (!Array.isArray(time) || !time.length || time.some((t) => typeof t !== "number")) throw new Error(j?.reason ?? "Bad Open-Meteo response");
  const col = (key: keyof typeof FIELDS): (number | null)[] => {
    const f = FIELDS[key], raw = j!.daily![f.name];
    if (!Array.isArray(raw) || raw.length !== time.length || (f.unit !== null && j!.daily_units?.[f.name] !== f.unit)) return time.map(() => null);
    return raw.map((v) => (typeof v === "number" && isFinite(v) ? v : null));
  };
  const code = col("code"), hi = col("hi"), lo = col("lo"), precipIn = col("precipIn"), chance = col("chance");
  return (time as number[]).map((start, i) => ({ start, code: code[i], hi: hi[i], lo: lo[i], precipIn: precipIn[i], chance: chance[i] }));
}

/** Today (by the display zone's calendar) and the following days. Empty if today is not in the data. */
export function fromToday(days: DayOutlook[], now: Date, count = 10): DayOutlook[] {
  const i = days.findIndex((d) => sameLocalDay(new Date(d.start * 1000), now));
  return i < 0 ? [] : days.slice(i, i + count);
}

export async function fetchOutlook(lat: number, lon: number, tz?: string): Promise<DayOutlook[]> {
  const res = await fetch(outlookUrl(lat, lon, tz));
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.reason ?? `Open-Meteo returned ${res.status}`);
  return parseOutlook(json);
}

// ---- Sun times and UV index ----
// Fetched separately from the day tiles so that neither request can break the other.

export interface SkyDay { start: number; sunrise: number | null; sunset: number | null; uvMax: number | null }

export function skyUrl(lat: number, lon: number, tz = HOME_ZONE): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4), daily: "sunrise,sunset,uv_index_max",
    past_days: "1", forecast_days: "2", timeformat: "unixtime", timezone: tz,
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

export function parseSky(json: unknown): SkyDay[] {
  const d = (json as { daily?: Record<string, unknown>; reason?: string } | null)?.daily;
  const time = d?.time;
  if (!Array.isArray(time) || !time.length || time.some((t) => typeof t !== "number"))
    throw new Error((json as { reason?: string } | null)?.reason ?? "Bad Open-Meteo response");
  const at = (key: string, i: number): number | null => {
    const col = d![key];
    const v = Array.isArray(col) && col.length === time.length ? col[i] : null;
    return typeof v === "number" && isFinite(v) ? v : null;
  };
  return (time as number[]).map((start, i) => {
    const sunrise = at("sunrise", i), sunset = at("sunset", i), uv = at("uv_index_max", i);
    const ok = sunrise !== null && sunset !== null && sunset > sunrise; // also false in polar day or night
    return { start, sunrise: ok ? sunrise : null, sunset: ok ? sunset : null, uvMax: uv !== null && uv >= 0 && uv <= 20 ? uv : null };
  });
}

/** Today's entry by the display zone's calendar, or null. */
export function skyToday(days: SkyDay[], now: Date): SkyDay | null {
  return days.find((d) => sameLocalDay(new Date(d.start * 1000), now)) ?? null;
}

export async function fetchSky(lat: number, lon: number, tz?: string): Promise<SkyDay[]> {
  const res = await fetch(skyUrl(lat, lon, tz));
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.reason ?? `Open-Meteo returned ${res.status}`);
  return parseSky(json);
}
