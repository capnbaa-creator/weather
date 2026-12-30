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

/** "7:07 AM – 4:55 PM CST": the zone is given once when both times share it. */
export function sunText(rise: string, set: string): string {
  const zone = rise.split(" ").pop() ?? "";
  return zone && set.endsWith(` ${zone}`) ? `${rise.slice(0, -zone.length - 1)} – ${set}` : `${rise} – ${set}`;
}

/** Whole miles from 3 up; one decimal below, where the difference matters. */
export function visibilityText(miles: number): string {
  return miles >= 3 ? `${Math.round(miles)} mi` : `${miles.toFixed(miles < 1 ? 2 : 1).replace(/\.?0+$/, "")} mi`;
}

export type CardLevel = 0 | 1 | 2; // 0: one-line banner, 1: the essentials, 2: everything

/** The two parts of the minimized banner; either may be missing. */
export function bannerParts(history: Observation[]): { temp: string | null; wind: string | null } {
  const temp = history.find((o) => o.tempF !== null), wind = history.find((o) => o.windMph !== null);
  return {
    temp: temp ? `${Math.round(temp.tempF!)}°F` : null,
    wind: wind ? windText(wind).replace(/, gusts (\d+)$/, " G$1") : null,
  };
}

/** The one-line summary for the minimized banner: "43°F · NE 5 mph". */
export function bannerText(history: Observation[]): string {
  const { temp, wind } = bannerParts(history);
  return [temp, wind].filter(Boolean).join(" · ") || "No report";
}

/**
 * The conditions card at one of three sizes. Each tap steps to the next:
 * a one-line banner, then temperature, feels-like, wind and humidity, then everything.
 */
export function renderConditions(el: HTMLElement, station: Station | null, history: Observation[], failed: boolean,
                                 level: CardLevel = 0, sky: SkyDay | null = null) {
  el.dataset.level = String(level);
  const latest = history[0];
  if (!station || !latest) {
    el.innerHTML = `<div class="c-head">${failed ? "Conditions unavailable" : "Loading conditions…"}</div>`;
    el.classList.toggle("stale", failed);
    return;
  }
  const now = new Date();
  // Individual reports can lack a field; use the newest report that has each.
  const wind = history.find((o) => o.windMph !== null) ?? latest;
  const temp = history.find((o) => o.tempF !== null);
  const arrow = wind.windMph !== null && Math.round(wind.windMph) > 0 && wind.windFromDeg !== null ? windArrow(wind.windFromDeg) : "";
  // Airport stations normally report at least hourly; flag anything older than 90 minutes, at every size.
  el.classList.toggle("stale", failed || ageMinutes(latest.time, now) > 90);
  el.title = station.name;
  const more = (text: string) => `<span class="c-more">${text}</span>`;

  if (level === 0) {
    const b = bannerParts(history);
    const text = b.temp && b.wind ? `<span>${b.temp} ·</span>${arrow}<span>${b.wind}</span>` : `<span>${bannerText(history)}</span>`;
    el.innerHTML = `<div class="c-banner">${text}${more("▾")}</div>`;
    return;
  }

  const row = (key: string, val: string) => `<div class="c-row"><span class="c-key">${key}</span><span class="c-val">${val}</span></div>`;
  const rows: string[] = [];
  if (temp) {
    const t = Math.round(temp.tempF!), f = temp.feelsF === null ? null : Math.round(temp.feelsF);
    rows.push(row("Temp", `${t}°F`));
    rows.push(row("Feels like", f === null ? "not reported" : `${f}°F`));
  }
  rows.push(row("Wind", `${arrow}${windText(wind)}`));
  const humid = history.find((o) => o.humidity !== null);
  if (humid) rows.push(row("Humidity", `${Math.round(humid.humidity!)}%`));

  if (level === 2) {
    if (humid && humid.dewF !== null) rows.push(row("Dew point", `${Math.round(humid.dewF)}°F`));
    const samples = history.flatMap((o) => (o.pressureInHg === null ? [] : [{ time: o.time, inHg: o.pressureInHg }]));
    if (samples.length) {
      const trend = pressureTrend(samples);
      const t = trend
        ? `<span class="c-trend">${TREND_GLYPH[trend.label]} ${trend.delta > 0 ? "+" : trend.delta < 0 ? "−" : ""}${Math.abs(trend.delta).toFixed(2)} / 3 h · ${trend.label}</span>`
        : `<span class="c-trend">3 h trend unavailable</span>`;
      rows.push(row("Pressure", `${samples[0].inHg.toFixed(2)} inHg`) + t);
    } else {
      rows.push(row("Pressure", "not reported"));
    }
    const vis = history.find((o) => o.visMi !== null);
    if (vis) rows.push(row("Visibility", visibilityText(vis.visMi!)));
    if (sky?.uvMax != null) rows.push(row("UV index", `${Math.round(sky.uvMax)} · ${uvCategory(sky.uvMax)} <span class="c-dim">today's peak</span>`));
    if (sky?.sunrise != null && sky.sunset != null)
      rows.push(row("Sun", sunText(formatTime(new Date(sky.sunrise * 1000)), formatTime(new Date(sky.sunset * 1000)))));
    const moon = moonPhase(now);
    rows.push(row("Moon", `${moon.name} · ${Math.round(moon.illumination * 100)}% lit`));
  }

  el.innerHTML =
    `<div class="c-head">${station.id} · ${formatTime(latest.time, now)}</div>` +
    `<div class="c-age">${formatOffset(latest.time, now)}${failed ? " · update failed" : ""}</div>` + rows.join("") +
    `<div class="c-foot">${more(level === 1 ? "More ▾" : "Close ▴")}</div>`;
}
