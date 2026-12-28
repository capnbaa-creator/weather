import type { Station } from "../data/nws";
import type { Observation } from "../data/observations";
import { pressureTrend } from "../lib/pressure";
import { ageMinutes, formatTime, formatOffset } from "../lib/time";
import { compass16 } from "../lib/units";
import { moonPhase, uvCategory } from "../lib/sky";
import type { SkyDay } from "../data/outlook";

/** Arrow glyph that points the way the wind is blowing TOWARD. */
export function windArrow(fromDeg: number, size = 14): string {
  return `<svg class="arrow" width="${size}" height="${size}" viewBox="0 0 16 16" style="transform:rotate(${(fromDeg + 180) % 360}deg)" aria-hidden="true"><path d="M8 1 L13 14 L8 11 L3 14 Z" fill="currentColor"/></svg>`;
}

export function windText(o: Observation): string {
  if (o.windMph === null) return "not reported";
  const mph = Math.round(o.windMph);
  if (mph === 0) return "Calm";
  const dir = o.windFromDeg === null ? "Variable" : compass16(o.windFromDeg);
  return `${dir} ${mph} mph` + (o.gustMph !== null ? `, gusts ${Math.round(o.gustMph)}` : "");
}

const TREND_GLYPH: Record<string, string> = {
  "Rising rapidly": "↑", "Rising slowly": "↗", "Steady": "→", "Falling slowly": "↘", "Falling rapidly": "↓",
};

/** "43°F", or "43°F · feels 38°F" when wind chill or heat index differs by 2° or more. */
export function tempText(tempF: number, feelsF: number | null): string {
  const t = Math.round(tempF), f = feelsF === null ? null : Math.round(feelsF);
  return f !== null && Math.abs(f - t) >= 2 ? `${t}°F · feels ${f}°F` : `${t}°F`;
}

/** "7:07 AM – 4:55 PM CST": the zone is given once when both times share it. */
export function sunText(rise: string, set: string): string {
  const zone = rise.split(" ").pop() ?? "";
  return zone && set.endsWith(` ${zone}`) ? `${rise.slice(0, -zone.length - 1)} – ${set}` : `${rise} – ${set}`;
}

/** Whole miles from 3 up; one decimal below, where the difference matters. */
export function visibilityText(miles: number): string {
  return miles >= 3 ? `${Math.round(miles)} mi` : `${miles.toFixed(miles < 1 ? 2 : 1).replace(/\.?0+$/, "")} mi`;
}

export function renderConditions(el: HTMLElement, station: Station | null, history: Observation[], failed: boolean,
                                 expanded = false, sky: SkyDay | null = null) {
  const latest = history[0];
  if (!station || !latest) {
    el.innerHTML = `<div class="c-head">${failed ? "Conditions unavailable" : "Loading conditions…"}</div>`;
    el.classList.toggle("stale", failed);
    return;
  }
  const now = new Date();
  // Pressure and wind can be missing from individual reports; use the newest report that has each.
  const wind = history.find((o) => o.windMph !== null) ?? latest;
  const samples = history.flatMap((o) => (o.pressureInHg === null ? [] : [{ time: o.time, inHg: o.pressureInHg }]));
  const trend = pressureTrend(samples);

  const rows: string[] = [];
  const arrow = wind.windMph !== null && Math.round(wind.windMph) > 0 && wind.windFromDeg !== null ? windArrow(wind.windFromDeg) : "";
  rows.push(`<div class="c-row"><span class="c-key">Wind</span><span class="c-val">${arrow}${windText(wind)}</span></div>`);
  if (samples.length) {
    const t = trend
      ? `<span class="c-trend">${TREND_GLYPH[trend.label]} ${trend.delta > 0 ? "+" : trend.delta < 0 ? "−" : ""}${Math.abs(trend.delta).toFixed(2)} / 3 h · ${trend.label}</span>`
      : `<span class="c-trend">3 h trend unavailable</span>`;
    rows.push(`<div class="c-row"><span class="c-key">Pressure</span><span class="c-val">${samples[0].inHg.toFixed(2)} inHg</span></div>${t}`);
  } else {
    rows.push(`<div class="c-row"><span class="c-key">Pressure</span><span class="c-val">not reported</span></div>`);
  }
  // Five-minute reports omit temperature; use the newest report that has one.
  const temp = history.find((o) => o.tempF !== null);
  const row = (key: string, val: string) => `<div class="c-row"><span class="c-key">${key}</span><span class="c-val">${val}</span></div>`;
  if (temp) rows.push(row("Temp", tempText(temp.tempF!, temp.feelsF)));

  if (expanded) {
    const humid = history.find((o) => o.humidity !== null);
    if (humid) rows.push(row("Humidity", `${Math.round(humid.humidity!)}%` + (humid.dewF !== null ? ` · dew point ${Math.round(humid.dewF)}°F` : "")));
    const vis = history.find((o) => o.visMi !== null);
    if (vis) rows.push(row("Visibility", visibilityText(vis.visMi!)));
    if (sky?.uvMax != null) rows.push(row("UV index", `${Math.round(sky.uvMax)} · ${uvCategory(sky.uvMax)} <span class="c-dim">today's peak</span>`));
    if (sky?.sunrise != null && sky.sunset != null)
      rows.push(row("Sun", sunText(formatTime(new Date(sky.sunrise * 1000)), formatTime(new Date(sky.sunset * 1000)))));
    const moon = moonPhase(now);
    rows.push(row("Moon", `${moon.name} · ${Math.round(moon.illumination * 100)}% lit`));
  }
  rows.push(`<div class="c-more">${expanded ? "Less ▴" : "More ▾"}</div>`);

  // Airport stations normally report at least hourly; flag anything older than 90 minutes.
  el.classList.toggle("stale", failed || ageMinutes(latest.time, now) > 90);
  el.innerHTML =
    `<div class="c-head">${station.id} · ${formatTime(latest.time, now)}</div>` +
    `<div class="c-age">${formatOffset(latest.time, now)}${failed ? " · update failed" : ""}</div>` + rows.join("");
  el.title = station.name;
}
