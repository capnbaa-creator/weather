import { mbToInHg } from "../lib/units";

export interface ModelInfo {
  id: string;     // Open-Meteo model identifier
  label: string;
  note: string;
  ai: boolean;
  color: string;  // fixed per model; never reassigned when models are hidden
}

// Order and colors are fixed: a categorical palette validated for color-vision
// deficiency on the app's dark surface, in this order.
export const MODELS: ModelInfo[] = [
  { id: "ncep_hrrr_conus", label: "HRRR", note: "NOAA 3 km, ~2 days", ai: false, color: "#338ced" },
  { id: "ncep_rrfs_conus", label: "RRFS", note: "NOAA 3 km, ~3 days", ai: false, color: "#e76624" },
  { id: "ncep_nbm_conus", label: "NBM", note: "NWS blend of models", ai: false, color: "#00a888" },
  { id: "gfs_global", label: "GFS", note: "NOAA global", ai: false, color: "#d28e05" },
  { id: "ecmwf_ifs025", label: "ECMWF", note: "European global", ai: false, color: "#e24d8b" },
  { id: "ecmwf_aifs025_single", label: "AIFS", note: "ECMWF machine-learning model", ai: true, color: "#0aac23" },
  { id: "ncep_aigfs025", label: "AIGFS", note: "NOAA machine-learning model", ai: true, color: "#9887ef" },
];

export const METRICS = ["precip", "wind", "pressure", "temp"] as const;
export type Metric = (typeof METRICS)[number];
type Column = (number | null)[];

export interface ModelForecast {
  time: number[]; // unix seconds, hourly, starting at the current hour
  /** Per model: hourly precipitation (in), wind (mph), sea-level pressure (inHg), temperature (°F). */
  models: Record<string, Record<Metric, Column>>;
}

const VARS: Record<Metric, { name: string; unit: string }> = {
  precip: { name: "precipitation", unit: "inch" },
  wind: { name: "wind_speed_10m", unit: "mp/h" },
  pressure: { name: "pressure_msl", unit: "hPa" },
  temp: { name: "temperature_2m", unit: "°F" },
};

export function forecastUrl(lat: number, lon: number, hours = 168): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    hourly: METRICS.map((m) => VARS[m].name).join(","),
    models: MODELS.map((m) => m.id).join(","),
    forecast_hours: String(hours), timeformat: "unixtime",
    precipitation_unit: "inch", wind_speed_unit: "mph", temperature_unit: "fahrenheit",
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/**
 * Convert an Open-Meteo multi-model response. A model/variable that is absent, entirely
 * empty, or in an unexpected unit becomes a column of nulls rather than a wrong number.
 */
export function parseForecast(json: unknown): ModelForecast {
  const j = json as { hourly?: Record<string, unknown>; hourly_units?: Record<string, string>; reason?: string };
  const time = j?.hourly?.time;
  if (!Array.isArray(time) || !time.length || time.some((t) => typeof t !== "number"))
    throw new Error(j?.reason ?? "Bad Open-Meteo response");
  const empty = (): Column => time.map(() => null);
  const models: ModelForecast["models"] = {};
  for (const model of MODELS) {
    const out = {} as Record<Metric, Column>;
    for (const metric of METRICS) {
      const key = `${VARS[metric].name}_${model.id}`;
      const raw = j.hourly![key];
      if (!Array.isArray(raw) || raw.length !== time.length || j.hourly_units?.[key] !== VARS[metric].unit) {
        out[metric] = empty();
        continue;
      }
      out[metric] = raw.map((v) =>
        typeof v !== "number" || !isFinite(v) ? null : metric === "pressure" ? mbToInHg(v) : v);
    }
    models[model.id] = out;
  }
  return { time: time as number[], models };
}

export async function fetchForecast(lat: number, lon: number): Promise<ModelForecast> {
  const res = await fetch(forecastUrl(lat, lon));
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.reason ?? `Open-Meteo returned ${res.status}`);
  return parseForecast(json);
}
