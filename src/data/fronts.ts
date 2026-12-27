// Surface fronts from the Weather Prediction Center's coded bulletins, via the NWS API.
// Fronts are drawn by WPC forecasters: an analysis every 3 hours and forecasts at fixed lead times.

const BASE = "https://api.weather.gov";

export type FrontType = "cold" | "warm" | "stationary" | "occluded" | "trough";
export type LatLon = [number, number]; // [lat, lon], west longitudes negative

export interface Front { type: FrontType; points: LatLon[] }
export interface PressureCenter { kind: "high" | "low"; mb: number; lat: number; lon: number }
export interface FrontChart {
  valid: Date;
  forecast: boolean; // false: analysis of observed fronts
  fronts: Front[];
  centers: PressureCenter[];
}

const TYPES: Record<string, FrontType> = { COLD: "cold", WARM: "warm", STNRY: "stationary", OCFNT: "occluded", TROF: "trough" };

/**
 * Decode one position. High-resolution bulletins use 7 digits (LLLWWWW, tenths of a degree);
 * low-resolution ones use 4 or 5 (LLWW or LLWWW, whole degrees). Longitudes are degrees west.
 */
export function parsePosition(token: string): LatLon | null {
  if (!/^\d+$/.test(token)) return null;
  let lat: number, lon: number;
  if (token.length === 7) { lat = +token.slice(0, 3) / 10; lon = +token.slice(3) / 10; }
  else if (token.length === 4 || token.length === 5) { lat = +token.slice(0, 2); lon = +token.slice(2); }
  else return null;
  return lat <= 90 && lon <= 180 ? [lat, lon === 0 ? 0 : -lon] : null;
}

/** Analysis valid times are MMDDHH; pick the year that puts the time closest to issuance. */
function analysisValid(digits: string, issued: Date): Date | null {
  const [mm, dd, hh] = [0, 2, 4].map((i) => +digits.slice(i, i + 2));
  return closest([-1, 0, 1].map((dy) => utc(issued.getUTCFullYear() + dy, mm - 1, dd, hh, 0)), issued.getTime());
}

/** Forecast valid times are DDHHMM; pick the month that puts the time closest to issuance + lead. */
function forecastValid(digits: string, issued: Date, leadHours: number): Date | null {
  const [dd, hh, mi] = [0, 2, 4].map((i) => +digits.slice(i, i + 2));
  return closest([-1, 0, 1].map((dm) => utc(issued.getUTCFullYear(), issued.getUTCMonth() + dm, dd, hh, mi)),
    issued.getTime() + leadHours * 3_600_000);
}

/** Date.UTC that rejects rollover (e.g. day 31 in a 30-day month). */
function utc(y: number, m: number, d: number, h: number, mi: number): Date | null {
  const t = new Date(Date.UTC(y, m, d, h, mi));
  return t.getUTCDate() === d && t.getUTCHours() === h && t.getUTCMinutes() === mi ? t : null;
}
function closest(candidates: (Date | null)[], target: number): Date | null {
  let best: Date | null = null;
  for (const c of candidates) if (c && (!best || Math.abs(c.getTime() - target) < Math.abs(best.getTime() - target))) best = c;
  return best;
}

/** Parse a coded surface front bulletin (analysis or forecast) into one chart per valid time. */
export function parseCodedFronts(text: string, issued: Date): FrontChart[] {
  // A record can wrap; continuation lines begin with a digit.
  const records: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\d/.test(line) && records.length && !/VALID/.test(line)) records[records.length - 1] += ` ${line}`;
    else records.push(line);
  }

  const charts: FrontChart[] = [];
  let chart: FrontChart | null = null;
  for (const rec of records) {
    const v = /^(?:(\d+)HR PROG )?VALID (\d{6})Z$/.exec(rec);
    if (v) {
      const valid = v[1] ? forecastValid(v[2], issued, +v[1]) : analysisValid(v[2], issued);
      chart = valid ? { valid, forecast: !!v[1], fronts: [], centers: [] } : null;
      if (chart) charts.push(chart);
      continue;
    }
    if (!chart) continue;
    const tokens = rec.split(/\s+/);
    const key = tokens[0];
    if (key === "HIGHS" || key === "LOWS") {
      // Alternating pressure (mb) and position.
      for (let i = 1; i + 1 < tokens.length; i += 2) {
        const mb = +tokens[i], pos = parsePosition(tokens[i + 1]);
        if (pos && mb >= 850 && mb <= 1100) chart.centers.push({ kind: key === "HIGHS" ? "high" : "low", mb, lat: pos[0], lon: pos[1] });
      }
    } else if (TYPES[key]) {
      // Strength or trend words (WK, MDT, STG, FRMG, DSIPT) may follow the type; they are skipped.
      const points = tokens.slice(1).flatMap((t) => { const p = parsePosition(t); return p ? [p] : []; });
      if (points.length >= 2) chart.fronts.push({ type: TYPES[key], points });
    }
  }
  return charts;
}

/** Merge charts by valid time, oldest first; an analysis replaces a forecast for the same time. */
export function mergeCharts(charts: FrontChart[]): FrontChart[] {
  const byTime = new Map<number, FrontChart>();
  for (const c of charts) {
    const prev = byTime.get(c.valid.getTime());
    if (!prev || (prev.forecast && !c.forecast)) byTime.set(c.valid.getTime(), c);
  }
  return [...byTime.values()].sort((a, b) => a.valid.getTime() - b.valid.getTime());
}

/** The chart whose valid time is closest to `t` (no interpolation between charts). */
export function nearestChart(charts: FrontChart[], t: Date): FrontChart | null {
  let best: FrontChart | null = null;
  for (const c of charts)
    if (!best || Math.abs(c.valid.getTime() - t.getTime()) < Math.abs(best.valid.getTime() - t.getTime())) best = c;
  return best;
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { Accept: "application/ld+json" } });
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  return res.json();
}

async function latestBulletin(wmoId: string): Promise<FrontChart[]> {
  const list = await getJson(`${BASE}/products?type=COD&wmoid=${wmoId}&limit=1`);
  const id = list?.["@graph"]?.[0]?.id;
  if (typeof id !== "string") throw new Error("No front bulletin available");
  const product = await getJson(`${BASE}/products/${encodeURIComponent(id)}`);
  const issued = new Date(product?.issuanceTime);
  if (typeof product?.productText !== "string" || isNaN(issued.getTime())) throw new Error("Bad front bulletin");
  return parseCodedFronts(product.productText, issued);
}

/** Latest analysis (ASUS02, high resolution) plus the latest forecast charts (FSUS02). */
export async function fetchFrontCharts(): Promise<FrontChart[]> {
  const [analysis, forecast] = await Promise.all([latestBulletin("ASUS02"), latestBulletin("FSUS02").catch(() => [])]);
  const charts = mergeCharts([...analysis, ...forecast]);
  if (!charts.length) throw new Error("No front charts available");
  return charts;
}
