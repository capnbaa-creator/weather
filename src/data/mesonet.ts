import { parseMesonetStamp } from "../lib/time";

const BASE = "https://mesonet.agron.iastate.edu";

export interface RadarFrame {
  layer: string; // Mesonet tile layer name, e.g. ridge::USCOMP-N0Q-202612242145
  valid: Date;
}

/** Extract the latest national composite frame from Mesonet's tms.json payload. */
export function parseLatestComposite(json: unknown): RadarFrame {
  const services = (json as { services?: { id: string; layername: string }[] }).services;
  const svc = services?.find((s) => s.id === "ridge_uscomp_n0q");
  if (!svc) throw new Error("Composite radar layer missing from Mesonet response");
  const stamp = svc.layername.split("-").pop() ?? "";
  return { layer: svc.layername, valid: parseMesonetStamp(stamp) };
}

export async function fetchLatestComposite(): Promise<RadarFrame> {
  const res = await fetch(`${BASE}/json/tms.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Mesonet returned ${res.status}`);
  return parseLatestComposite(await res.json());
}

export function tileUrl(layer: string): string {
  return `${BASE}/cache/tile.py/1.0.0/${layer}/{z}/{x}/{y}.png`;
}
