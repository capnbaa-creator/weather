import { describeWeather, type WeatherIcon } from "../lib/wmo";

// Simple pictograms for sky conditions. Static, trusted markup; each carries its meaning as a text label too.
const SUN = "#ffd166", MOON = "#e6e9f2", CLOUD = "#c3ccd6", DROP = "#6fb1ff", ICE = "#b9e3ff";
const cloud = (y = 0) => `<path d="M7 ${17 + y}h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 ${8.4 + y} 4.3 4.3 0 0 0 7 ${17 + y}z" fill="${CLOUD}"/>`;
const sun = (cx: number, cy: number, r: number) => {
  const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180), f = (v: number) => v.toFixed(1);
    return `M${f(cx + c * (r + 1.6))} ${f(cy + s * (r + 1.6))}L${f(cx + c * (r + 3.4))} ${f(cy + s * (r + 3.4))}`;
  }).join("");
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SUN}"/><path d="${rays}" stroke="${SUN}" stroke-width="1.5" stroke-linecap="round"/>`;
};
// A crescent: a disc with an offset disc cut away.
const moon = (cx: number, cy: number, r: number) =>
  `<path d="M${cx + r * 0.25} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.75} ${r * 1.55}a${r * 0.8} ${r * 0.8} 0 0 1 ${-r * 0.75} ${-r * 1.55}z" fill="${MOON}"/>`;
const drops = (c: string) => [8, 12, 16].map((x) => `<path d="M${x} 18.5l-1 3" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`).join("");

type IconKey = WeatherIcon | "clear-night" | "mostly-night" | "partly-night";
// A small cloud tucked at the lower right, for skies that are mostly clear.
const smallCloud = `<g transform="translate(8.6 9.4) scale(0.62)">${cloud()}</g>`;
const ICONS: Record<IconKey, string> = {
  clear: sun(12, 12, 4.6),
  "clear-night": moon(11.5, 12, 6),
  mostly: sun(10.2, 10, 4.4) + smallCloud,
  "mostly-night": moon(9.8, 10, 5.6) + smallCloud,
  partly: sun(16.2, 8.2, 3.2) + cloud(1),
  "partly-night": moon(15.5, 8.5, 4.6) + cloud(1),
  cloudy: cloud(),
  fog: cloud(-3) + [17, 20.5].map((y) => `<path d="M6 ${y}h12" stroke="${CLOUD}" stroke-width="1.8" stroke-linecap="round"/>`).join(""),
  rain: cloud(-3) + drops(DROP),
  ice: cloud(-3) + drops(ICE) + `<circle cx="19" cy="20" r="1.3" fill="${ICE}"/>`,
  snow: cloud(-3) + [8, 12, 16].map((x) => `<circle cx="${x}" cy="20" r="1.4" fill="#ffffff"/>`).join(""),
  storm: cloud(-3) + `<path d="M13 15l-3.5 4.5h3L11 23l4.5-5h-3z" fill="${SUN}"/>`,
  unknown: `<path d="M6 12h12" stroke="${CLOUD}" stroke-width="1.8" stroke-linecap="round"/>`,
};

/** Which pictogram to draw: skies that show the sun by day show the moon at night. */
export function iconKey(code: number | null, isDay = true): IconKey {
  const icon = describeWeather(code).icon;
  return !isDay && (icon === "clear" || icon === "mostly" || icon === "partly") ? `${icon}-night` : icon;
}

/** The condition in words; clear skies are "Sunny" by day and "Clear" at night. */
export function conditionLabel(code: number | null, isDay = true): string {
  const label = describeWeather(code).label;
  return isDay ? label : label.replace("Sunny", "Clear").replace("sunny", "clear");
}

/** An element holding the pictogram for a WMO weather code, labelled for screen readers and on hover. */
export function weatherIcon(code: number | null, isDay = true, size = 28): HTMLElement {
  const label = conditionLabel(code, isDay);
  const span = document.createElement("span");
  span.className = "wx-icon";
  span.title = label;
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" role="img" aria-label="${label}">${ICONS[iconKey(code, isDay)]}</svg>`;
  return span;
}
