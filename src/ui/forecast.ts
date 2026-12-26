import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { MODELS, METRICS, fetchForecast, type Metric, type ModelForecast } from "../data/openmeteo";
import { accumulate, spreadAt } from "../lib/forecast";
import { DISPLAY_ZONE, formatCentral } from "../lib/time";

const CHARTS: Record<Metric, { title: string; unit: string; digits: number; short: string }> = {
  precip: { title: "Accumulated precipitation", unit: "in", digits: 2, short: "Rain in" },
  wind: { title: "Wind speed", unit: "mph", digits: 0, short: "Wind mph" },
  pressure: { title: "Sea-level pressure", unit: "inHg", digits: 2, short: "Press inHg" },
  temp: { title: "Temperature", unit: "°F", digits: 0, short: "Temp °F" },
};
const RANGES = [{ hours: 48, label: "48 hours" }, { hours: 168, label: "7 days" }];
const CACHE_MS = 20 * 60_000;
const INK = "#9aa6b2", GRID = "#27303a", AXIS = "#3d4854";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Full-screen sheet comparing forecast models at one point. */
export function createForecastSheet(root: HTMLElement, point: { lat: number; lon: number; name: string }) {
  let data: ModelForecast | null = null;
  let fetchedAt = 0;
  let rangeHours = RANGES[0].hours;
  let cursorIdx = 24;
  const hidden = new Set<string>();
  let plots: uPlot[] = [];
  let series: Record<Metric, (number | null)[][]> | null = null;

  root.replaceChildren();
  const head = el("div", "f-head");
  const titleBox = el("div");
  titleBox.append(el("div", "f-title", "Forecast models"), el("div", "f-sub", point.name));
  const close = el("button", "f-close", "✕");
  close.type = "button";
  close.setAttribute("aria-label", "Close forecast");
  head.append(titleBox, close);

  const filters = el("div", "f-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Time range");
  const rangeBtns = RANGES.map((r) => {
    const b = el("button", "f-range", r.label);
    b.type = "button";
    b.addEventListener("click", () => { rangeHours = r.hours; draw(); });
    filters.append(b);
    return b;
  });

  const status = el("div", "f-status");
  const table = el("table", "f-table");
  const charts = el("div", "f-charts");
  const foot = el("div", "f-foot");
  const credit = el("a", undefined, "Weather data by Open-Meteo.com");
  credit.href = "https://open-meteo.com/";
  credit.target = "_blank";
  credit.rel = "noopener";
  foot.append(
    el("div", undefined, "Each line is one model's forecast for this point. Where lines agree, confidence is higher; where they fan out, it is lower. Precipitation totals count from the top of the current hour. Lines end where a model's forecast ends."),
    credit,
  );
  root.append(head, filters, status, table, charts, foot);

  const fmt = (v: number | null | undefined, digits: number) => (v === null || v === undefined ? "–" : v.toFixed(digits));

  /** Legend and data table in one: a row per model, values at the selected time. */
  function renderTable() {
    table.replaceChildren();
    if (!data || !series) return;
    const n = Math.min(rangeHours, data.time.length);
    const idx = Math.max(0, Math.min(n - 1, cursorIdx));
    const now = new Date();

    const cap = el("caption", undefined, `At ${formatCentral(new Date(data.time[idx] * 1000), now)}`);
    cap.append(el("span", "f-hint", " · drag on a chart to change"));
    const hr = el("tr");
    hr.append(el("th", undefined, "Model"), ...METRICS.map((m) => el("th", "num", CHARTS[m].short)));
    const thead = el("thead");
    thead.append(hr);
    const tbody = el("tbody");

    MODELS.forEach((model, mi) => {
      const tr = el("tr", hidden.has(model.id) ? "off" : undefined);
      tr.tabIndex = 0;
      tr.setAttribute("role", "button");
      tr.setAttribute("aria-pressed", String(!hidden.has(model.id)));
      tr.title = model.note;
      const name = el("td", "f-model");
      const key = el("span", "f-key");
      key.style.background = model.color;
      name.append(key, el("span", undefined, model.label));
      if (model.ai) name.append(el("span", "f-ai", "AI"));
      tr.append(name, ...METRICS.map((m) => el("td", "num", fmt(series![m][mi][idx], CHARTS[m].digits))));
      const toggle = () => {
        if (hidden.has(model.id)) hidden.delete(model.id); else hidden.add(model.id);
        plots.forEach((p) => p.setSeries(mi + 1, { show: !hidden.has(model.id) }));
        renderTable();
      };
      tr.addEventListener("click", toggle);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
      tbody.append(tr);
    });

    const shown = (m: Metric) => series![m].filter((_, mi) => !hidden.has(MODELS[mi].id));
    const sr = el("tr", "f-spread");
    sr.append(el("td", undefined, "Spread"), ...METRICS.map((m) => el("td", "num", fmt(spreadAt(shown(m), idx), CHARTS[m].digits))));
    const tfoot = el("tfoot");
    tfoot.append(sr);
    table.append(cap, thead, tbody, tfoot);
  }

  function draw() {
    rangeBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(RANGES[i].hours === rangeHours)));
    plots.forEach((p) => p.destroy());
    plots = [];
    charts.replaceChildren();
    if (!data) { renderTable(); return; }

    const n = Math.min(rangeHours, data.time.length);
    const time = data.time.slice(0, n);
    series = {} as Record<Metric, (number | null)[][]>;
    for (const m of METRICS)
      series[m] = MODELS.map((model) => {
        const col = data!.models[model.id][m];
        return (m === "precip" ? accumulate(col) : col).slice(0, n);
      });
    cursorIdx = Math.min(cursorIdx, n - 1);

    const width = Math.max(280, charts.clientWidth);
    for (const m of METRICS) {
      const c = CHARTS[m];
      const box = el("section", "f-chart");
      box.append(el("h3", undefined, `${c.title} (${c.unit})`));
      charts.append(box);
      const axis = { stroke: INK, grid: { stroke: GRID, width: 1 }, ticks: { stroke: AXIS, width: 1 }, font: "11px system-ui" };
      const plot = new uPlot({
        width, height: 170,
        tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), DISPLAY_ZONE),
        legend: { show: false },
        cursor: { y: false, drag: { x: false, y: false }, sync: { key: "forecast" }, points: { size: 8 } },
        scales: { x: { time: true }, y: { range: (_u, min, max) => padRange(min, max, m) } },
        axes: [
          { ...axis, space: 60 },
          { ...axis, size: 46, values: (_u, vals) => vals.map((v) => v.toFixed(c.digits === 0 ? 0 : 2)) },
        ],
        series: [{}, ...MODELS.map((model) => ({
          label: model.label, stroke: model.color, width: 2, points: { show: false },
          show: !hidden.has(model.id), spanGaps: false,
        }))],
        hooks: { setCursor: [(u) => { const i = u.cursor.idx; if (typeof i === "number" && i !== cursorIdx) { cursorIdx = i; renderTable(); } }] },
      }, [time, ...series[m]] as uPlot.AlignedData, box);

      // uPlot follows the mouse; this adds finger dragging. Vertical swipes still scroll the sheet.
      const over = plot.over;
      over.style.touchAction = "pan-y";
      const move = (e: PointerEvent) => {
        if (e.pointerType === "mouse") return;
        const r = over.getBoundingClientRect();
        // The third argument (publish to the other synced charts) exists at runtime but is missing from the typings.
        (plot.setCursor as (o: { left: number; top: number }, fire?: boolean, pub?: boolean) => void)(
          { left: Math.max(0, Math.min(r.width, e.clientX - r.left)), top: r.height / 2 }, true, true);
      };
      over.addEventListener("pointerdown", move);
      over.addEventListener("pointermove", move);
      plots.push(plot);
    }
    renderTable();
  }

  function padRange(min: number | null, max: number | null, m: Metric): [number, number] {
    if (min === null || max === null) return [0, 1];
    if (m === "precip") return [0, Math.max(0.1, max * 1.1)];
    if (m === "wind") return [0, Math.max(10, max * 1.1)];
    const pad = Math.max((max - min) * 0.1, m === "pressure" ? 0.02 : 1);
    return [min - pad, max + pad];
  }

  async function load() {
    if (data && Date.now() - fetchedAt < CACHE_MS) return;
    status.textContent = data ? "Updating…" : "Loading forecasts…";
    status.classList.remove("error");
    charts.style.opacity = data ? "0.5" : "1"; // hold the previous render while refetching
    try {
      data = await fetchForecast(point.lat, point.lon);
      fetchedAt = Date.now();
      status.textContent = `Updated ${formatCentral(new Date(fetchedAt))}`;
      draw();
    } catch (e) {
      status.textContent = `Forecasts unavailable${e instanceof Error && e.message ? `: ${e.message}` : ""}` +
        (data ? ` · showing data from ${formatCentral(new Date(fetchedAt))}` : "");
      status.classList.add("error");
    }
    charts.style.opacity = "1";
  }

  function open() {
    root.hidden = false;
    document.body.classList.add("sheet-open");
    if (data) draw(); // container width is only known once visible
    load();
  }
  function hide() {
    root.hidden = true;
    document.body.classList.remove("sheet-open");
  }
  close.addEventListener("click", hide);
  window.addEventListener("resize", () => { if (!root.hidden && data) draw(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !root.hidden) hide(); });

  return { open, hide };
}
