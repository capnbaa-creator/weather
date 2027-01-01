import { parseMesonetStamp } from "../lib/time";

import { IEM, iemJson } from "./iem";

/** Extract the valid time of the latest national composite from Mesonet's tms.json payload. */
export function parseLatestComposite(json: unknown): Date {
  const services = (json as { services?: { id: string; layername: string }[] }).services;
  const svc = services?.find((s) => s.id === "ridge_uscomp_n0q");
  if (!svc) throw new Error("Composite radar layer missing from Mesonet response");
  return parseMesonetStamp(svc.layername.split("-").pop() ?? "");
}

export async function fetchLatestComposite(): Promise<Date> {
  return parseLatestComposite(await iemJson("/json/tms.json", { cache: "no-store" }));
}

/** Read the model run (init) time from one HRRR frame's metadata file. */
export function parseHrrrInit(json: unknown): Date {
  const s = (json as { model_init_utc?: unknown }).model_init_utc;
  const d = typeof s === "string" ? new Date(s) : new Date(NaN);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(String(s)) || isNaN(d.getTime()))
    throw new Error("Bad HRRR metadata");
  return d;
}

/**
 * Mesonet replaces HRRR frames one at a time when a new run arrives. If the first and
 * last frames disagree, the new run is still being written, so use the older, complete one.
 */
export function pickCompleteRun(firstFrameInit: Date, lastFrameInit: Date): Date {
  return firstFrameInit.getTime() <= lastFrameInit.getTime() ? firstFrameInit : lastFrameInit;
}

export async function fetchHrrrInit(): Promise<Date> {
  const get = async (minute: string) =>
    parseHrrrInit(await iemJson(`/data/gis/images/4326/hrrr/refd_${minute}.json`, { cache: "no-store" }));
  const [first, last] = await Promise.all([get("0000"), get("1080")]);
  return pickCompleteRun(first, last);
}

export function tileUrl(layer: string): string {
  return `${IEM}/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png`;
}

// ---- Single-site radar ----

export interface RadarSite { id: string; name: string; lat: number; lon: number } // id without the leading K, e.g. "NQA"

/** WSR-88D (NEXRAD) sites from Mesonet's list of radars near a point. Airport terminal radars and the composite are left out. */
export function parseRadars(json: unknown): RadarSite[] {
  const radars = (json as { radars?: any[] } | null)?.radars;
  if (!Array.isArray(radars)) throw new Error("Bad radar list");
  return radars.flatMap((r) =>
    r?.type === "NEXRAD" && typeof r.id === "string" && typeof r.lat === "number" && typeof r.lon === "number"
      ? [{ id: r.id, name: String(r.name ?? r.id), lat: r.lat, lon: r.lon }] : []);
}

/** The site closest to a point, or null if the list is empty. */
export function nearestRadar(sites: RadarSite[], lat: number, lon: number): RadarSite | null {
  const d2 = (s: RadarSite) => ((s.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2 + (s.lat - lat) ** 2;
  return sites.reduce<RadarSite | null>((best, s) => (!best || d2(s) < d2(best) ? s : best), null);
}

/** Scan times from Mesonet's scan list, oldest first, without repeats. Times are given to the minute, in UTC. */
export function parseScans(json: unknown): Date[] {
  const scans = (json as { scans?: any[] } | null)?.scans;
  if (!Array.isArray(scans)) throw new Error("Bad scan list");
  const times = new Set<number>();
  for (const s of scans) {
    const m = typeof s?.ts === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})Z$/.exec(s.ts) : null;
    if (m) times.add(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  }
  return [...times].sort((a, b) => a - b).map((t) => new Date(t));
}

const minuteStamp = (d: Date) => d.toISOString().slice(0, 16) + "Z";

export async function fetchNearestRadar(lat: number, lon: number): Promise<RadarSite | null> {
  const start = minuteStamp(new Date(Date.now() - 3_600_000));
  return nearestRadar(parseRadars(await iemJson(`/json/radar.py?operation=available&lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&start=${start}`)), lat, lon);
}

/** Scan times for one site and product over the last `hours` hours. */
export async function fetchScans(siteId: string, product: string, hours = 2): Promise<Date[]> {
  const end = new Date(), start = new Date(end.getTime() - hours * 3_600_000);
  const q = `operation=list&radar=${encodeURIComponent(siteId)}&product=${encodeURIComponent(product)}&start=${minuteStamp(start)}&end=${minuteStamp(end)}`;
  return parseScans(await iemJson(`/json/radar.py?${q}`, { cache: "no-store" }));
}

// ---- Satellite imagery (GOES-East, continental US sector) ----

export const SATELLITE_LAYER = { visible: "goes_east_conus_ch02", infrared: "goes_east_conus_ch13" } as const;
const SATELLITE_META = { visible: "channel02/GOES-19_C02.json", infrared: "channel13/GOES-19_C13.json" } as const;

/** When the current image was taken, from the image's metadata file. */
export function parseSatelliteTime(json: unknown): Date {
  const v = (json as { meta?: { valid?: unknown } } | null)?.meta?.valid;
  const d = typeof v === "string" ? new Date(v) : new Date(NaN);
  if (isNaN(d.getTime())) throw new Error("Bad satellite metadata");
  return d;
}

export async function fetchSatelliteTime(product: keyof typeof SATELLITE_META): Promise<Date> {
  return parseSatelliteTime(await iemJson(`/data/gis/images/GOES/conus/${SATELLITE_META[product]}`, { cache: "no-store" }));
}

// ---- Radar-estimated precipitation totals (MRMS) ----

export type TotalHours = 1 | 24 | 72;
export const TOTAL_HOURS: TotalHours[] = [1, 24, 72];
export const totalLayer = (hours: TotalHours): string => `mrms::p${hours}h-0`;

/** The period a totals image covers, from its metadata file. */
export function parseTotalPeriod(json: unknown): { start: Date; end: Date } {
  const m = (json as { meta?: { start_valid?: unknown; end_valid?: unknown } } | null)?.meta;
  const start = typeof m?.start_valid === "string" ? new Date(m.start_valid) : new Date(NaN);
  const end = typeof m?.end_valid === "string" ? new Date(m.end_valid) : new Date(NaN);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) throw new Error("Bad totals metadata");
  return { start, end };
}

export async function fetchTotalPeriod(hours: TotalHours): Promise<{ start: Date; end: Date }> {
  return parseTotalPeriod(await iemJson(`/data/gis/images/4326/mrms/p${hours}h.json`, { cache: "no-store" }));
}
