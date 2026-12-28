import "leaflet/dist/leaflet.css";
import "./style.css";
import { createMap, createStreetsLayer, focusOn, HOME_POINT, HOME_STATES } from "./map/map";
import { createAlertLayer } from "./map/alerts";
import { createFrontLayer } from "./map/fronts";
import { createLocator } from "./map/locate";
import { fetchFrontCharts, nearestChart, type FrontChart } from "./data/fronts";
import { createLayerMenu } from "./ui/layers";
import { fetchAreaAlerts, fetchPointAlerts } from "./data/alerts";
import { createAlertsUi, type AlertState } from "./ui/alerts";
import { createWindLayer } from "./map/wind";
import { fetchStations, type Station } from "./data/nws";
import { fetchCurrents, fetchHistory, iemId, type Current, type Observation } from "./data/observations";
import { renderConditions } from "./ui/conditions";
import { createForecastSheet } from "./ui/forecast";
import { createLocalSheet } from "./ui/local";
import { fetchOutlook, fromToday, type DayOutlook } from "./data/outlook";
import { renderOutlook } from "./ui/outlook";
import { createRadarPlayer } from "./map/player";
import { fetchHrrrInit, fetchLatestComposite } from "./data/mesonet";
import { buildTimeline, nearestIndex, nowIndex, type Frame } from "./lib/timeline";
import { ageMinutes, formatCentral, formatOffset } from "./lib/time";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panel = $("panel"), badge = $("badge"), statusMain = $("status-main"), statusSub = $("status-sub");
const playBtn = $<HTMLButtonElement>("play"), nowBtn = $<HTMLButtonElement>("now");
const scrub = $<HTMLInputElement>("scrub");

const map = createMap($("map"));
const player = createRadarPlayer(map);

let frames: Frame[] = [];
let index = 0;
let latestObs: Date | null = null;
let hrrrInit: Date | null = null;
let updateFailed = false;
let playTimer: number | undefined;
let waited = 0;

function render() {
  if (!frames.length) {
    statusMain.textContent = updateFailed ? "Radar unavailable" : "Loading…";
    return;
  }
  const f = frames[index], now = new Date();
  const forecast = f.kind === "fcst";
  panel.classList.toggle("forecast", forecast);
  badge.textContent = forecast ? "FORECAST" : "RADAR";
  statusMain.textContent = formatCentral(f.valid, now);
  let sub = formatOffset(f.valid, now);
  if (forecast && hrrrInit) sub += ` · HRRR model, ${formatCentral(hrrrInit, now)} run`;
  if (updateFailed) sub += " · update failed";
  statusSub.textContent = sub;
  // A healthy composite is under ~10 minutes old; flag stale data or failed updates.
  panel.classList.toggle("stale", updateFailed || (latestObs !== null && ageMinutes(latestObs, now) > 15));
}

function select(i: number) {
  if (!frames.length) return;
  index = Math.max(0, Math.min(frames.length - 1, i));
  scrub.value = String(index);
  player.show(frames, index);
  render();
  syncFronts();
}

function stop() {
  clearTimeout(playTimer);
  playTimer = undefined;
  playBtn.textContent = "▶";
  playBtn.setAttribute("aria-label", "Play");
}

function tick() {
  const next = (index + 1) % frames.length;
  // Wait briefly for the next frame's tiles so playback does not show stale imagery.
  if (!player.ready(frames[next]) && waited < 2000) {
    waited += 100;
    playTimer = window.setTimeout(tick, 100);
    return;
  }
  waited = 0;
  select(next);
  playTimer = window.setTimeout(tick, next === frames.length - 1 ? 1800 : 220);
}

playBtn.addEventListener("click", () => {
  if (playTimer !== undefined) return stop();
  if (frames.length < 2) return;
  playBtn.textContent = "❚❚";
  playBtn.setAttribute("aria-label", "Pause");
  waited = 0;
  playTimer = window.setTimeout(tick, 0);
});
scrub.addEventListener("input", () => { stop(); select(Number(scrub.value)); });
nowBtn.addEventListener("click", () => { stop(); select(nowIndex(frames)); });

async function refresh() {
  try {
    // Forecast frames are optional: radar still works if the model metadata is unavailable.
    const [obs, init] = await Promise.all([fetchLatestComposite(), fetchHrrrInit().catch(() => hrrrInit)]);
    updateFailed = false;
    if (obs.getTime() !== latestObs?.getTime() || init?.getTime() !== hrrrInit?.getTime()) {
      const atNow = !frames.length || index === nowIndex(frames);
      const viewing = frames[index]?.valid;
      latestObs = obs;
      hrrrInit = init;
      frames = buildTimeline(obs, init);
      scrub.max = String(frames.length - 1);
      scrub.style.setProperty("--now", `${(nowIndex(frames) / (frames.length - 1)) * 100}%`);
      // Follow the newest radar frame if the user was on it; otherwise hold their place in time.
      select(atNow || !viewing ? nowIndex(frames) : nearestIndex(frames, viewing));
      return;
    }
  } catch {
    updateFailed = true;
  }
  render();
}

refresh();
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

// ---- Local conditions: wind and pressure at the nearest airport stations ----
// NWS supplies the list of nearby stations; Iowa Mesonet supplies the observations.

const conditionsEl = $("conditions");
let stations: Station[] = [];
let selectedId: string | null = null;
let history: Observation[] = [];
const latestByStation = new Map<string, Observation>();
let conditionsFailed = false;
let conditionsSeq = 0;

const selected = () => stations.find((s) => s.id === selectedId) ?? null;
const windLayer = createWindLayer(map, (id) => {
  if (id === selectedId) return;
  selectedId = id;
  history = [];
  refreshConditions();
});

function renderLocal() {
  renderConditions(conditionsEl, selected(), history, conditionsFailed);
  windLayer.update(stations, latestByStation, selectedId);
}

async function refreshConditions() {
  const seq = ++conditionsSeq;
  renderLocal();
  try {
    if (!stations.length) {
      stations = await fetchStations(HOME_POINT.lat, HOME_POINT.lon);
      selectedId ??= stations[0]?.id ?? null;
    }
    const currents: Map<string, Current> = await fetchCurrents(stations.map((s) => iemId(s.id)));
    if (seq !== conditionsSeq) return; // a newer refresh (or station change) superseded this one
    latestByStation.clear();
    for (const s of stations) {
      const c = currents.get(iemId(s.id));
      if (c) latestByStation.set(s.id, c.obs);
    }
    const id = selectedId, current = id ? currents.get(iemId(id)) : undefined;
    if (!id || !current) throw new Error("No report for the selected station");
    renderLocal(); // map arrows can update before the history arrives
    const hist = await fetchHistory(iemId(id), current);
    if (seq !== conditionsSeq) return;
    history = hist;
    conditionsFailed = false;
  } catch {
    if (seq !== conditionsSeq) return;
    conditionsFailed = true;
  }
  renderLocal();
}

refreshConditions();
setInterval(refreshConditions, 3 * 60_000);
setInterval(renderLocal, 60_000); // keep "x min ago" current between fetches
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshConditions(); });

// ---- Forecast model comparison ----

const forecastSheet = createForecastSheet($("forecast"), { ...HOME_POINT, name: "Memphis / Southaven" });
$("open-forecast").addEventListener("click", () => { stop(); forecastSheet.open(); });

// ---- Local forecast ----

const localSheet = createLocalSheet($("local"), { ...HOME_POINT, name: "Memphis / Southaven" });
$("open-local").addEventListener("click", () => { stop(); localSheet.open(); });

// ---- Alerts ----

const alertsUi = createAlertsUi($<HTMLButtonElement>("alert-banner"), $<HTMLButtonElement>("open-alerts"), $("alerts"),
  "Tennessee, Mississippi, Arkansas", "Memphis / Southaven");
const alertLayer = createAlertLayer(map, (id) => { stop(); alertsUi.open(id); });
let alertState: AlertState = { here: [], region: [], failed: false, updated: null };

async function refreshAlerts() {
  try {
    const [here, region] = await Promise.all([fetchPointAlerts(HOME_POINT.lat, HOME_POINT.lon), fetchAreaAlerts(HOME_STATES)]);
    alertState = { here, region, failed: false, updated: new Date() };
  } catch {
    // Keep showing the last known alerts, but mark them as unconfirmed.
    alertState = { ...alertState, failed: true };
  }
  alertsUi.update(alertState);
  alertLayer.update(alertState.region);
}

refreshAlerts();
setInterval(refreshAlerts, 2 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshAlerts(); });

// ---- Fronts ----
// WPC issues an analysis every 3 hours and forecasts at fixed lead times. The chart nearest
// the selected timeline frame is shown as issued; positions are never interpolated between charts.

const frontLayer = createFrontLayer(map);
const frontsLabel = $("status-fronts");
let frontCharts: FrontChart[] = [];
let frontsFailed = false;
let frontsOn = false;

function syncFronts() {
  frontsLabel.hidden = !frontsOn;
  if (!frontsOn) return;
  const chart = frames.length ? nearestChart(frontCharts, frames[index].valid) : null;
  frontLayer.setChart(chart);
  frontsLabel.classList.toggle("error", !chart);
  frontsLabel.textContent = chart
    ? `Fronts: WPC ${chart.forecast ? "forecast for" : "analysis at"} ${formatCentral(chart.valid, new Date())}`
    : frontsFailed ? "Fronts unavailable" : "Loading fronts…";
}

async function refreshFronts() {
  if (!frontsOn) return;
  try {
    frontCharts = await fetchFrontCharts();
    frontsFailed = false;
  } catch {
    frontsFailed = true; // keep any charts already loaded
  }
  syncFronts();
}
setInterval(refreshFronts, 15 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshFronts(); });

// ---- Layer menu ----

const streetsLayer = createStreetsLayer(map);

function applyLayer(id: string, on: boolean) {
  if (id === "radar") player.setEnabled(on);
  else if (id === "streets") streetsLayer.setVisible(on);
  else if (id === "wind") windLayer.setVisible(on);
  else if (id === "warnings") alertLayer.setVisible(on);
  else if (id === "fronts") {
    frontsOn = on;
    frontLayer.setVisible(on);
    syncFronts();
    if (on && !frontCharts.length) refreshFronts();
  }
}
const LAYERS = [
  { id: "radar", label: "Radar", note: "observed and future", on: true },
  { id: "streets", label: "Streets", note: "highways and major roads", on: true },
  { id: "fronts", label: "Fronts", note: "with highs and lows", on: false },
  { id: "wind", label: "Wind", note: "station arrows", on: true },
  { id: "warnings", label: "Warnings", note: "outlines", on: true },
];
const layerMenu = createLayerMenu($<HTMLButtonElement>("open-layers"), $("layers"), LAYERS, applyLayer);
for (const l of LAYERS) applyLayer(l.id, layerMenu.isOn(l.id));

// ---- Outlook strip ----

const outlookEl = $<HTMLButtonElement>("outlook");
let outlookDays: DayOutlook[] = [];
let outlookFetchedAt = 0;

async function refreshOutlook() {
  if (Date.now() - outlookFetchedAt < 30 * 60_000) {
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "ready"); // "Today" still moves on at midnight
    return;
  }
  if (!outlookDays.length) renderOutlook(outlookEl, [], "loading");
  try {
    outlookDays = await fetchOutlook(HOME_POINT.lat, HOME_POINT.lon);
    outlookFetchedAt = Date.now();
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "ready");
  } catch {
    // Keep the last outlook if there is one; days that have passed drop off on their own.
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "failed");
  }
}
outlookEl.addEventListener("click", () => { stop(); localSheet.open(); });
refreshOutlook();
setInterval(refreshOutlook, 10 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshOutlook(); });

// Keep the map credits clear of whatever is stacked at the bottom of the screen.
let homeFramed = false;
map.once("movestart", () => { homeFramed = true; }); // any movement after this is the user's (or the locator's)
new ResizeObserver(([entry]) => {
  document.body.style.setProperty("--bottom", `${Math.ceil(entry.contentRect.height)}px`);
  // On opening, put the home point in the middle of the uncovered map, not behind the forecast strip.
  if (!homeFramed) { focusOn(map, [HOME_POINT.lat, HOME_POINT.lon], map.getZoom(), false); homeFramed = true; }
}).observe($("bottom"));

// ---- My location ----

const toast = $("toast");
let toastTimer: number | undefined;
function say(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 20_000);
}
toast.addEventListener("click", () => { toast.hidden = true; });
createLocator(map, $<HTMLButtonElement>("locate"), say);
