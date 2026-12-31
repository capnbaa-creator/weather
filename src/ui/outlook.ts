import type { DayOutlook } from "../data/outlook";
import { describeWeather } from "../lib/wmo";
import { weatherIcon } from "./icons";
import { dayOfMonth, weekdayName } from "../lib/time";
import { el } from "./sheet";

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
    const icon = weatherIcon(d.code, true, 32);
    icon.classList.add("o-icon");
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
