import { parseMesonetStamp } from "../lib/time";

const BASE = "https://mesonet.agron.iastate.edu";

/** Extract the valid time of the latest national composite from Mesonet's tms.json payload. */
export function parseLatestComposite(json: unknown): Date {
  const services = (json as { services?: { id: string; layername: string }[] }).services;
  const svc = services?.find((s) => s.id === "ridge_uscomp_n0q");
  if (!svc) throw new Error("Composite radar layer missing from Mesonet response");
  return parseMesonetStamp(svc.layername.split("-").pop() ?? "");
}

export async function fetchLatestComposite(): Promise<Date> {
  const res = await fetch(`${BASE}/json/tms.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Mesonet returned ${res.status}`);
  return parseLatestComposite(await res.json());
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
  const get = async (minute: string) => {
    const res = await fetch(`${BASE}/data/gis/images/4326/hrrr/refd_${minute}.json`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Mesonet returned ${res.status}`);
    return parseHrrrInit(await res.json());
  };
  const [first, last] = await Promise.all([get("0000"), get("1080")]);
  return pickCompleteRun(first, last);
}

export function tileUrl(layer: string): string {
  return `${BASE}/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png`;
}
