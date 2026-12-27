// Active NWS watches, warnings, and advisories.

const BASE = "https://api.weather.gov";

export type AlertLevel = "warning" | "watch" | "advisory" | "statement";

export interface WxAlert {
  id: string;
  event: string;        // e.g. "Severe Thunderstorm Warning"
  level: AlertLevel;
  severity: string;     // NWS: Extreme, Severe, Moderate, Minor, Unknown
  headline: string;
  area: string;
  sender: string;
  description: string;
  instruction: string;
  hazards: string[];    // e.g. ["Wind 60 MPH", "Tornado possible"]
  onset: Date | null;   // when the hazard begins
  ends: Date | null;    // when the hazard ends (falls back to the message expiry)
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
}

const LEVELS: AlertLevel[] = ["warning", "watch", "advisory", "statement"];
const SEVERITIES = ["Extreme", "Severe", "Moderate", "Minor", "Unknown"];

export function levelOf(event: string): AlertLevel {
  if (/\bWarning$/i.test(event)) return "warning";
  if (/\bWatch$/i.test(event)) return "watch";
  if (/\bAdvisory$/i.test(event)) return "advisory";
  return "statement";
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const date = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
const first = (v: unknown): string => (Array.isArray(v) ? str(v[0]) : "");

function hazardsOf(params: any): string[] {
  const out: string[] = [];
  const wind = first(params?.maxWindGust), hail = first(params?.maxHailSize), tor = first(params?.tornadoDetection);
  if (wind && wind !== "0 MPH") out.push(`Wind ${wind}`);
  if (hail && !/^0(\.0+)?$/.test(hail)) out.push(`Hail ${hail} in`);
  if (tor) out.push(`Tornado ${tor.toLowerCase()}`);
  return out;
}

/**
 * Parse an NWS alerts response into active alerts, most serious first.
 * Drops tests, cancellations, and anything whose end time has passed.
 */
export function parseAlerts(json: unknown, now: Date): WxAlert[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad NWS alerts response");
  const byId = new Map<string, WxAlert>();
  for (const f of features) {
    const p = f?.properties;
    const id = str(p?.id), event = str(p?.event);
    if (!id || !event || p.status !== "Actual" || p.messageType === "Cancel") continue;
    // `expires` is when the message lapses, which can precede the hazard; `ends` is the hazard's end.
    const ends = date(p.ends) ?? date(p.expires);
    if (ends && ends.getTime() <= now.getTime()) continue;
    const g = f.geometry;
    byId.set(id, {
      id, event, level: levelOf(event),
      severity: SEVERITIES.includes(p.severity) ? p.severity : "Unknown",
      headline: first(p.parameters?.NWSheadline) || str(p.headline),
      area: str(p.areaDesc), sender: str(p.senderName),
      description: str(p.description), instruction: str(p.instruction),
      hazards: hazardsOf(p.parameters),
      onset: date(p.onset) ?? date(p.effective), ends,
      geometry: g && (g.type === "Polygon" || g.type === "MultiPolygon") && Array.isArray(g.coordinates) ? g : null,
    });
  }
  return [...byId.values()].sort((a, b) =>
    LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
    (a.ends?.getTime() ?? Infinity) - (b.ends?.getTime() ?? Infinity));
}

async function get(query: string): Promise<WxAlert[]> {
  const res = await fetch(`${BASE}/alerts/active?${query}`, { headers: { Accept: "application/geo+json" }, cache: "no-store" });
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  return parseAlerts(await res.json(), new Date());
}

/** Alerts in effect at a point (includes county- and zone-based alerts). */
export const fetchPointAlerts = (lat: number, lon: number) => get(`point=${lat.toFixed(4)},${lon.toFixed(4)}`);
/** Alerts anywhere in the given states. */
export const fetchAreaAlerts = (states: string[]) => get(`area=${states.join(",")}`);
