// Storm cells identified by NEXRAD's storm-tracking algorithm, and local storm reports, both via Iowa Mesonet.

import { compass16 } from "../lib/units";

import { iemJson } from "./iem";
const KT_TO_MPH = 1.150779;

export interface StormCell {
  id: string;              // radar + the radar's own cell id, e.g. "NQA-M1"
  radar: string;
  lat: number; lon: number;
  time: Date;
  maxDbz: number | null;
  vil: number | null;      // vertically integrated liquid, kg/m²
  poh: number | null;      // probability of hail, %
  posh: number | null;     // probability of severe hail, %
  hailIn: number | null;   // estimated maximum hail size, inches
  mesoRank: number | null; // mesocyclone strength rank; null when none detected
  tvs: boolean;            // tornado vortex signature flagged by the algorithm
  towardDeg: number | null; // direction of travel
  speedMph: number | null;
  rangeNm: number | null;  // distance from the detecting radar
}

export type CellLevel = "tornado" | "rotation" | "hail" | "strong" | "weak";

const num = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);

/**
 * How a cell is drawn, most serious first. These are automated radar detections, prone to false
 * alarms; they are cues to look closer, not warnings.
 */
export function cellLevel(c: StormCell): CellLevel {
  // The rotation algorithms often fire on weak echoes. A flag only raises a cell's level when the
  // cell is also substantial; the flag itself is still listed in the cell's details.
  const dbz = c.maxDbz ?? 0;
  if (c.tvs && dbz >= 40) return "tornado";
  if (c.mesoRank !== null && c.mesoRank >= 5 && dbz >= 45) return "rotation";
  if ((c.posh ?? 0) >= 50 || (c.hailIn ?? 0) >= 1) return "hail";
  if ((c.maxDbz ?? 0) >= 50) return "strong";
  return "weak";
}

/** Point reached from (lat, lon) after travelling `km` on a bearing (degrees clockwise from north). */
export function destination(lat: number, lon: number, bearingDeg: number, km: number): [number, number] {
  const R = 6371, rad = Math.PI / 180, d = km / R, b = bearingDeg * rad, p1 = lat * rad, l1 = lon * rad;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / rad, ((l2 / rad + 540) % 360) - 180];
}

/** Where a cell will be after `minutes` if it keeps its current motion; null if it is not moving or motion is unknown. */
export function projectCell(c: StormCell, minutes: number): [number, number] | null {
  if (c.towardDeg === null || c.speedMph === null || c.speedMph < 3) return null;
  return destination(c.lat, c.lon, c.towardDeg, c.speedMph * 1.609344 * (minutes / 60));
}

// Shape of the projected-path band. It widens with TIME, not distance, because that is how both
// forecasting practice and measured tracking error behave: neither depends on how fast the storm moves.
//  - NWS WarnGen's default warning polygon is a trapezoid 20 km wide at the storm and 30 km wide at
//    the projected end point (10 km and 15 km either side), whatever the storm's speed.
//  - Johnson et al. (1998, Weather and Forecasting 13, 263-276, Table 6) measured the mean position
//    error of this same NEXRAD tracking algorithm as about 5, 10, 15, and 23 km at 15, 30, 45, and 60 min.
// The band is 5 km either side at the cell and grows 1 km every 3 minutes: 10 km at 15 min, 15 km at
// 30 min (the NWS default's end width), and 25 km at 60 min (just over the measured mean error).
export const CONE_START_HALF_WIDTH_KM = 5;
export const CONE_GROWTH_KM_PER_MIN = 1 / 3;

/** Half-width of the band, in km, `minutes` ahead. */
export function coneHalfWidthKm(minutes: number): number {
  return CONE_START_HALF_WIDTH_KM + CONE_GROWTH_KM_PER_MIN * minutes;
}

export interface ConeEdge { minutes: number; left: [number, number]; right: [number, number] }

/**
 * The cell's projected path as a widening band: for each time, the points to the left and right of
 * the expected position that bound where the cell may be. Joining the first and last edges gives a
 * trapezoid; the edges between mark the intermediate times. Null if the cell has no usable motion.
 */
export function trackCone(c: StormCell, minutes: number[] = [0, 15, 30, 45, 60]): ConeEdge[] | null {
  if (c.towardDeg === null || c.speedMph === null || c.speedMph < 3) return null;
  const toward = c.towardDeg, kmPerMin = (c.speedMph * 1.609344) / 60;
  return minutes.map((m) => {
    const half = coneHalfWidthKm(m);
    const [lat, lon] = destination(c.lat, c.lon, toward, kmPerMin * m);
    return { minutes: m, left: destination(lat, lon, toward - 90, half), right: destination(lat, lon, toward + 90, half) };
  });
}

/** "NE at 33 mph", from the direction of travel. */
export function motionText(c: StormCell): string {
  if (c.towardDeg === null || c.speedMph === null) return "not reported";
  return c.speedMph < 3 ? "nearly stationary" : `${compass16(c.towardDeg)} at ${Math.round(c.speedMph)} mph`;
}

function approxKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dx = (a.lon - b.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180)), dy = (a.lat - b.lat) * 110.57;
  return Math.hypot(dx, dy);
}

/**
 * Parse the storm-attribute feed. Drops detections older than `maxAgeMin`, and where neighbouring
 * radars report the same storm (within 8 km), keeps the one seen from closest range.
 * `fromDirection` says whether the feed's direction is where the storm came FROM (as wind is reported).
 */
export function parseCells(json: unknown, now: Date, fromDirection: boolean, maxAgeMin = 20): StormCell[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad storm cell response");
  const cells: StormCell[] = [];
  for (const f of features) {
    const p = f?.properties, c = f?.geometry?.coordinates;
    const time = new Date(p?.valid);
    if (!p || !Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number" || isNaN(time.getTime())) continue;
    if (now.getTime() - time.getTime() > maxAgeMin * 60_000) continue;
    const drct = num(p.drct), sknt = num(p.sknt), meso = Number(p.meso);
    cells.push({
      id: `${p.nexrad}-${p.storm_id}`, radar: String(p.nexrad ?? ""), lat: c[1], lon: c[0], time,
      maxDbz: num(p.max_dbz), vil: num(p.vil), poh: num(p.poh), posh: num(p.posh), hailIn: num(p.max_size),
      mesoRank: isFinite(meso) && meso > 0 ? meso : null, tvs: typeof p.tvs === "string" && p.tvs !== "NONE",
      towardDeg: drct === null ? null : (fromDirection ? drct + 180 : drct) % 360,
      speedMph: sknt === null ? null : sknt * KT_TO_MPH, rangeNm: num(p.range),
    });
  }
  // Closest-range detections first, so they win when a neighbouring radar sees the same storm.
  cells.sort((a, b) => (a.rangeNm ?? 999) - (b.rangeNm ?? 999));
  const kept: StormCell[] = [];
  for (const c of cells) if (!kept.some((k) => k.radar !== c.radar && approxKm(k, c) < 8)) kept.push(c);
  return kept;
}

export interface StormReport {
  type: string;      // one-character NWS code: T tornado, H hail, G or D thunderstorm wind, ...
  label: string;     // e.g. "HAIL"
  magnitude: string; // e.g. "1.75 inch", or ""
  place: string;
  time: Date;
  remark: string;
  source: string;
  lat: number; lon: number;
}

/** Parse local storm reports, newest first, dropping any older than `maxAgeHours`. */
export function parseReports(json: unknown, now: Date, maxAgeHours = 12): StormReport[] {
  const features = (json as { features?: any[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Bad storm report response");
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out: StormReport[] = [];
  for (const f of features) {
    const p = f?.properties, time = new Date(p?.valid);
    const lat = num(p?.lat), lon = num(p?.lon);
    if (!p || lat === null || lon === null || isNaN(time.getTime()) || !str(p.typetext)) continue;
    if (now.getTime() - time.getTime() > maxAgeHours * 3_600_000) continue;
    const mag = str(String(p.magnitude ?? "")), unit = str(p.unit);
    out.push({
      type: str(p.type), label: str(p.typetext), magnitude: mag && mag !== "None" && Number(mag) !== 0 ? `${mag}${unit ? ` ${unit.toLowerCase()}` : ""}` : "",
      place: [str(p.city), str(p.county), str(p.st)].filter(Boolean).join(", "), time, remark: str(p.remark), source: str(p.source), lat, lon,
    });
  }
  return out.sort((a, b) => b.time.getTime() - a.time.getTime());
}

export const fetchCellsRaw = () => iemJson("/geojson/nexrad_attr.geojson", { cache: "no-store" });
export const fetchReportsRaw = (hours = 12) => iemJson(`/geojson/lsr.geojson?hours=${hours}`, { cache: "no-store" });
