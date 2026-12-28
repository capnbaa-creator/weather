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
