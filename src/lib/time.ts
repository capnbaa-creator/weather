// All data timestamps are UTC. Display follows the time zone of the place being viewed,
// always labelled with its abbreviation (CST, EST, ...).

export const HOME_ZONE = "America/Chicago";
let zone = HOME_ZONE;

export const displayZone = () => zone;

/** Switch the display zone to an IANA name. Returns false, changing nothing, if the name is not valid. */
export function setDisplayZone(tz: string | null | undefined): boolean {
  if (!tz) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { return false; }
  zone = tz;
  return true;
}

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

const dayKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** True if two instants fall on the same calendar day in the display zone. */
export function sameLocalDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b);
}

/**
 * e.g. "3:45 PM CST": the display zone's time, with the zone abbreviation.
 * If `relativeTo` is given and falls on a different calendar day there,
 * the weekday is added ("Sat 9:15 AM CST") so tomorrow is never mistaken for today.
 */
export function formatTime(d: Date, relativeTo?: Date): string {
  const otherDay = relativeTo !== undefined && !sameLocalDay(d, relativeTo);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: "short",
    ...(otherDay ? { weekday: "short" } : {}),
  }).format(d).replace(",", "");
}

/** Hour only, e.g. "3 PM", in the display zone. */
export function hourLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric" }).format(d);
}

/** Day of the month (1-31) in the display zone. */
export function dayOfMonth(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, day: "numeric" }).format(d));
}

/** Short weekday name ("Mon") in the display zone. */
export function weekdayName(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(d);
}

/** Whole minutes between a frame time and now (never negative). */
export function ageMinutes(frame: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - frame.getTime()) / 60_000));
}

/** "now", "12 min ago", "1 h 5 min ago", "in 2 h 50 min", "in 3 h". */
export function formatOffset(target: Date, now: Date): string {
  const mins = Math.trunc((target.getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(mins);
  if (abs === 0) return "now";
  const h = Math.floor(abs / 60), m = abs % 60;
  const span = h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  return mins < 0 ? `${span} ago` : `in ${span}`;
}
