import { ktToMph, mbToInHg } from "../lib/units";

import { iemJson } from "./iem";

const API = "/api/1";

export interface Observation {
  time: Date;
  windFromDeg: number | null; // direction the wind blows FROM
  windMph: number | null;
  gustMph: number | null;
  pressureInHg: number | null; // altimeter setting
  tempF: number | null;
  feelsF: number | null;       // wind chill or heat index, as computed by the source
  dewF: number | null;
  humidity: number | null;     // relative, %
  visMi: number | null;
}

/** A station's newest report plus what is needed to request its history. */
export interface Current {
  obs: Observation;
  network: string;      // Mesonet network, e.g. TN_ASOS
  utcOffsetMin: number; // station local time minus UTC, in minutes
}

const num = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);

/** Mesonet omits the leading K of US airport identifiers (KMEM -> MEM). */
export function iemId(nwsId: string): string {
  return /^K[A-Z0-9]{3}$/.test(nwsId) ? nwsId.slice(1) : nwsId;
}

/** Parse "YYYY-MM-DDTHH:MM[:SS]" (or with a space) as if it were UTC; NaN if malformed. */
function wallClockMs(s: unknown): number {
  const m = typeof s === "string" ? /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s) : null;
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : NaN;
}

function parseRow(r: any): Observation | null {
  const s = r?.utc_valid;
  if (typeof s !== "string" || !s.endsWith("Z")) return null;
  const ms = wallClockMs(s);
  if (isNaN(ms)) return null;
  const kt = num(r.sknt), gust = num(r.gust), alti = num(r.alti), mslp = num(r.mslp);
  return {
    time: new Date(ms),
    windFromDeg: num(r.drct),
    windMph: kt === null ? null : ktToMph(kt),
    gustMph: gust === null ? null : ktToMph(gust),
    // Altimeter setting is what US barometers and forecasts quote; fall back to sea-level pressure.
    pressureInHg: alti ?? (mslp === null ? null : mbToInHg(mslp)),
    tempF: num(r.tmpf),
    feelsF: num(r.feel),
    dewF: num(r.dwpf),
    humidity: num(r.relh),
    visMi: num(r.vsby),
  };
}

/** A station whose newest report is older than this is treated as not reporting. */
export const MAX_REPORT_AGE_MIN = 120;

/**
 * Newest report per station, keyed by Mesonet station id. Airport networks only. The service
 * returns a station's last report however old it is, so with `now` given, stale ones are dropped.
 */
export function parseCurrents(json: unknown, now?: Date, maxAgeMin = MAX_REPORT_AGE_MIN): Map<string, Current> {
  const out = new Map<string, Current>();
  for (const r of (json as { data?: any[] }).data ?? []) {
    const obs = parseRow(r);
    if (!obs || typeof r.station !== "string" || typeof r.network !== "string" || !r.network.endsWith("_ASOS")) continue;
    if (out.has(r.station)) continue;
    if (now && now.getTime() - obs.time.getTime() > maxAgeMin * 60_000) continue;
    const offset = (wallClockMs(r.local_valid) - obs.time.getTime()) / 60_000;
    out.set(r.station, { obs, network: r.network, utcOffsetMin: isFinite(offset) ? Math.round(offset) : 0 });
  }
  return out;
}

/** History rows, newest first. */
export function parseHistory(json: unknown): Observation[] {
  return ((json as { data?: any[] }).data ?? [])
    .flatMap((r) => parseRow(r) ?? [])
    .sort((a, b) => b.time.getTime() - a.time.getTime());
}

/** Merge report lists, newest first, dropping duplicate times and anything older than `sinceMs`. */
export function mergeHistory(lists: Observation[][], sinceMs: number): Observation[] {
  const byTime = new Map<number, Observation>();
  for (const o of lists.flat()) if (o.time.getTime() >= sinceMs && !byTime.has(o.time.getTime())) byTime.set(o.time.getTime(), o);
  return [...byTime.values()].sort((a, b) => b.time.getTime() - a.time.getTime());
}

/**
 * Mesonet serves history one station-local calendar day at a time. Returns the local
 * date(s), as YYYY-MM-DD, needed to cover the last `hours` hours (two just after midnight).
 */
export function historyDates(now: Date, utcOffsetMin: number, hours = 4): string[] {
  const day = (ms: number) => new Date(ms + utcOffsetMin * 60_000).toISOString().slice(0, 10);
  return [...new Set([day(now.getTime() - hours * 3_600_000), day(now.getTime())])];
}

export async function fetchCurrents(iemIds: string[]): Promise<Map<string, Current>> {
  const q = iemIds.map((id) => `station=${encodeURIComponent(id)}`).join("&");
  return parseCurrents(await iemJson(`${API}/currents.json?${q}`), new Date());
}

/** The last `hours` hours of reports for one station, newest first. */
export async function fetchHistory(id: string, current: Current, hours = 4): Promise<Observation[]> {
  const now = new Date();
  const days = await Promise.all(historyDates(now, current.utcOffsetMin, hours).map((date) =>
    iemJson(`${API}/obhistory.json?station=${encodeURIComponent(id)}&network=${encodeURIComponent(current.network)}&date=${date}`)
      .then(parseHistory)));
  // History is cached for up to 10 minutes, so include the newest report explicitly.
  return mergeHistory([[current.obs], ...days], now.getTime() - hours * 3_600_000);
}
