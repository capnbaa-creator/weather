// NWS is used only to find which observing stations are nearest a point.
// Observations themselves come from Iowa Mesonet, which is far more current.

const BASE = "https://api.weather.gov";

export interface Station { id: string; name: string; lat: number; lon: number }

export function parseStations(json: unknown): Station[] {
  const features = (json as { features?: any[] }).features ?? [];
  return features.flatMap((f) => {
    const id = f?.properties?.stationIdentifier, c = f?.geometry?.coordinates;
    if (typeof id !== "string" || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return [];
    return [{ id, name: String(f.properties.name ?? id), lat: c[1], lon: c[0] }];
  });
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
