// Places the app can show weather for: a fixed home, saved places, and the phone's position.

export interface Place {
  id: string;        // "home", "gps", or a generated id for saved places
  name: string;
  lat: number;
  lon: number;
  tz?: string;       // IANA time zone, when known before the NWS lookup answers
}

export const HOME: Place = { id: "home", name: "Memphis / Southaven", lat: 35.07, lon: -90.03, tz: "America/Chicago" };
export const GPS_ID = "gps";
export const MAX_SAVED = 12;

export interface PlacesState {
  saved: Place[];
  activeId: string; // the chosen place when not following the phone: "home" or a saved id
}

const isPlace = (p: any): p is Place =>
  !!p && typeof p.id === "string" && p.id !== "home" && p.id !== GPS_ID && typeof p.name === "string" && !!p.name.trim() &&
  typeof p.lat === "number" && typeof p.lon === "number" && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 &&
  (p.tz === undefined || typeof p.tz === "string");

/** Read saved state, discarding anything malformed. Never throws. */
export function loadPlaces(raw: string | null): PlacesState {
  try {
    const j = JSON.parse(raw ?? "null");
    const saved: Place[] = Array.isArray(j?.saved) ? j.saved.filter(isPlace).slice(0, MAX_SAVED) : [];
    const activeId = typeof j?.activeId === "string" && saved.some((p) => p.id === j.activeId) ? j.activeId : "home";
    return { saved, activeId };
  } catch {
    return { saved: [], activeId: "home" };
  }
}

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

/**
 * Save a place and make it the chosen one. A place within 1 km of an existing saved place
 * (or of home) reuses that entry instead of adding a duplicate. The oldest is dropped past the cap.
 */
export function addPlace(state: PlacesState, place: Place): PlacesState {
  if (distanceKm(place, HOME) < 1) return { ...state, activeId: "home" };
  const existing = state.saved.find((p) => p.id === place.id || distanceKm(p, place) < 1);
  if (existing) return { ...state, activeId: existing.id };
  return { saved: [...state.saved, place].slice(-MAX_SAVED), activeId: place.id };
}

export function removePlace(state: PlacesState, id: string): PlacesState {
  return { saved: state.saved.filter((p) => p.id !== id), activeId: state.activeId === id ? "home" : state.activeId };
}

export function renamePlace(state: PlacesState, id: string, name: string): PlacesState {
  return { ...state, saved: state.saved.map((p) => (p.id === id ? { ...p, name } : p)) };
}

/** The chosen (non-GPS) place. */
export function chosenPlace(state: PlacesState): Place {
  return state.saved.find((p) => p.id === state.activeId) ?? HOME;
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
