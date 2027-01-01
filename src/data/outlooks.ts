// Storm Prediction Center (severe weather) and Weather Prediction Center (excessive rainfall)
// outlooks, plus SPC watches and mesoscale discussions, all via Iowa Mesonet.

import { iemJson } from "./iem";

export type OutlookType = "C" | "E" | "F"; // convective (severe), excessive rainfall, fire weather

export interface RiskInfo { rank: number; of: number; label: string; color: string }

// SPC's five severe-weather risk categories, with general (non-severe) thunderstorms as rank 0.
// Colors follow SPC's own map, brightened for a dark background.
export const SEVERE_RISK: Record<string, RiskInfo> = {
  TSTM: { rank: 0, of: 5, label: "Thunderstorms, not expected to be severe", color: "#8fd18f" },
  MRGL: { rank: 1, of: 5, label: "Marginal risk", color: "#3f9c3f" },
  SLGT: { rank: 2, of: 5, label: "Slight risk", color: "#ffe066" },
  ENH: { rank: 3, of: 5, label: "Enhanced risk", color: "#ffa366" },
  MDT: { rank: 4, of: 5, label: "Moderate risk", color: "#e06666" },
  HIGH: { rank: 5, of: 5, label: "High risk", color: "#ee99ee" },
};
const RAIN_RISK: Record<string, RiskInfo> = {
  MRGL: { rank: 1, of: 4, label: "Marginal risk", color: "#3f9c3f" },
  SLGT: { rank: 2, of: 4, label: "Slight risk", color: "#ffe066" },
  MDT: { rank: 3, of: 4, label: "Moderate risk", color: "#e06666" },
  HIGH: { rank: 4, of: 4, label: "High risk", color: "#ee99ee" },
};
const FIRE_RISK: Record<string, RiskInfo> = {
  ELEV: { rank: 1, of: 3, label: "Elevated", color: "#ffa366" },
  CRIT: { rank: 2, of: 3, label: "Critical", color: "#e06666" },
  EXTM: { rank: 3, of: 3, label: "Extremely critical", color: "#ee99ee" },
};
const RISK_TABLE: Record<OutlookType, Record<string, RiskInfo>> = { C: SEVERE_RISK, E: RAIN_RISK, F: FIRE_RISK };
export const riskInfo = (type: OutlookType, threshold: string | null): RiskInfo | null => (threshold ? RISK_TABLE[type][threshold] ?? null : null);

export interface PointOutlook {
  type: OutlookType;
  day: number;
  start: Date; end: Date;
  level: string | null;                           // highest categorical threshold covering the point
  probs: { hazard: string; pct: number }[];       // e.g. tornado 5, wind 15
  significant: boolean;                           // a "significant severe" area covers the point
}

const date = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

/**
 * Outlooks covering one point, grouped by kind and day, soonest first. Expired outlooks are dropped.
 * An absent day means the point is outside every outlook area for that day.
 */
export function parsePointOutlooks(json: unknown, now: Date): PointOutlook[] {
  const rows = (json as { data?: any[] } | null)?.data;
  if (!Array.isArray(rows)) throw new Error("Bad outlook response");
  const groups = new Map<string, PointOutlook>();
  for (const r of rows) {
    const type = r?.outlook_type, day = r?.day, start = date(r?.issue), end = date(r?.expire);
    if ((type !== "C" && type !== "E" && type !== "F") || typeof day !== "number" || !start || !end || end.getTime() <= now.getTime()) continue;
    const key = `${type}${day}`;
    const g: PointOutlook = groups.get(key) ?? { type, day, start, end, level: null, probs: [], significant: false };
    groups.set(key, g);
    const threshold = String(r.threshold ?? ""), category = String(r.category ?? "");
    if (category === "CATEGORICAL") {
      const info = riskInfo(type, threshold);
      if (info && (g.level === null || info.rank > (riskInfo(type, g.level)?.rank ?? -1))) g.level = threshold;
    } else if (/^0?\.\d+$/.test(threshold)) {
      const pct = Math.round(Number(threshold) * 100), hazard = category.toLowerCase();
      const existing = g.probs.find((p) => p.hazard === hazard);
      if (existing) existing.pct = Math.max(existing.pct, pct); else g.probs.push({ hazard, pct });
    } else if (threshold === "SIGN" || /^CIG\d$/.test(threshold)) {
      g.significant = true;
    }
  }
  const order = { C: 0, E: 1, F: 2 };
  return [...groups.values()]
    .filter((g) => g.level !== null || g.probs.length > 0)
    .sort((a, b) => order[a.type] - order[b.type] || a.day - b.day);
}

/** One line describing an outlook, e.g. "Slight risk (2 of 5) · tornado 5%, wind 15%". */
export function outlookText(o: PointOutlook): string {
  const info = riskInfo(o.type, o.level);
  const parts: string[] = [];
  if (info) parts.push(info.rank === 0 ? info.label : `${info.label} (${info.rank} of ${info.of})`);
  const probs = [...o.probs].sort((a, b) => b.pct - a.pct).map((p) => `${p.hazard} ${p.pct}%`);
  if (probs.length) parts.push(probs.join(", "));
  if (o.significant) parts.push("significant severe possible");
  return parts.join(" · ");
}

// ---- Map: today's (Day 1) severe outlook areas ----

export interface OutlookArea { threshold: string; info: RiskInfo; start: Date; end: Date; geometry: GeoJSON.MultiPolygon | GeoJSON.Polygon }

/**
 * The (date, cycle) pairs to try, most recent first, to find the Day 1 outlook in effect.
 * An outlook day runs from 12 UTC to 12 UTC and is filed under the date it starts. Its issuances
 * are cycle 6 (sent about 06 UTC, before the day starts), 13, 16, 20, and 1, which is sent about
 * 01 UTC the next calendar day but still filed under the day it updates.
 */
export function day1Candidates(now: Date): { valid: string; cycle: number }[] {
  const dayStart = new Date(now.getTime() - 12 * 3_600_000); // the outlook day in effect began at 12 UTC on this date
  const valid = dayStart.toISOString().slice(0, 10);
  const hoursIn = (now.getTime() - Date.parse(`${valid}T00:00:00Z`)) / 3_600_000; // 12 to 36
  // Each issuance arrives up to an hour before its nominal time.
  const sentBy: [cycle: number, hour: number][] = [[1, 24], [20, 19], [16, 15], [13, 12], [6, 0]];
  return sentBy.filter(([, hour]) => hoursIn >= hour).map(([cycle]) => ({ valid, cycle }));
}

/** The categorical risk areas of an outlook that is in effect at `now`, lowest risk first; empty if it is not. */
export function parseOutlookAreas(json: unknown, now: Date): OutlookArea[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad outlook response");
  const areas: OutlookArea[] = [];
  for (const f of features) {
    const p = f?.properties, g = f?.geometry, start = date(p?.issue), end = date(p?.expire), info = SEVERE_RISK[String(p?.threshold)];
    if (p?.category !== "CATEGORICAL" || !info || !start || !end || !g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue;
    if (start.getTime() > now.getTime() || end.getTime() <= now.getTime()) continue; // not yet in effect, or over
    areas.push({ threshold: String(p.threshold), info, start, end, geometry: g });
  }
  return areas.sort((a, b) => a.info.rank - b.info.rank);
}

export interface Watch { kind: "Tornado Watch" | "Severe Thunderstorm Watch"; number: number; end: Date; geometry: GeoJSON.MultiPolygon | GeoJSON.Polygon }
export interface Discussion { number: number; concerning: string; watchChance: number | null; end: Date; geometry: GeoJSON.MultiPolygon | GeoJSON.Polygon }

export function parseWatches(json: unknown, now: Date): Watch[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad watch response");
  return features.flatMap((f) => {
    const p = f?.properties, g = f?.geometry, end = date(p?.utc_expired);
    if (!end || end.getTime() <= now.getTime() || !g || (g.type !== "Polygon" && g.type !== "MultiPolygon") || (p.type !== "TOR" && p.type !== "SVR")) return [];
    return [{ kind: p.type === "TOR" ? "Tornado Watch" as const : "Severe Thunderstorm Watch" as const, number: Number(p.num) || 0, end, geometry: g }];
  });
}

export function parseDiscussions(json: unknown, now: Date): Discussion[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad discussion response");
  return features.flatMap((f) => {
    const p = f?.properties, g = f?.geometry, end = date(p?.expire);
    if (!end || end.getTime() <= now.getTime() || !g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return [];
    const chance = typeof p.watch_confidence === "number" && isFinite(p.watch_confidence) ? p.watch_confidence : null;
    return [{ number: Number(p.num) || 0, concerning: typeof p.concerning === "string" ? p.concerning : "", watchChance: chance, end, geometry: g }];
  });
}

export const fetchPointOutlooks = async (lat: number, lon: number, now = new Date()) =>
  parsePointOutlooks(await iemJson(`/api/1/nws/outlook_by_point.json?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`), now);

/** Today's severe outlook areas: tries recent issuances, newest first, until one is in effect. */
export async function fetchDay1Areas(now = new Date()): Promise<OutlookArea[]> {
  let reached = false;
  for (const c of day1Candidates(now)) {
    try {
      const json = await iemJson(`/api/1/nws/spc_outlook.geojson?day=1&valid=${c.valid}&cycle=${c.cycle}`);
      reached = true;
      const all = (json as { features?: unknown[] }).features ?? [];
      const areas = parseOutlookAreas(json, now);
      // An issuance that exists and is in effect is the answer, even if it has no risk areas at all.
      if (areas.length || all.some((f: any) => { const s = date(f?.properties?.issue), e = date(f?.properties?.expire); return s && e && s <= now && e > now; })) return areas;
    } catch { /* try the next issuance */ }
  }
  if (!reached) throw new Error("Outlook unavailable");
  return [];
}

export const fetchWatches = async (now = new Date()) => parseWatches(await iemJson("/api/1/spc_watch_outline.geojson"), now);
export const fetchDiscussions = async (now = new Date()) => parseDiscussions(await iemJson("/api/1/nws/spc_mcd.geojson"), now);
