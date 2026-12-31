// WMO weather interpretation codes, as used by Open-Meteo.

// Sky icons, least to most cloud: "clear" (sun), "mostly" (sun with a small cloud), "partly" (cloud with the sun peeking out), "cloudy".
export type WeatherIcon = "clear" | "mostly" | "partly" | "cloudy" | "fog" | "rain" | "ice" | "snow" | "storm" | "unknown";

export function describeWeather(code: number | null): { icon: WeatherIcon; label: string } {
  if (code === null) return { icon: "unknown", label: "Not available" };
  if (code === 0) return { icon: "clear", label: "Sunny" };
  if (code === 1) return { icon: "mostly", label: "Mostly sunny" };
  if (code === 2) return { icon: "partly", label: "Mostly cloudy" };
  if (code === 3) return { icon: "cloudy", label: "Cloudy" };
  if (code === 45 || code === 48) return { icon: "fog", label: "Fog" };
  if (code === 56 || code === 57) return { icon: "ice", label: "Freezing drizzle" };
  if (code >= 51 && code <= 55) return { icon: "rain", label: "Drizzle" };
  if (code === 66 || code === 67) return { icon: "ice", label: "Freezing rain" };
  if (code >= 61 && code <= 65) return { icon: "rain", label: "Rain" };
  if (code >= 71 && code <= 77) return { icon: "snow", label: "Snow" };
  if (code >= 80 && code <= 82) return { icon: "rain", label: "Showers" };
  if (code === 85 || code === 86) return { icon: "snow", label: "Snow showers" };
  if (code >= 95 && code <= 99) return { icon: "storm", label: "Thunderstorms" };
  return { icon: "unknown", label: "Not available" };
}

// ---- Choosing one condition to stand for a whole day ----
// The forecast service's own daily code is "the most severe condition on a given day", so one foggy
// or overcast hour before dawn would label an otherwise sunny day. These helpers pick what prevails
// during daylight instead.

export interface HourSky {
  code: number | null;
  isDay: boolean;
  cloud: number | null; // effective cloud cover, %, or null if unknown
}

/**
 * Cloud cover as it affects sunshine: low and middle cloud count in full, thin high cloud at half.
 * Falls back to the total when the layers are not given. All values in percent.
 */
export function effectiveCloud(total: number | null, low: number | null, mid: number | null, high: number | null): number | null {
  if (low === null || mid === null || high === null) return total;
  const layered = Math.max(low, mid, high * 0.5);
  return total === null ? layered : Math.min(total, layered);
}

// Cloud cover bands for the four sky icons, in percent. The first two are the user's; the last follows
// the National Weather Service, which reserves "cloudy" for 88% and above.
export const SKY_BANDS = { sunny: 25, mostlySunny: 50, mostlyCloudy: 87 };

/** Sky-only code from cloud cover: 0 sunny, 1 mostly sunny, 2 mostly cloudy, 3 cloudy (overcast). */
export function skyCodeFromCloud(pct: number): 0 | 1 | 2 | 3 {
  return pct <= SKY_BANDS.sunny ? 0 : pct <= SKY_BANDS.mostlySunny ? 1 : pct <= SKY_BANDS.mostlyCloudy ? 2 : 3;
}

/** For an hour with no precipitation or fog, restate the sky from effective cloud cover when it is known. */
export function refineSkyCode(code: number | null, cloud: number | null): number | null {
  return code !== null && code <= 3 && cloud !== null ? skyCodeFromCloud(cloud) : code;
}

/**
 * The condition that best represents a day, from its hours:
 * - precipitation, if it falls in at least 2 daylight hours or a fifth of them (the most severe kind seen);
 * - fog, only if it covers at least half of the daylight hours;
 * - otherwise the sky, from average daylight cloud cover.
 * Night hours are ignored unless there are no daylight hours. Returns null if nothing usable was given.
 */
export function dayCondition(hours: HourSky[]): number | null {
  const known = hours.filter((h) => h.code !== null);
  const day = known.some((h) => h.isDay) ? known.filter((h) => h.isDay) : known;
  if (!day.length) return null;
  const wet = day.filter((h) => h.code! >= 51);
  if (wet.length >= Math.max(2, day.length * 0.2)) return Math.max(...wet.map((h) => h.code!));
  if (day.filter((h) => h.code === 45 || h.code === 48).length >= day.length / 2) return 45;
  const clouds = day.flatMap((h) => (h.cloud === null ? [] : [h.cloud]));
  if (clouds.length >= day.length / 2) return skyCodeFromCloud(clouds.reduce((a, b) => a + b, 0) / clouds.length);
  // No cloud cover: take the middle of the hourly sky codes rather than the worst.
  const sky = day.map((h) => Math.min(h.code!, 3)).sort((a, b) => a - b);
  return sky[Math.floor((sky.length - 1) / 2)];
}
