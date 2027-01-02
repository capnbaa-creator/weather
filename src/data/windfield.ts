import { iemJson } from "./iem";
import { ktToMph } from "../lib/units";
import { windComponents, type WindStation } from "../lib/windfield";

export interface WindReports { stations: WindStation[]; newest: Date | null }

/**
 * Current wind at every airport station in the response. Reports older than `maxAgeMin` are
 * dropped: the service returns a station's last report however old it is. A calm report has no
 * direction and counts as zero wind; a report with speed but no direction is unusable.
 */
export function parseWindReports(json: unknown, now: Date, maxAgeMin = 90): WindReports {
  const stations: WindStation[] = [];
  let newest = 0;
  for (const r of (json as { data?: any[] } | null)?.data ?? []) {
    const t = typeof r?.utc_valid === "string" ? Date.parse(r.utc_valid) : NaN;
    if (!isFinite(t) || now.getTime() - t > maxAgeMin * 60_000 || t - now.getTime() > 10 * 60_000) continue;
    if (typeof r.lat !== "number" || typeof r.lon !== "number" || typeof r.sknt !== "number" || !isFinite(r.sknt) || r.sknt < 0) continue;
    const calm = r.sknt === 0;
    if (!calm && (typeof r.drct !== "number" || !isFinite(r.drct))) continue;
    const { u, v } = calm ? { u: 0, v: 0 } : windComponents(ktToMph(r.sknt), r.drct);
    stations.push({ lat: r.lat, lon: r.lon, u, v });
    if (t > newest) newest = t;
  }
  return { stations, newest: newest ? new Date(newest) : null };
}

/** One request covers every airport station in the country (about 2,500 reports). */
export async function fetchWindReports(now = new Date()): Promise<WindReports> {
  return parseWindReports(await iemJson("/api/1/currents.json?networkclass=ASOS&country=US"), now);
}
