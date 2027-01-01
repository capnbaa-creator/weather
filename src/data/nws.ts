// NWS is used only to find which observing stations are nearest a point.
// Observations themselves come from Iowa Mesonet, which is far more current.

const BASE = "https://api.weather.gov";

export interface Station { id: string; name: string; lat: number; lon: number; state: string | null }

/** What NWS knows about a point: enough to localise every panel. */
export interface PointInfo {
  timeZone: string | null;   // IANA name
  state: string | null;      // two-letter code
  city: string | null;       // nearest named place
  office: string | null;     // three-letter forecast office, e.g. "MEG"
  stationsUrl: string;
}

/** Two-letter state from an NWS zone URL such as .../zones/county/TNC157. */
function stateOfZone(url: unknown): string | null {
  const m = typeof url === "string" ? /\/zones\/[a-z]+\/([A-Z]{2})[A-Z]\d{3}$/.exec(url) : null;
  return m ? m[1] : null;
}

export function parseStations(json: unknown): Station[] {
  const features = (json as { features?: any[] }).features ?? [];
  return features.flatMap((f) => {
    const id = f?.properties?.stationIdentifier, c = f?.geometry?.coordinates;
    if (typeof id !== "string" || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return [];
    return [{ id, name: String(f.properties.name ?? id), lat: c[1], lon: c[0], state: stateOfZone(f.properties.county) ?? stateOfZone(f.properties.forecast) }];
  });
}

export function parsePointInfo(json: unknown): PointInfo {
  const p = (json as { properties?: any } | null)?.properties;
  const url = p?.observationStations;
  if (typeof url !== "string" || !url.startsWith(BASE)) throw new Error("NWS has no data for this point");
  const rel = p.relativeLocation?.properties;
  return {
    timeZone: typeof p.timeZone === "string" ? p.timeZone : null,
    state: typeof rel?.state === "string" && /^[A-Z]{2}$/.test(rel.state) ? rel.state : null,
    city: typeof rel?.city === "string" && rel.city ? rel.city : null,
    office: typeof p.cwa === "string" && /^[A-Z]{3}$/.test(p.cwa) ? p.cwa : null,
    stationsUrl: url,
  };
}

/** The point's own state first, then the states of its nearest stations: the region whose alerts are listed. */
export function regionStates(info: PointInfo | null, stations: Station[]): string[] {
  const all = [info?.state ?? null, ...stations.map((s) => s.state)].filter((x): x is string => !!x);
  return [...new Set(all)];
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { Accept: "application/geo+json" } });
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  return res.json();
}

export async function fetchPointInfo(lat: number, lon: number): Promise<PointInfo> {
  return parsePointInfo(await getJson(`${BASE}/points/${lat.toFixed(4)},${lon.toFixed(4)}`));
}

/** The nearest observing stations to a point, closest first. */
export async function fetchStations(info: PointInfo, limit = 8): Promise<Station[]> {
  return parseStations(await getJson(`${info.stationsUrl}?limit=${limit}`)).slice(0, limit);
}
