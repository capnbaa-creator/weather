import type { DayOutlook } from "../data/outlook";
import { describeWeather, type WeatherIcon } from "../lib/wmo";
import { dayOfMonth, weekdayName } from "../lib/time";
import { el } from "./sheet";

const SUN = "#ffd166", CLOUD = "#c3ccd6", DROP = "#6fb1ff", ICE = "#b9e3ff";
const cloud = (y = 0) => `<path d="M7 ${17 + y}h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 ${8.4 + y} 4.3 4.3 0 0 0 7 ${17 + y}z" fill="${CLOUD}"/>`;
const sun = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SUN}"/>`;
const drops = (c: string) => [8, 12, 16].map((x) => `<path d="M${x} 18.5l-1 3" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`).join("");

// Static, trusted markup: simple pictograms. Each tile also carries the condition as text for screen readers.
const ICONS: Record<WeatherIcon, string> = {
  clear: sun(12, 12, 5.5),
  partly: sun(16.5, 8, 4) + cloud(1),
  cloudy: cloud(),
  fog: cloud(-3) + [17, 20.5].map((y) => `<path d="M6 ${y}h12" stroke="${CLOUD}" stroke-width="1.8" stroke-linecap="round"/>`).join(""),
  rain: cloud(-3) + drops(DROP),
  ice: cloud(-3) + drops(ICE) + `<circle cx="19" cy="20" r="1.3" fill="${ICE}"/>`,
  snow: cloud(-3) + [8, 12, 16].map((x) => `<circle cx="${x}" cy="20" r="1.4" fill="#ffffff"/>`).join(""),
  storm: cloud(-3) + `<path d="M13 15l-3.5 4.5h3L11 23l4.5-5h-3z" fill="${SUN}"/>`,
  unknown: `<path d="M6 12h12" stroke="${CLOUD}" stroke-width="1.8" stroke-linecap="round"/>`,
};

const deg = (v: number | null) => (v === null ? "–" : `${Math.round(v)}°`);

/** "Today", then weekday with the date ("Tue 29"), so a weekday that appears twice in ten days is unambiguous. */
export function dayLabel(d: DayOutlook, index: number): string {
  if (index === 0) return "Today";
  const date = new Date(d.start * 1000 + 12 * 3600_000); // midday, clear of any daylight-saving shift at midnight
  return `${weekdayName(date)} ${dayOfMonth(date)}`;
}

/**
 * At-a-glance tiles for today and the days after. Four fit on screen; the rest scroll sideways.
 * A refresh of the same days keeps the scroll position; a different first day starts from the left.
 */
export function renderOutlook(root: HTMLElement, days: DayOutlook[], state: "loading" | "ready" | "failed") {
  const first = days.length ? String(days[0].start) : "";
  const keep = first !== "" && root.dataset.first === first ? root.scrollLeft : 0;
  root.dataset.first = first;
  root.replaceChildren();
  root.classList.toggle("scrolls", days.length > 4);
  root.classList.toggle("error", state === "failed" && !days.length);
  if (!days.length) {
    root.append(el("span", "o-msg", state === "loading" ? "Loading outlook…" : "Outlook unavailable · tap for forecast"));
    return;
  }
  for (const [i, d] of days.entries()) {
    const w = describeWeather(d.code);
    const tile = el("span", "o-tile");
    tile.title = w.label;
    const icon = el("span", "o-icon");
    icon.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" role="img" aria-label="${w.label}">${ICONS[w.icon]}</svg>`;
    const wet = d.precipIn !== null && d.precipIn >= 0.01;
    // Amount and chance share a line to keep the strip short; the amount is emphasised when measurable.
    const rain = el("span", "o-rain");
    rain.append(
      el("span", wet ? "wet" : undefined, d.precipIn === null ? "–" : `${d.precipIn.toFixed(2)} in`),
      el("span", "o-chance", d.chance === null ? "" : ` · ${Math.round(d.chance)}%`),
    );
    tile.append(el("span", "o-day", dayLabel(d, i)), icon, el("span", "o-temp", `${deg(d.hi)} / ${deg(d.lo)}`), rain);
    root.append(tile);
  }
  root.scrollLeft = keep;
}
