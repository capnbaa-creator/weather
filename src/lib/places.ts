// Places the app can show weather for: the phone's position, a spot picked on the map or by search,
// and a fixed home used when the phone's position is unavailable. Nothing is stored between visits.

export interface Place {
  id: string;        // "home", "gps", or "pick" for a spot chosen on the map or by search
  name: string;
  lat: number;
  lon: number;
  tz?: string;       // IANA time zone, when known before the NWS lookup answers
}

export const HOME: Place = { id: "home", name: "Memphis / Southaven", lat: 35.07, lon: -90.03, tz: "America/Chicago" };
export const GPS_ID = "gps";
export const PICK_ID = "pick";
/** Great-circle distance in kilometres. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Whether the phone has moved far enough for the weather at the new spot to be worth refetching. */
export function movedEnough(prev: { lat: number; lon: number } | null, next: { lat: number; lon: number }, km = 8): boolean {
  return !prev || distanceKm(prev, next) >= km;
}

export interface SearchResult { name: string; detail: string; lat: number; lon: number; tz?: string }

/** Convert an Open-Meteo place-search response. Entries without usable coordinates are skipped. */
export function parseSearch(json: unknown): SearchResult[] {
  const results = (json as { results?: any[] } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((r) => {
    if (typeof r?.name !== "string" || typeof r.latitude !== "number" || typeof r.longitude !== "number") return [];
    const detail = [r.admin2, r.admin1].filter((x) => typeof x === "string" && x).join(", ");
    return [{ name: r.name, detail, lat: r.latitude, lon: r.longitude, tz: typeof r.timezone === "string" ? r.timezone : undefined }];
  });
}

/** "Nashville, Tennessee" for a search result. */
export function resultLabel(r: SearchResult): string {
  const region = r.detail.split(", ").pop();
  return region ? `${r.name}, ${region}` : r.name;
}

export function searchUrl(query: string): string {
  const q = new URLSearchParams({ name: query.trim(), count: "8", language: "en", format: "json", countryCode: "US" });
  return `https://geocoding-api.open-meteo.com/v1/search?${q}`;
}

/**
 * Shorten the census-style names NWS returns for some cities, e.g.
 * "Nashville-Davidson metropolitan government (balance)" -> "Nashville".
 */
export function tidyTown(city: string): string {
  const plain = city.replace(/\s*\([^)]*\)/g, "").trim();
  const m = /^(.+?)\s+(?:metropolitan government|metro government|consolidated government|unified government|urban county)\b/i.exec(plain);
  if (!m) return plain || city;
  // Consolidated city-counties are written "City-County" or "City/County": keep the city.
  return m[1].split(/[-/]/)[0].trim() || plain;
}
