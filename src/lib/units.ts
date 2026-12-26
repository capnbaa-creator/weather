// NWS reports SI values with a unit code. Convert to US display units.

export interface Quantity { value: number | null; unitCode?: string }

const PA_PER_INHG = 3386.389;

export function paToInHg(pa: number): number { return pa / PA_PER_INHG; }
export function cToF(c: number): number { return (c * 9) / 5 + 32; }

/** Wind speed in mph from an NWS quantity; null if missing or in an unknown unit. */
export function speedMph(q: Quantity | null | undefined): number | null {
  if (!q || q.value === null || q.value === undefined) return null;
  if (q.unitCode === "wmoUnit:km_h-1") return q.value * 0.621371;
  if (q.unitCode === "wmoUnit:m_s-1") return q.value * 2.236936;
  return null;
}

const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** 16-point compass name for a bearing in degrees (the direction wind blows FROM). */
export function compass16(deg: number): string {
  return POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
