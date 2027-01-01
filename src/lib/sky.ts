// Sun, moon, and UV helpers.

export interface MoonPhase {
  fraction: number;      // 0 = new, 0.5 = full, approaching 1 = new again
  illumination: number;  // 0 to 1
  name: string;
}

const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14); // 6 January 2000, 18:14 UTC

/**
 * Moon phase from the mean lunar cycle. Accurate to within about half a day,
 * which is enough to name the phase and give the lit fraction to a few percent.
 */
export function moonPhase(date: Date): MoonPhase {
  const cycles = (date.getTime() - KNOWN_NEW_MOON) / 86_400_000 / SYNODIC_DAYS;
  const fraction = cycles - Math.floor(cycles);
  const illumination = (1 - Math.cos(2 * Math.PI * fraction)) / 2;
  const name =
    fraction < 0.03 || fraction >= 0.97 ? "New moon"
    : fraction < 0.22 ? "Waxing crescent"
    : fraction < 0.28 ? "First quarter"
    : fraction < 0.47 ? "Waxing gibbous"
    : fraction < 0.53 ? "Full moon"
    : fraction < 0.72 ? "Waning gibbous"
    : fraction < 0.78 ? "Last quarter"
    : "Waning crescent";
  return { fraction, illumination, name };
}

/** World Health Organization exposure category for a UV index. */
export function uvCategory(uv: number): string {
  const v = Math.round(uv);
  return v <= 2 ? "Low" : v <= 5 ? "Moderate" : v <= 7 ? "High" : v <= 10 ? "Very high" : "Extreme";
}

/**
 * Height of the sun above the horizon, in degrees, at a place and time. Uses a simple
 * declination formula and ignores the equation of time: accurate to a degree or two,
 * which is ample for deciding whether a place is in daylight.
 */
export function solarElevationDeg(date: Date, lat: number, lon: number): number {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = (date.getTime() - start) / 86_400_000;
  const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const hourAngle = 15 * (utcHours + lon / 15 - 12);
  const sinEl = Math.sin(lat * rad) * Math.sin(declination * rad) + Math.cos(lat * rad) * Math.cos(declination * rad) * Math.cos(hourAngle * rad);
  return Math.asin(Math.max(-1, Math.min(1, sinEl))) / rad;
}

export type SatelliteProduct = "visible" | "infrared";

/**
 * Visible imagery shows clouds as the eye would, but only in daylight, and it is dim and
 * shadowed near sunrise and sunset. Infrared works day and night. Use visible once the sun
 * is reasonably high.
 */
export function satelliteProduct(sunElevationDeg: number): SatelliteProduct {
  return sunElevationDeg > 12 ? "visible" : "infrared";
}
