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
