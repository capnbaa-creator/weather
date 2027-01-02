import { BEST_MATCH, fetchLocalForecast, LOCAL_MODELS, modelLabel, readModelChoice, type ForecastSeries, type LocalForecast } from "../data/localForecast";
import { nightBands, precipOnset, splitBySnow, totalBetween, totalOver } from "../lib/forecast";
import { displayZone, formatTime, hourLabel, sameLocalDay } from "../lib/time";
import { weatherIcon } from "./icons";
import { fetchDiscussion, type ForecastDiscussion } from "../data/discussion";
import { axisStyle, baseOptions, enableTouchCursor, uPlot } from "./chartkit";
import { createSheetFrame, el } from "./sheet";

const RANGES = [
  { label: "24 h · 15 min", fine: true, steps: 97 },
  { label: "3 days", fine: false, steps: 73 },
  { label: "7 days", fine: false, steps: 169 },
];
const CACHE_MS = 15 * 60_000;
const MODEL_KEY = "weather.localmodel.v1";
const SERIES_1 = "#338ced", SERIES_2 = "#e76624", SERIES_3 = "#00a888"; // validated categorical slots 1-3 (dark)
const NIGHT = "rgba(0, 0, 0, 0.28)";

type Column = (number | null)[];
const fmt = (v: number | null | undefined, digits: number) => (v === null || v === undefined ? "–" : v.toFixed(digits));

/** Full-screen sheet: the short-term forecast for one point at 15-minute or hourly steps. */
export function createLocalSheet(root: HTMLElement, initial: { lat: number; lon: number; name: string }, getOffice: () => string | null = () => null) {
  let point = initial;
  let discussion: ForecastDiscussion | null = null;
  let discussionFor = "";        // the office the loaded discussion came from
  let discussionAt = 0;
  let discussionState: "idle" | "loading" | "failed" = "idle";
  let data: LocalForecast | null = null;
  let fetchedAt = 0;
  let range = RANGES[0];
  let cursorIdx = 0;
  let plots: uPlot[] = [];
  let shown: ForecastSeries | null = null;
  let model = BEST_MATCH;
  try { model = readModelChoice(localStorage.getItem(MODEL_KEY)); } catch { /* storage unavailable: use the blend */ }

  const frame = createSheetFrame(root, {
    title: "Local forecast", sub: point.name, ranges: RANGES.map((r) => r.label),
    onRange: (i) => { range = RANGES[i]; cursorIdx = 0; draw(); },
    onOpen: () => { if (data) draw(); load(); loadDiscussion(); },
    onResize: () => { if (data) draw(); },
  });
  const { status } = frame;
  const sunLine = el("div", "l-sun");
  const summary = el("section", "l-summary");
  const hours = el("section", "l-hours");
  const readout = el("section", "l-readout");
  const charts = el("div", "f-charts");
  const foot = el("div", "f-foot");
  const credit = el("a", undefined, "Weather data by Open-Meteo.com");
  credit.href = "https://open-meteo.com/";
  credit.target = "_blank";
  credit.rel = "noopener";
  const footText = el("div");
  foot.append(footText, credit);
  function renderFoot() {
    const source = model === BEST_MATCH
      ? "Forecast from Open-Meteo's automatic model blend (HRRR near term). True 15-minute model output covers roughly the first 18 hours; later 15-minute values are interpolated from hourly data."
      : `Forecast from the ${modelLabel(model)} model alone (${LOCAL_MODELS.find((m) => m.id === model)?.note}), via Open-Meteo.${data?.fineInterpolated ? " This model supplies hourly values only; the 15-minute view is worked out from them." : ""} The day tiles on the main screen still use the automatic blend.`;
    footText.textContent = `${source} Each precipitation bar is the amount falling in the interval ending at that time, as liquid; bars are marked as snow when any snowfall is forecast in that interval. Shaded bands are night.`;
  }

  // Model picker: the automatic blend, or one model on its own.
  const picker = el("label", "l-model");
  const select = el("select");
  select.setAttribute("aria-label", "Forecast model");
  for (const m of LOCAL_MODELS) {
    const o = el("option", undefined, `${m.label} · ${m.note}`);
    o.value = m.id;
    select.append(o);
  }
  select.value = model;
  const modelNote = el("div", "l-model-note");
  picker.append(el("span", undefined, "Model"), select);
  select.addEventListener("change", () => {
    model = readModelChoice(select.value);
    try { localStorage.setItem(MODEL_KEY, model); } catch { /* not persisted */ }
    data = null; fetchedAt = 0; cursorIdx = 0;
    draw();
    load();
  });

  const jump = el("button", "l-jump", "Forecaster's discussion ↓");
  jump.type = "button";
  const talk = el("section", "l-talk");
  jump.addEventListener("click", () => talk.scrollIntoView({ behavior: "smooth", block: "start" }));
  // The readout stays pinned only while its charts are on screen: sticky positioning ends with this wrapper.
  const chartWrap = el("div", "l-chartwrap");
  chartWrap.append(readout, charts);
  frame.content.append(picker, modelNote, sunLine, jump, hours, summary, chartWrap, talk, foot);

  /** The local NWS office's written reasoning. Primary sections open; aviation, marine, and the like folded. */
  function renderDiscussion() {
    talk.replaceChildren(el("h3", undefined, "Forecaster's discussion"));
    if (!discussion) {
      talk.append(el("p", "l-talk-note", discussionState === "loading" ? "Loading…" : discussionState === "failed" ? "The discussion could not be loaded." : "Not available for this place."));
      return;
    }
    talk.append(el("p", "l-talk-note", `National Weather Service ${discussion.office} · issued ${formatTime(discussion.issued, new Date())}`));
    for (const sec of discussion.sections) {
      const d = el("details", "l-talk-sec");
      d.open = sec.primary;
      d.append(el("summary", undefined, sec.title));
      if (sec.note) d.append(el("p", "l-talk-note", sec.note));
      let list: HTMLElement | null = null;
      for (const b of sec.blocks) {
        if (b.kind === "bullet") { if (!list) { list = el("ul"); d.append(list); } list.append(el("li", undefined, b.text)); continue; }
        list = null;
        d.append(el("p", b.kind === "line" ? "l-talk-line" : undefined, b.text));
      }
      talk.append(d);
    }
  }

  async function loadDiscussion() {
    const office = getOffice();
    if (!office) { if (discussionFor) { discussion = null; discussionFor = ""; } discussionState = "idle"; renderDiscussion(); return; }
    if (discussion && discussionFor === office && Date.now() - discussionAt < 20 * 60_000) { renderDiscussion(); return; }
    if (discussionFor !== office) discussion = null;
    discussionState = "loading";
    renderDiscussion();
    try {
      const got = await fetchDiscussion(office);
      if (getOffice() !== office) return; // the place changed while this was loading
      discussion = got;
      discussionFor = office;
      discussionAt = Date.now();
      discussionState = "idle";
    } catch {
      if (getOffice() !== office) return;
      discussionState = "failed";
    }
    renderDiscussion();
  }

  const tile = (label: string, value: string, sub?: string) => {
    const t = el("div", "l-tile");
    t.append(el("div", "l-tile-label", label), el("div", "l-tile-value", value));
    if (sub) t.append(el("div", "l-tile-sub", sub));
    return t;
  };
  const inches = (v: number | null) => (v === null ? "–" : `${v.toFixed(2)} in`);

  /** Headline precipitation amounts; independent of the selected range. */
  function renderSummary() {
    summary.replaceChildren();
    sunLine.textContent = "";
    if (!data) return;
    const now = new Date();
    const today = data.sun.find((d) => sameLocalDay(new Date(d.rise * 1000), now));
    if (today) sunLine.textContent = `Sunrise ${formatTime(new Date(today.rise * 1000))} · Sunset ${formatTime(new Date(today.set * 1000))}`;

    const { fine, hourly } = data;
    const onset = precipOnset(fine.time, fine.precip) ?? precipOnset(hourly.time, hourly.precip);
    let text: string;
    const start = fine.time[0], horizon = data.horizon ?? start;
    const covers = (hours: number) => horizon >= start + hours * 3600 - 1800; // does the model reach this far ahead?
    if (onset === null) text = covers(168) ? "No measurable precipitation in the next 7 days." : `No measurable precipitation through ${formatTime(new Date(horizon * 1000), now)}, where this model ends.`;
    else if (onset * 1000 <= now.getTime()) text = "Measurable precipitation is expected in the current interval.";
    else text = `Measurable precipitation first expected around ${formatTime(new Date(onset * 1000), now)}.`;
    summary.append(el("h3", undefined, "Precipitation amounts"), el("p", "l-onset", text));
    // Snow depth is a different measure from the liquid totals in the tiles, so it gets its own line.
    const snow24 = totalOver(fine.snow, 96), snow72 = totalOver(hourly.snow, 72);
    if ((snow24 ?? 0) >= 0.1 || (snow72 ?? 0) >= 0.1)
      summary.append(el("p", "l-snow", `Snowfall: ${(snow24 ?? 0).toFixed(1)} in over the next 24 hours, ${Math.max(snow72 ?? 0, snow24 ?? 0).toFixed(1)} in over 3 days.`));
    // The 3-day total extends the 24-hour total with hourly data, so the tiles never contradict each other.
    const day1 = totalOver(fine.precip, 96), fineEnd = fine.time[Math.min(96, fine.time.length - 1)];
    const later = totalBetween(hourly.time, hourly.precip, fineEnd, fine.time[0] + 72 * 3600);
    const day3 = day1 === null && later === null ? null : Math.round(((day1 ?? 0) + (later ?? 0)) * 1000) / 1000;
    const tiles = el("div", "l-tiles");
    tiles.append(
      // A total over a period the model does not fully cover would be an undercount, so it is left blank.
      tile("Next hour", covers(1) ? inches(totalOver(fine.precip, 4)) : "–"),
      tile("Next 6 h", covers(6) ? inches(totalOver(fine.precip, 24)) : "–"),
      tile("Next 24 h", covers(24) ? inches(day1) : "–"),
      tile("Next 3 days", covers(72) ? inches(day3) : "–", covers(72) ? undefined : "not covered"),
    );
    summary.append(tiles);
  }

  /** Hour-by-hour sky conditions for the next two days: icon, temperature, and chance of precipitation. */
  function renderHours() {
    hours.replaceChildren();
    if (!data) return;
    const h = data.hourly, now = Date.now() / 1000;
    if (h.code.every((c) => c === null)) return; // the service did not supply sky conditions
    const strip = el("div", "l-hour-strip");
    // Start at the hour in progress; the series may begin slightly before it.
    const first = Math.max(0, h.time.findIndex((t) => t + 3600 > now));
    for (let i = first; i < Math.min(h.time.length, first + 48); i++) {
      const cell = el("div", "l-hour");
      const t = new Date(h.time[i] * 1000);
      const label = i === first ? "Now" : hourLabel(t);
      // Mark the first hour of each new day so a two-day strip stays readable.
      if (i > first && !sameLocalDay(t, new Date(h.time[i - 1] * 1000))) cell.classList.add("newday");
      cell.append(
        el("span", "l-hour-time", label),
        weatherIcon(h.code[i], h.isDay[i] !== 0, 28),
        el("span", "l-hour-temp", h.temp[i] === null ? "–" : `${Math.round(h.temp[i]!)}°`),
        el("span", "l-hour-chance", h.chance[i] === null ? "" : `${Math.round(h.chance[i]!)}%`),
      );
      strip.append(cell);
    }
    hours.append(el("h3", undefined, "Hour by hour"), strip);
  }

  /** Values at the selected time: the tooltip's content, always visible, values leading. */
  function renderReadout() {
    readout.replaceChildren();
    if (!shown || !data) return;
    const i = Math.max(0, Math.min(shown.time.length - 1, cursorIdx));
    const t = shown.time[i];
    const cap = el("div", "l-at", `At ${formatTime(new Date(t * 1000), new Date())}`);
    cap.append(el("span", "f-hint", " · drag on a chart to change"));
    // Chance of precipitation is hourly; use the hour this time falls in.
    const h = data.hourly.time.findIndex((ht) => ht >= t);
    const chance = h >= 0 ? data.hourly.chance[h] : null;
    const gust = shown.gust[i];
    const tiles = el("div", "l-tiles");
    tiles.append(
      tile("Precip", inches(shown.precip[i]), (shown.snow[i] ?? 0) > 0 ? `snow ${shown.snow[i]!.toFixed(1)} in` : chance === null ? (range.fine ? "per 15 min" : "per hour") : `${fmt(chance, 0)}% chance`),
      tile("Temp", shown.temp[i] === null ? "–" : `${fmt(shown.temp[i], 0)}°F`),
      tile("Wind", shown.wind[i] === null ? "–" : `${fmt(shown.wind[i], 0)} mph`, gust === null ? undefined : `gusts ${fmt(gust, 0)}`),
      tile("Pressure", shown.pressure[i] === null ? "–" : fmt(shown.pressure[i], 2), "inHg"),
    );
    readout.append(cap, tiles);
  }

  function draw() {
    plots.forEach((p) => p.destroy());
    plots = [];
    charts.replaceChildren();
    renderSummary();
    renderHours();
    renderFoot();
    // Say how far ahead a single model reaches, when that is short of the 7 days the screen can show.
    const reach = data && data.horizon !== null && model !== BEST_MATCH ? Math.round((data.horizon - Date.now() / 1000) / 3600) : null;
    modelNote.textContent = reach !== null && reach < 160 ? `${modelLabel(model)} forecasts about ${reach >= 48 ? `${Math.round(reach / 24)} days` : `${reach} hours`} ahead, to ${formatTime(new Date(data!.horizon! * 1000), new Date())}.` : "";
    if (!data) { shown = null; renderReadout(); return; }

    const src = range.fine ? data.fine : data.hourly;
    const n = Math.min(range.steps, src.time.length);
    const cut = (c: Column) => c.slice(0, n);
    shown = { time: src.time.slice(0, n), temp: cut(src.temp), precip: cut(src.precip), wind: cut(src.wind), gust: cut(src.gust), pressure: cut(src.pressure), chance: cut(src.chance), snow: cut(src.snow), code: cut(src.code), isDay: cut(src.isDay) };
    cursorIdx = Math.min(cursorIdx, n - 1);
    const time = shown.time;
    const bands = nightBands(data.sun, time[0], time[n - 1]);
    const width = Math.max(280, charts.clientWidth);

    const shadeNight = (u: uPlot) => {
      const { ctx, bbox } = u;
      ctx.save();
      ctx.fillStyle = NIGHT;
      for (const [a, b] of bands) {
        const x0 = u.valToPos(a, "x", true), x1 = u.valToPos(b, "x", true);
        ctx.fillRect(x0, bbox.top, x1 - x0, bbox.height);
      }
      ctx.restore();
    };

    const add = (title: string, legend: { label: string; color: string }[] | null, digits: number,
                 yRange: (min: number, max: number) => [number, number], series: uPlot.Series[], cols: Column[]) => {
      const box = el("section", "f-chart");
      const h = el("h3", undefined, title);
      if (legend) {
        const lg = el("span", "l-legend");
        for (const item of legend) {
          const key = el("span", "f-key");
          key.style.background = item.color;
          lg.append(key, el("span", undefined, item.label));
        }
        h.append(lg);
      }
      box.append(h);
      charts.append(box);
      const plot = new uPlot({
        ...baseOptions(width, 150, "local"),
        scales: { x: { time: true }, y: { range: (_u, min, max) => (min === null || max === null ? [0, 1] : yRange(min, max)) } },
        axes: [{ ...axisStyle, space: 60 }, { ...axisStyle, size: 46, values: (_u, vals) => vals.map((v) => v.toFixed(digits)) }],
        series: [{}, ...series],
        hooks: {
          drawClear: [shadeNight],
          setCursor: [(u) => { const i = u.cursor.idx; if (typeof i === "number" && i !== cursorIdx) { cursorIdx = i; renderReadout(); } }],
        },
      }, [time, ...cols] as uPlot.AlignedData, box);
      enableTouchCursor(plot);
      plots.push(plot);
    };
    const line = (label: string, color: string): uPlot.Series => ({ label, stroke: color, width: 2, points: { show: false }, spanGaps: false });

    // Bars end at their timestamp: each covers the interval the amount fell in.
    const bars = uPlot.paths.bars!({ size: [0.8, 24], align: -1, radius: 0.25 });
    const split = splitBySnow(shown.precip, shown.snow);
    const bar = (label: string, color: string): uPlot.Series => ({ label, fill: color, stroke: color, width: 0, paths: bars, points: { show: false } });
    const per = range.fine ? "15 min" : "hour";
    if (split.anySnow)
      add(`Precipitation (in per ${per}, liquid)`, [{ label: "Rain", color: SERIES_1 }, { label: "Snow", color: SERIES_3 }], 2,
        (_min, max) => [0, Math.max(0.05, max * 1.15)], [bar("Rain", SERIES_1), bar("Snow", SERIES_3)], [split.rain, split.snowy]);
    else
      add(`Precipitation (in per ${per})`, null, 2, (_min, max) => [0, Math.max(0.05, max * 1.15)], [bar("Precipitation", SERIES_1)], [shown.precip]);
    add("Temperature (°F)", null, 0, (min, max) => [Math.floor(min - 2), Math.ceil(max + 2)], [line("Temperature", SERIES_1)], [shown.temp]);
    add("Wind (mph)", [{ label: "Sustained", color: SERIES_1 }, { label: "Gusts", color: SERIES_2 }], 0,
      (_min, max) => [0, Math.max(10, max * 1.1)], [line("Sustained", SERIES_1), line("Gusts", SERIES_2)], [shown.wind, shown.gust]);
    add("Sea-level pressure (inHg)", null, 2, (min, max) => { const pad = Math.max((max - min) * 0.1, 0.02); return [min - pad, max + pad]; },
      [line("Pressure", SERIES_1)], [shown.pressure]);
    renderReadout();
  }

  async function load() {
    if (data && Date.now() - fetchedAt < CACHE_MS) return;
    status.textContent = data ? "Updating…" : "Loading forecast…";
    status.classList.remove("error");
    charts.style.opacity = data ? "0.5" : "1"; // hold the previous render while refetching
    const asked = point, askedModel = model;
    try {
      const got = await fetchLocalForecast(point.lat, point.lon, displayZone(), model);
      if (asked !== point || askedModel !== model) return; // the place or the model changed while this was loading
      data = got;
      fetchedAt = Date.now();
      status.textContent = `Updated ${formatTime(new Date(fetchedAt))}`;
      cursorIdx = 0;
      draw();
    } catch (e) {
      if (asked !== point || askedModel !== model) return;
      status.textContent = `Forecast unavailable${e instanceof Error && e.message ? `: ${e.message}` : ""}` +
        (data ? ` · showing data from ${formatTime(new Date(fetchedAt))}` : "");
      status.classList.add("error");
    }
    charts.style.opacity = "1";
  }

  /** Switch to another place: drop its predecessor's data so nothing stale is shown under the new name. */
  function setPlace(next: { lat: number; lon: number; name: string }) {
    point = next;
    frame.setSub(next.name);
    data = null;
    fetchedAt = 0;
    cursorIdx = 0;
    discussion = null; discussionFor = ""; discussionState = "idle";
    renderDiscussion();
    if (frame.isOpen()) loadDiscussion();
    status.textContent = "";
    draw();
    if (frame.isOpen()) load();
  }

  /** Load the discussion if the sheet is open and the forecast office has become known or changed. */
  const refreshDiscussion = () => { if (frame.isOpen()) loadDiscussion(); };
  return { open: frame.open, hide: frame.hide, setPlace, refreshDiscussion };
}
