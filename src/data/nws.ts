import { cToF, paToInHg, speedMph, type Quantity } from "../lib/units";

const BASE = "https://api.weather.gov";

export interface Station { id: string; name: string; lat: number; lon: number }

export interface Observation {
  stationId: string;
  time: Date;
  windFromDeg: number | null; // direction the wind blows FROM
  windMph: number | null;
  gustMph: number | null;
  pressureInHg: number | null; // altimeter setting
  tempF: number | null;
}

const num = (q: Quantity | null | undefined): number | null =>
  q && typeof q.value === "number" && isFinite(q.value) ? q.value : null;

export function parseStations(json: unknown): Station[] {
  const features = (json as { features?: any[] }).features ?? [];
  return features.flatMap((f) => {
    const id = f?.properties?.stationIdentifier, c = f?.geometry?.coordinates;
    if (typeof id !== "string" || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return [];
    return [{ id, name: String(f.properties.name ?? id), lat: c[1], lon: c[0] }];
  });
}

/** Convert one NWS observation record; returns null if it has no usable timestamp. */
export function parseObservation(props: any): Observation | null {
  const time = new Date(props?.timestamp);
  if (typeof props?.timestamp !== "string" || isNaN(time.getTime())) return null;
  // Altimeter setting is what US barometers and forecasts quote; fall back to sea-level pressure.
  const pa = num(props.barometricPressure) ?? num(props.seaLevelPressure);
  const c = num(props.temperature);
  return {
    stationId: String(props.stationId ?? ""),
    time,
    windFromDeg: num(props.windDirection),
    windMph: speedMph(props.windSpeed),
    gustMph: speedMph(props.windGust),
    pressureInHg: pa === null ? null : paToInHg(pa),
    tempF: c === null ? null : cToF(c),
  };
}

/** Observation history, newest first. */
export function parseObservations(json: unknown): Observation[] {
  const features = (json as { features?: any[] }).features ?? [];
  return features
    .flatMap((f) => parseObservation(f?.properties) ?? [])
    .sort((a, b) => b.time.getTime() - a.time.getTime());
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { Accept: "application/geo+json" } });
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  return res.json();
}

/** The nearest observing stations to a point, closest first. */
export async function fetchStations(lat: number, lon: number, limit = 8): Promise<Station[]> {
  const point = await getJson(`${BASE}/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const url = point?.properties?.observationStations;
  if (typeof url !== "string" || !url.startsWith(BASE)) throw new Error("NWS point has no station list");
  return parseStations(await getJson(`${url}?limit=${limit}`)).slice(0, limit);
}

export async function fetchHistory(stationId: string, hours = 5): Promise<Observation[]> {
  const start = new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 19) + "Z";
  return parseObservations(await getJson(`${BASE}/stations/${stationId}/observations?start=${start}&limit=100`));
}

export async function fetchLatest(stationId: string): Promise<Observation | null> {
  return parseObservation((await getJson(`${BASE}/stations/${stationId}/observations/latest`))?.properties);
}
