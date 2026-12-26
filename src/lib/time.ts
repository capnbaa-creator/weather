// All radar timestamps are UTC. Display is always US Central, labelled with its zone.

export const DISPLAY_ZONE = "America/Chicago";

/** Format a Date as the UTC stamp Mesonet uses in layer names: YYYYMMDDHHMM. */
export function mesonetStamp(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    p(d.getUTCFullYear(), 4) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
    p(d.getUTCHours()) + p(d.getUTCMinutes())
  );
}

/** Parse a Mesonet YYYYMMDDHHMM stamp (UTC) into a Date. Throws on malformed input. */
export function parseMesonetStamp(s: string): Date {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (!m) throw new Error(`Bad Mesonet timestamp: ${s}`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi));
  // Date.UTC silently rolls over values like month 13; reject those.
  if (mesonetStamp(date) !== s) throw new Error(`Bad Mesonet timestamp: ${s}`);
  return date;
}

/** Round a Date down to the previous 5-minute boundary (radar frame cadence). */
export function floorTo5Min(d: Date): Date {
  const step = 5 * 60_000;
  return new Date(Math.floor(d.getTime() / step) * step);
}

/** e.g. "3:45 PM CST" — always Central, with the zone abbreviation. */
export function formatCentral(d: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: DISPLAY_ZONE, hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(d);
}

/** Whole minutes between a frame time and now (never negative). */
export function ageMinutes(frame: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - frame.getTime()) / 60_000));
}
