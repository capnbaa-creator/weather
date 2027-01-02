import "leaflet/dist/leaflet.css";
import "./style.css";
import { createMap, createStreetsLayer, focusOn, focusPoint } from "./map/map";
import { createAlertLayer } from "./map/alerts";
import { createFrontLayer } from "./map/fronts";
import { createCellLayer, createReportLayer } from "./map/storms";
import { createOutlookLayer } from "./map/outlook";
import { createSatelliteLayer } from "./map/satellite";
import { createTotalsLayer } from "./map/totals";
import { createWindFlowLayer } from "./map/windflow";
import { fetchWindReports } from "./data/windfield";
import { buildWindGrid } from "./lib/windfield";
import { PTYPE_KEY, TOTAL_TICKS_IN, totalsGradient, totalsPercent } from "./lib/precipscale";
import { satelliteProduct, solarElevationDeg, type SatelliteProduct } from "./lib/sky";
import { fToKelvin, IR_TICKS_F, legendGradient, legendPercent } from "./lib/satlegend";
import { keyIndex } from "./lib/keys";
import { fetchDay1Areas, fetchDiscussions, fetchPointOutlooks, fetchWatches, type Discussion, type OutlookArea, type Watch } from "./data/outlooks";
import { fetchCellsRaw, fetchReportsRaw, parseCells, parseReports } from "./data/storms";
import { createLocator } from "./map/locate";
import { fetchFrontCharts, nearestChart, type FrontChart } from "./data/fronts";
import { createLayerMenu } from "./ui/layers";
import { fetchAreaAlerts, fetchPointAlerts } from "./data/alerts";
import { createAlertsUi, type AlertState } from "./ui/alerts";
import { createWindLayer } from "./map/wind";
import { fetchPointInfo, fetchStations, regionStates, type PointInfo, type Station } from "./data/nws";
import { addFavorite, favoriteName, findFavorite, GPS_ID, HOME, loadFavorites, movedEnough, PICK_ID, removeFavorite, renameFavorite, tidyTown, type Place } from "./lib/places";
import { aimAction } from "./lib/locate";
import { createPlacesSheet } from "./ui/places";
import { fetchCurrents, fetchHistory, iemId, type Current, type Observation } from "./data/observations";
import { renderConditions, type CardLevel } from "./ui/conditions";
import { createForecastSheet } from "./ui/forecast";
import { createLocalSheet } from "./ui/local";
import { fetchOutlook, fetchSky, fromToday, skyToday, type DayOutlook, type SkyDay } from "./data/outlook";
import { renderOutlook } from "./ui/outlook";
import { createRadarPlayer } from "./map/player";
import { fetchHrrrInit, fetchLatestComposite, fetchNearestRadar, fetchSatelliteTime, fetchScans, fetchTotalPeriod, TOTAL_HOURS, type RadarSite, type TotalHours } from "./data/mesonet";
import { assembleTimeline, buildObsFrames, buildSiteFrames, nearestIndex, nowIndex, type Frame } from "./lib/timeline";
import { ageMinutes, displayZone, formatTime, formatOffset, setDisplayZone } from "./lib/time";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panel = $("panel"), badge = $("badge"), statusMain = $("status-main"), statusSub = $("status-sub");
// Key for forecast frames colored by precipitation type: each type runs light to dark with intensity.
const ptypeLegend = $("ptype-legend"), ptypeBox = $("ptype-box"), ptypeNote = $("ptype-note");
for (const k of PTYPE_KEY) {
  const item = document.createElement("span");
  item.className = "pt-item";
  const swatch = document.createElement("span");
  swatch.className = "pt-swatch";
  swatch.style.background = `linear-gradient(to right, ${k.colors.join(", ")})`;
  const label = document.createElement("span");
  label.textContent = k.label;
  item.append(swatch, label);
  ptypeLegend.append(item);
}
const playBtn = $<HTMLButtonElement>("play"), nowBtn = $<HTMLButtonElement>("now");
const scrub = $<HTMLInputElement>("scrub");

// ---- The place being shown ----
// Everything local (conditions, alerts, forecast, day tiles) follows `active`. The app opens on the
// phone's position and follows it; the crosshair button or a search can point it somewhere else.
// Only favorites the user starred are stored; remove what earlier versions kept automatically.

try { localStorage.removeItem("weather.places.v1"); localStorage.removeItem("weather.locate.v1"); } catch { /* storage unavailable */ }
const FAVORITES_KEY = "weather.favorites.v1";
let favorites = loadFavorites((() => { try { return localStorage.getItem(FAVORITES_KEY); } catch { return null; } })());
const saveFavorites = () => { try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites)); } catch { /* not persisted */ } };
let active: Place | null = null;   // null until the phone's position is known, or known to be unavailable
let info: PointInfo | null = null; // NWS's description of `active`, once known
let following = true;              // `active` tracks the phone
let placeSeq = 0;

const map = createMap($("map"), [HOME.lat, HOME.lon]);
const player = createRadarPlayer(map);

let frames: Frame[] = [];
let index = 0;
let latestObs: Date | null = null;
let hrrrInit: Date | null = null;
let updateFailed = false;
let playTimer: number | undefined;
let waited = 0;

// Radar view: the national mosaic, or the nearest single radar's reflectivity or velocity.
type RadarView = "national" | "site" | "velocity";
let radarView: RadarView = "national";
let radarSite: RadarSite | null = null;   // nearest radar to the place shown, once looked up
let radarSiteFor = -1;                    // the place (by sequence number) that lookup was for
let showingSite: RadarSite | null = null; // the radar actually on screen (null while showing the mosaic)
let timelineKey = "";
let startingUp = true; // saved settings are being applied, as opposed to the user changing one
let forecastByType = false; // forecast frames colored by rain, snow, freezing rain, and sleet

function render() {
  if (!frames.length) {
    statusMain.textContent = updateFailed ? "Radar unavailable" : "Loading…";
    return;
  }
  const f = frames[index], now = new Date();
  const forecast = f.kind === "fcst";
  panel.classList.toggle("forecast", forecast);
  const local = showingSite ? `K${showingSite.id}` : "";
  badge.textContent = forecast ? "FORECAST" : showingSite ? (radarView === "velocity" ? `VELOCITY ${local}` : `RADAR ${local}`) : "RADAR";
  statusMain.textContent = formatTime(f.valid, now);
  let sub = formatOffset(f.valid, now);
  if (forecast && hrrrInit) sub += ` · HRRR model, ${formatTime(hrrrInit, now)} run`;
  else if (showingSite && radarView === "velocity") sub += " · green toward the radar, red away";
  else if (!showingSite && radarView !== "national") sub += " · local radar unavailable, showing national";
  if (updateFailed) sub += " · update failed";
  statusSub.textContent = sub;
  // The key stays up whenever the setting is on, so turning it on always shows something;
  // on observed frames it is dimmed, with a note that the colors apply to future frames.
  ptypeBox.hidden = !forecastByType;
  ptypeBox.classList.toggle("idle", !forecast);
  ptypeNote.hidden = forecast;
  // Healthy radar data is under ~10 minutes old; flag stale data or failed updates.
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

/** Observed frames from the nearest single radar, or null if that view is not selected or not available. */
async function siteFrames(): Promise<{ site: RadarSite; frames: Frame[] } | null> {
  if (radarView === "national" || !active) return null;
  try {
    if (radarSiteFor !== placeSeq) {
      const at = placeSeq;
      const found = await fetchNearestRadar(active.lat, active.lon);
      if (at !== placeSeq) return null;
      radarSite = found;
      if (found) radarSiteFor = at; // an empty answer is not remembered, so it is asked again next time
    }
    if (!radarSite) return null;
    const product = radarView === "velocity" ? "N0S" : "N0B";
    const scans = await fetchScans(radarSite.id, product);
    return scans.length ? { site: radarSite, frames: buildSiteFrames(radarSite.id, product, scans) } : null;
  } catch {
    return null; // fall back to the national mosaic rather than show nothing
  }
}

let refreshSeq = 0;
async function refresh() {
  const seq = ++refreshSeq;
  try {
    // Forecast frames are optional: radar still works if the model metadata is unavailable.
    const [local, init] = await Promise.all([siteFrames(), fetchHrrrInit().catch(() => hrrrInit)]);
    const obs = local ? local.frames : buildObsFrames(await fetchLatestComposite());
    if (seq !== refreshSeq) return; // a newer request (another view, place or setting) supersedes this one
    // Velocity has no forecast counterpart, so its timeline stops at the latest scan.
    const next = assembleTimeline(obs, init, !(local && radarView === "velocity"), forecastByType ? "REFP" : "REFD");
    updateFailed = false;
    const key = next.map((f) => f.layer).join("|");
    if (key !== timelineKey) {
      const atNow = !frames.length || index === nowIndex(frames);
      const viewing = frames[index]?.valid;
      timelineKey = key;
      showingSite = local ? local.site : null;
      latestObs = obs[obs.length - 1].valid;
      hrrrInit = init;
      frames = next;
      scrub.max = String(frames.length - 1);
      scrub.style.setProperty("--now", `${frames.length > 1 ? (nowIndex(frames) / (frames.length - 1)) * 100 : 100}%`);
      // Follow the newest radar frame if the user was on it; otherwise hold their place in time.
      select(atNow || !viewing ? nowIndex(frames) : nearestIndex(frames, viewing));
      return;
    }
  } catch {
    if (seq !== refreshSeq) return;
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

let conditionsLevel: CardLevel = 0; // starts as a one-line banner; each tap steps to the next size
let skyDays: SkyDay[] = [];
let skyFetchedAt = 0;

function renderLocal() {
  renderConditions(conditionsEl, selected(), history, conditionsFailed, conditionsLevel, skyToday(skyDays, new Date()));
  windLayer.update(stations, latestByStation, selectedId);
}

async function refreshConditions() {
  const seq = ++conditionsSeq;
  renderLocal();
  try {
    if (!active) return;
    if (!stations.length) {
      const place = active, at = placeSeq;
      if (!info) { // the first lookup failed: try again, and apply everything it would have
        const got = await fetchPointInfo(place.lat, place.lon);
        if (seq !== conditionsSeq || at !== placeSeq) return;
        if (applyPointInfo(place, got)) { outlookDays = []; outlookFetchedAt = 0; skyDays = []; skyFetchedAt = 0; refreshOutlook(); refreshSky(); }
        refreshPointOutlooks();
      }
      const found = await fetchStations(info!, 14); // more than are shown: only airports with a current report are kept
      if (seq !== conditionsSeq || at !== placeSeq) return;
      stations = found;
      selectedId ??= stations[0]?.id ?? null;
      refreshAlerts(); // the stations' states define the region whose alerts are listed
    }
    const currents: Map<string, Current> = await fetchCurrents(stations.map((s) => iemId(s.id)));
    if (seq !== conditionsSeq) return; // a newer refresh (or station change) superseded this one
    // The nearest stations are often not airports (mountain or coastal sensors) and have no usable
    // report. Keep the nearest eight that do, and never leave the card on a station with nothing to show.
    const reporting = stations.filter((s) => currents.has(iemId(s.id)));
    if (reporting.length) {
      stations = reporting.slice(0, 8);
      if (!stations.some((s) => s.id === selectedId)) selectedId = stations[0].id;
    }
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

conditionsEl.addEventListener("click", () => { conditionsLevel = ((conditionsLevel + 1) % 3) as CardLevel; renderLocal(); refreshSky(); });

/** Sun times and UV for the fully opened card. Optional: if it fails, those rows are simply absent. */
async function refreshSky() {
  if (conditionsLevel < 2 || !active || Date.now() - skyFetchedAt < 60 * 60_000) return;
  const place = active, at = placeSeq;
  try {
    const got = await fetchSky(place.lat, place.lon, displayZone());
    if (at !== placeSeq) return;
    skyDays = got;
    skyFetchedAt = Date.now();
    renderLocal();
  } catch { /* leave the rows out */ }
}

setInterval(refreshConditions, 3 * 60_000);
setInterval(renderLocal, 60_000); // keep "x min ago" current between fetches
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshConditions(); });

// ---- Forecast model comparison ----

const forecastSheet = createForecastSheet($("forecast"), HOME);
$("open-forecast").addEventListener("click", () => { stop(); forecastSheet.open(); });

// ---- Local forecast ----

const localSheet = createLocalSheet($("local"), HOME, () => info?.office ?? null);
$("open-local").addEventListener("click", () => { stop(); localSheet.open(); });

// ---- Alerts ----

const alertsUi = createAlertsUi($<HTMLButtonElement>("alert-banner"), $<HTMLButtonElement>("open-alerts"), $("alerts"));
const alertLayer = createAlertLayer(map, (id) => { stop(); alertsUi.open(id); });
let alertState: AlertState = { here: [], region: [], failed: false, updated: null };

let alertSeq = 0;
async function refreshAlerts() {
  if (!active) return;
  const seq = ++alertSeq; // two requests can overlap (before and after the region is known): the newer one wins
  const place = active, states = regionStates(info, stations);
  alertsUi.setPlace(place.name, states.join(", "));
  try {
    // Alerts at the point come first; the regional list is extra and may not be known yet.
    const [here, region] = await Promise.all([
      fetchPointAlerts(place.lat, place.lon),
      states.length ? fetchAreaAlerts(states) : Promise.resolve(null),
    ]);
    if (seq !== alertSeq) return; // the place changed, or a newer request started, while this was loading
    alertState = { here, region: region ?? here, failed: false, updated: new Date() };
  } catch {
    if (seq !== alertSeq) return;
    // Keep showing the last known alerts, but mark them as unconfirmed.
    alertState = { ...alertState, failed: true };
  }
  alertsUi.update(alertState);
  alertLayer.update(alertState.region);
}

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
    ? `Fronts: WPC ${chart.forecast ? "forecast for" : "analysis at"} ${formatTime(chart.valid, new Date())}`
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

// ---- Storm cells and storm reports ----

const cellLayer = createCellLayer(map), reportLayer = createReportLayer(map);
// Measured against successive radar scans: the feed gives the direction a cell comes FROM.
const CELL_DIRECTION_IS_FROM = true;

let cellRetry: number | undefined;
async function refreshCells() {
  if (!cellLayer.isOn()) return;
  clearTimeout(cellRetry);
  try {
    cellLayer.update(parseCells(await fetchCellsRaw(), new Date(), CELL_DIRECTION_IS_FROM));
  } catch {
    cellLayer.update([]); // never leave old cell positions on the map as if current
    cellRetry = window.setTimeout(refreshCells, 20_000); // a single failed request should not blank the layer for minutes
  }
}
async function refreshReports() {
  if (!reportLayer.isOn()) return;
  try { reportLayer.update(parseReports(await fetchReportsRaw(), new Date())); } catch { /* keep the reports already shown */ }
}
setInterval(refreshCells, 150_000);
setInterval(refreshReports, 5 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { refreshCells(); refreshReports(); } });

// ---- Severe weather outlook ----

const outlookLayer = createOutlookLayer(map);

/** Today's risk areas with watches and mesoscale discussions; each part is independent of the others. */
const outlookMap: { areas: OutlookArea[]; watches: Watch[]; discussions: Discussion[] } = { areas: [], watches: [], discussions: [] };
async function refreshOutlookMap() {
  if (!outlookLayer.isOn()) return;
  const now = new Date();
  const [areas, watches, discussions] = await Promise.all([
    fetchDay1Areas(now).catch(() => null), fetchWatches(now).catch(() => null), fetchDiscussions(now).catch(() => null),
  ]);
  // A part that could not be fetched keeps what was showing (less anything that has since expired),
  // so one failed request does not make a watch vanish as if it had ended.
  const current = <T extends { end: Date }>(list: T[]) => list.filter((x) => x.end > now);
  outlookMap.areas = areas ?? current(outlookMap.areas);
  outlookMap.watches = watches ?? current(outlookMap.watches);
  outlookMap.discussions = discussions ?? current(outlookMap.discussions);
  outlookLayer.update(outlookMap.areas, outlookMap.watches, outlookMap.discussions);
  if (!areas || !watches || !discussions) window.setTimeout(refreshOutlookMap, 60_000); // try again soon
}

/** Outlooks covering the place shown, for the Alerts screen. */
async function refreshPointOutlooks() {
  if (!active) return;
  const place = active, at = placeSeq;
  try {
    const got = await fetchPointOutlooks(place.lat, place.lon);
    if (at === placeSeq) alertsUi.setOutlooks(got);
  } catch {
    if (at === placeSeq) alertsUi.setOutlooks("failed");
  }
}
setInterval(refreshOutlookMap, 15 * 60_000);
setInterval(refreshPointOutlooks, 30 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { refreshOutlookMap(); refreshPointOutlooks(); } });

// ---- Satellite ----

const satelliteLayer = createSatelliteLayer(map);
const satLabel = $("status-sat"), satLegend = $("sat-legend"), satBox = $("sat-box");
// The infrared legend: a color bar on a temperature scale, built from the source's own color ramp.
satLegend.querySelector<HTMLElement>(".sl-bar")!.style.background = legendGradient();
for (const f of IR_TICKS_F) {
  const tick = document.createElement("span");
  tick.textContent = `${f}°F`;
  tick.style.left = `${legendPercent(fToKelvin(f))}%`;
  satLegend.querySelector(".sl-ticks")!.append(tick);
}
let satShown: SatelliteProduct | null = null;

/** Visible imagery where the middle of the map is in full daylight, infrared otherwise. */
function satelliteChoice(): SatelliteProduct {
  const c = map.getCenter();
  return satelliteProduct(solarElevationDeg(new Date(), c.lat, c.lng));
}

let satSeq = 0;
async function refreshSatellite() {
  const seq = ++satSeq;
  satBox.hidden = !satelliteLayer.isOn();
  if (!satelliteLayer.isOn()) { satLegend.hidden = true; return; }
  const product = satelliteChoice();
  satLegend.hidden = product !== "infrared"; // visible imagery needs no key: it looks like a photograph
  satShown = product;
  let taken: Date | null = null;
  try { taken = await fetchSatelliteTime(product); } catch { /* the image still loads; only its time is unknown */ }
  if (!satelliteLayer.isOn() || seq !== satSeq) return; // turned off, or a newer request is on its way
  // Without the image time, refresh on a five-minute clock instead.
  satelliteLayer.show(product, taken ? taken.toISOString() : String(Math.floor(Date.now() / 300_000)));
  satLabel.textContent = `Satellite: ${product}${taken ? `, ${formatTime(taken, new Date())}` : ""}`;
}
setInterval(refreshSatellite, 5 * 60_000);
// Day and night differ across the country: switch product only when moving the map crosses that line.
map.on("moveend", () => { if (satelliteLayer.isOn() && satelliteChoice() !== satShown) refreshSatellite(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshSatellite(); });

// ---- Precipitation totals ----

const totalsLayer = createTotalsLayer(map);
const totalsBox = $("totals-box"), totalsLabel = $("totals-label"), totalsPeriods = $("totals-periods");
let totalsHours: TotalHours = 24;
totalsBox.querySelector<HTMLElement>(".sl-bar")!.style.background = totalsGradient();
for (const inches of TOTAL_TICKS_IN) {
  const tick = document.createElement("span");
  tick.textContent = String(inches);
  tick.style.left = `${totalsPercent(inches)}%`;
  totalsBox.querySelector(".sl-ticks")!.append(tick);
}
{
  const noData = document.createElement("span");
  noData.className = "sl-nodata";
  noData.textContent = "no radar";
  totalsBox.querySelector(".sl-ticks")!.append(noData);
}
const totalsButtons = TOTAL_HOURS.map((h) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = `${h} h`;
  b.addEventListener("click", () => { totalsHours = h; refreshTotals(); });
  totalsPeriods.append(b);
  return b;
});

async function refreshTotals() {
  totalsBox.hidden = !totalsLayer.isOn();
  if (!totalsLayer.isOn()) return;
  const hours = totalsHours;
  totalsButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(TOTAL_HOURS[i] === hours)));
  let period: { start: Date; end: Date } | null = null;
  try { period = await fetchTotalPeriod(hours); } catch { /* the image still loads; only its period is unknown */ }
  if (!totalsLayer.isOn() || hours !== totalsHours) return;
  totalsLayer.show(hours, period ? period.end.toISOString() : String(Math.floor(Date.now() / 900_000)));
  totalsLabel.textContent = period ? `Inches to ${formatTime(period.end, new Date())}` : "Precipitation, inches";
}
setInterval(refreshTotals, 10 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshTotals(); });

// ---- Wind flow ----
// Streaks animated along the current wind, from a field built out of every airport report in the country.

const flowLayer = createWindFlowLayer(map);
const flowBox = $("flow-box"), flowLabel = $("flow-label");
let flowFetchedAt = 0, flowSeq = 0;
let flowInfo: { count: number; newest: Date | null } | null = null;
function renderFlowLabel() {
  if (!flowInfo) return;
  flowLabel.textContent = `Wind now · ${flowInfo.count.toLocaleString()} airports${flowInfo.newest ? ` · ${formatTime(flowInfo.newest, new Date())}` : ""}`;
}

async function refreshFlow() {
  flowBox.hidden = !flowLayer.isOn();
  if (!flowLayer.isOn() || Date.now() - flowFetchedAt < 9 * 60_000) return;
  const seq = ++flowSeq;
  if (!flowFetchedAt) flowLabel.textContent = "Wind flow: loading…";
  try {
    const reports = await fetchWindReports();
    if (seq !== flowSeq || !flowLayer.isOn()) return;
    if (reports.stations.length < 50) throw new Error("Too few wind reports");
    flowLayer.setGrid(buildWindGrid(reports.stations));
    flowFetchedAt = Date.now();
    flowInfo = { count: reports.stations.length, newest: reports.newest };
    renderFlowLabel();
  } catch {
    if (seq !== flowSeq) return;
    // Old wind is worse than none: after a failed update, stop drawing once the field is 30 minutes old.
    if (Date.now() - flowFetchedAt > 30 * 60_000) { flowLayer.setGrid(null); flowFetchedAt = 0; flowInfo = null; flowLabel.textContent = "Wind flow unavailable"; }
  }
}
setInterval(refreshFlow, 5 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshFlow(); });

// ---- Map keys ----
// The keys share one slot. With several showing, the slot swipes sideways, so the panel stays short
// enough to leave room for the map and the buttons above it.

const keysEl = $("keys"), keysTrack = $("keys-track"), keysDots = $("keys-dots");
const shownKeys = () => [...keysTrack.children].filter((k) => !(k as HTMLElement).hidden) as HTMLElement[];
function syncKeys() {
  const shown = shownKeys();
  keysEl.hidden = !shown.length;
  keysDots.hidden = shown.length < 2;
  if (!shown.length) return;
  const at = keyIndex(keysTrack.scrollLeft, shown.map((k) => k.offsetLeft - shown[0].offsetLeft));
  // The slot is only as tall as the key in view, so a short key does not leave a gap.
  keysTrack.style.height = `${shown[at].offsetHeight}px`;
  if (keysDots.children.length !== shown.length) keysDots.replaceChildren(...shown.map(() => document.createElement("span")));
  [...keysDots.children].forEach((d, i) => d.classList.toggle("on", i === at));
}
new MutationObserver((changes) => {
  syncKeys();
  // Bring a key into view when its layer has just been turned on.
  const appeared = changes.map((c) => c.target as HTMLElement).find((t) => t.parentElement === keysTrack && !t.hidden);
  if (appeared) keysTrack.scrollTo({ left: appeared.offsetLeft - (shownKeys()[0]?.offsetLeft ?? 0) });
}).observe(keysTrack, { attributes: true, attributeFilter: ["hidden"], subtree: true, childList: true, characterData: true });
keysTrack.addEventListener("scroll", syncKeys, { passive: true });

// ---- Layer menu ----

const streetsLayer = createStreetsLayer(map);

function applyLayer(id: string, on: boolean) {
  if (id === "radar") player.setEnabled(on);
  else if (id === "streets") streetsLayer.setVisible(on);
  else if (id === "wind") windLayer.setVisible(on);
  else if (id === "warnings") alertLayer.setVisible(on);
  else if (id === "cells") { cellLayer.setVisible(on); refreshCells(); }
  else if (id === "reports") { reportLayer.setVisible(on); refreshReports(); }
  else if (id === "outlook") { outlookLayer.setVisible(on); refreshOutlookMap(); }
  else if (id === "satellite") { satelliteLayer.setVisible(on); refreshSatellite(); }
  else if (id === "totals") { totalsLayer.setVisible(on); refreshTotals(); }
  else if (id === "flow") { flowLayer.setVisible(on); refreshFlow(); }
  else if (id === "ptype") {
    forecastByType = on;
    // Observed radar has no type colors, so when the user turns this on while viewing it, move to
    // the first future frame: otherwise nothing on the map would change.
    const jump = on && !startingUp && frames[index]?.kind === "obs";
    if (!frames.length) return;
    refresh().then(() => {
      if (!jump || !forecastByType) return;
      const first = frames.findIndex((f) => f.kind === "fcst");
      if (first < 0) { say("No future radar is available right now, so there is nothing to color by type.", 6000); return; }
      stop();
      select(first);
      say("Showing future radar, colored by type. Tap Now for live radar.", 6000);
    });
  }
  else if (id === "fronts") {
    frontsOn = on;
    frontLayer.setVisible(on);
    syncFronts();
    if (on && !frontCharts.length) refreshFronts();
  }
}
const LAYERS = [
  { id: "radar", label: "Radar", note: "observed and future", on: true },
  { id: "ptype", label: "Future radar by type", note: "rain, snow, ice", on: false, requires: ["radar"] },
  { id: "totals", label: "Precip totals", note: "radar-estimated", on: false },
  { id: "satellite", label: "Satellite", note: "clouds, day or night", on: false },
  { id: "streets", label: "Streets", note: "highways and major roads", on: true },
  { id: "fronts", label: "Fronts", note: "with highs and lows", on: false },
  { id: "wind", label: "Wind", note: "station arrows", on: true },
  { id: "flow", label: "Wind flow", note: "animated", on: false },
  { id: "warnings", label: "Alert areas", note: "warning outlines", on: false },
  { id: "cells", label: "Storm cells", note: "with 60-minute paths", on: true },
  { id: "reports", label: "Storm reports", note: "last 12 hours", on: false },
  { id: "outlook", label: "Severe outlook", note: "risk areas, watches", on: false },
];
const layerMenu = createLayerMenu($<HTMLButtonElement>("open-layers"), $("layers"), LAYERS, applyLayer, {
  title: "Radar view", storageKey: "weather.radarview.v1", initial: "national", requires: ["radar"],
  options: [
    { id: "national", label: "National mosaic", note: "all radars" },
    { id: "site", label: "Nearest radar", note: "finer detail" },
    { id: "velocity", label: "Nearest radar velocity" },
  ],
  onChoose(id) { stop(); radarView = id as RadarView; refresh(); },
});
radarView = layerMenu.choice() as RadarView;
if (radarView !== "national") refresh();
for (const l of LAYERS) applyLayer(l.id, layerMenu.isOn(l.id));
startingUp = false;

// ---- Outlook strip ----

const outlookEl = $("outlook");
let outlookDays: DayOutlook[] = [];
let outlookFetchedAt = 0;

async function refreshOutlook() {
  if (active && Date.now() - outlookFetchedAt < 30 * 60_000) {
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "ready"); // "Today" still moves on at midnight
    return;
  }
  if (!outlookDays.length) renderOutlook(outlookEl, [], "loading");
  if (!active) return;
  const place = active, at = placeSeq;
  try {
    const got = await fetchOutlook(place.lat, place.lon, displayZone());
    if (at !== placeSeq) return; // the place changed while this was loading
    outlookDays = got;
    outlookFetchedAt = Date.now();
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "ready");
  } catch {
    if (at !== placeSeq) return;
    // Keep the last outlook if there is one; days that have passed drop off on their own.
    renderOutlook(outlookEl, fromToday(outlookDays, new Date()), "failed");
  }
}
outlookEl.addEventListener("click", () => { stop(); localSheet.open(); });
outlookEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); stop(); localSheet.open(); } });
setInterval(refreshOutlook, 10 * 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshOutlook(); });

/** Use two columns for the screen buttons when one column would run into the round buttons below. */
function fitButtons() {
  const buttons = $("sheet-buttons");
  buttons.classList.remove("grid");
  const tooTall = buttons.getBoundingClientRect().bottom + 6 > $("map-tools").getBoundingClientRect().top;
  buttons.classList.toggle("grid", tooTall);
}
window.addEventListener("resize", fitButtons);
// The alert banner pushes the buttons down when it appears, without changing the bottom area's size.
new ResizeObserver(fitButtons).observe($("alert-banner"));
new ResizeObserver(fitButtons).observe($("sheet-buttons"));

// Keep the map credits clear of whatever is stacked at the bottom of the screen.
let homeFramed = false;
map.once("movestart", () => { homeFramed = true; }); // any movement after this is the user's (or the locator's)
new ResizeObserver(() => {
  // Measured from the forecast strip: the credits sit beside the round buttons, not above them.
  const height = $("bottom").getBoundingClientRect().bottom - outlookEl.getBoundingClientRect().top;
  document.body.style.setProperty("--bottom", `${Math.ceil(height)}px`);
  syncKeys();
  fitButtons();
  placeAim();
  // On opening, frame the map around the uncovered area, not behind the forecast strip.
  if (!homeFramed) { focusOn(map, active ? [active.lat, active.lon] : [HOME.lat, HOME.lon], map.getZoom(), false); homeFramed = true; }
}).observe($("bottom"));

// ---- My location ----

const toast = $("toast");
let toastTimer: number | undefined;
function say(text: string, ms = 20_000) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, ms);
}
const hush = () => { clearTimeout(toastTimer); toast.hidden = true; };
toast.addEventListener("click", () => { toast.hidden = true; });

// ---- Places: switching what `active` is ----

const placeBtn = $<HTMLButtonElement>("place"), starBtn = $<HTMLButtonElement>("star");
const aimBtn = $<HTMLButtonElement>("locate"), meBtn = $<HTMLButtonElement>("me"), aim = $("aim");

/** Keep the on-screen crosshair at the centre of the viewing area. */
function placeAim() {
  const p = focusPoint(map);
  aim.style.left = `${p.x}px`;
  aim.style.top = `${p.y}px`;
}
map.on("resize", placeAim);
new MutationObserver(placeAim).observe(document.body, { attributes: true, attributeFilter: ["style"] }); // alert banner height

/** Redraw everything that shows a clock time, after the display time zone changes. */
function rerenderTimes() {
  render();
  renderLocal();
  syncFronts();
  alertsUi.update(alertState);
  renderOutlook(outlookEl, fromToday(outlookDays, new Date()), outlookDays.length ? "ready" : "loading");
  renderFlowLabel();
}

function showPlaceName() {
  const name = active ? active.name : "Finding your location…";
  const onPhone = active?.id === GPS_ID;
  placeBtn.textContent = `${onPhone ? "⌖ " : ""}${name}`;
  placeBtn.setAttribute("aria-label", `Place: ${name}. Tap to change.`);
  meBtn.classList.toggle("on", onPhone);
  meBtn.classList.toggle("seeking", !active);
  meBtn.setAttribute("aria-label", onPhone ? "Showing your current location. Tap to re-centre." : "Return to my current location");
  const fav = active ? findFavorite(favorites, active) : null;
  starBtn.disabled = !active;
  starBtn.textContent = fav ? "★" : "☆";
  starBtn.classList.toggle("on", !!fav);
  starBtn.setAttribute("aria-pressed", String(!!fav));
  starBtn.setAttribute("aria-label", fav ? `Remove ${fav.name} from favorites` : `Save ${name} as a favorite`);
  placesSheet.update(active?.id ?? "", name, favorites, onPhone ? null : fav);
}

/**
 * Apply what NWS says about the place shown: its time zone, its forecast office, and a town name
 * for a place known only by coordinates. Returns true if the display time zone changed.
 */
function applyPointInfo(next: Place, got: PointInfo): boolean {
  info = got;
  let zoneChanged = false;
  if (got.timeZone && got.timeZone !== displayZone() && setDisplayZone(got.timeZone)) {
    zoneChanged = true;
    localSheet.setPlace(active!);
    rerenderTimes();
  }
  // Name places that came from coordinates alone (the phone, or a spot picked on the map).
  const town = got.city ? `${tidyTown(got.city)}${got.state ? `, ${got.state}` : ""}` : null;
  if (town && (next.id === GPS_ID || next.name.startsWith("Map point"))) {
    active = { ...next, name: `Near ${town}` };
    // A favorite starred before its town was known gets the town's name too.
    if (findFavorite(favorites, next)?.name.startsWith("Map point")) { favorites = renameFavorite(favorites, next, town); saveFavorites(); }
    localSheet.setPlace(active);
    forecastSheet.setPlace(active);
    showPlaceName();
  }
  localSheet.refreshDiscussion(); // the forecast office is now known
  return zoneChanged;
}

/** Make `next` the place shown everywhere, clearing the previous place's data first so none of it lingers. */
async function setActivePlace(next: Place, recentre: boolean) {
  const seq = ++placeSeq;
  active = next;
  info = null;

  stations = []; selectedId = null; history = []; latestByStation.clear(); conditionsFailed = false; conditionsSeq++;
  if (radarView !== "national") refresh(); // the nearest radar may be a different one
  alertState = { here: [], region: [], failed: false, updated: null };
  alertsUi.setPlace(next.name, "");
  alertsUi.setOutlooks("loading");
  alertsUi.update(alertState);
  alertLayer.update([]);
  outlookDays = []; outlookFetchedAt = 0;
  skyDays = []; skyFetchedAt = 0;
  setDisplayZone(next.tz);
  localSheet.setPlace(next);
  forecastSheet.setPlace(next);
  rerenderTimes();
  showPlaceName();
  if (recentre) focusOn(map, [next.lat, next.lon]);

  // NWS supplies the time zone, the state, and the nearest town. Outside the US this fails,
  // and the forecast panels carry on without conditions or alerts.
  try {
    const got = await fetchPointInfo(next.lat, next.lon);
    if (seq !== placeSeq) return;
    applyPointInfo(next, got);
  } catch {
    if (seq !== placeSeq) return; // the conditions refresh below tries the lookup again
  }
  refreshConditions(); // also refreshes alerts once the nearby stations are known
  refreshAlerts();
  refreshOutlook();
  refreshSky();
  refreshPointOutlooks();
}

const gpsPlace = (lat: number, lon: number): Place => ({ id: GPS_ID, name: "Current location", lat, lon });
let firstFix = true;

const locator = createLocator(map, say, {
  onFix(lat, lon) {
    const opening = firstFix;
    firstFix = false;
    if (!following) return;                                       // a picked spot stays until the user returns
    if (active?.id === GPS_ID && !movedEnough(active, { lat, lon })) return; // refetch only after a meaningful move
    if (opening || !active) focusOn(map, [lat, lon], map.getZoom(), false); // open on the phone's position, at the current zoom
    setActivePlace(gpsPlace(lat, lon), false);
  },
  // No position: fall back to home so the app is still useful, and say so.
  onUnavailable() {
    // Deferred: this can be called while the app is still starting up. Following stays on, so a
    // position that arrives later (after a timeout or a brief outage) is still used.
    window.setTimeout(() => { if (!active) setActivePlace(HOME, true); }, 0);
  },
});

/** Go back to the phone's own position and follow it. */
function returnToPhone() {
  const fix = locator.fix();
  following = true;
  hush();
  if (!fix) { locator.retry(); say("Finding your location…", 6000); return; }
  // Already showing this spot: just bring it back to the crosshair, without refetching.
  if (active?.id === GPS_ID && !movedEnough(active, { lat: fix.lat, lon: fix.lng })) { focusOn(map, fix); return; }
  setActivePlace(gpsPlace(fix.lat, fix.lng), true);
}

/** Point the app at a fixed spot (from the crosshair or a search); it stays until the user returns. */
function pickPlace(place: Omit<Place, "id">, recentre: boolean) {
  following = false;
  setActivePlace({ ...place, id: PICK_ID }, recentre);
}

// Crosshair button: the spot under the crosshair becomes the place.
aimBtn.addEventListener("click", () => {
  const target = focusPoint(map);
  const offset = active ? map.latLngToContainerPoint([active.lat, active.lon]).distanceTo(target) : Infinity;
  if (active && aimAction(offset) === "same") { say("The crosshair is already on this place. Move the map to choose another spot.", 5000); return; }
  const c = map.containerPointToLatLng(target).wrap(); // the map repeats sideways: bring the longitude back to -180..180
  hush();
  // A favorite under the crosshair keeps its saved name.
  const fav = findFavorite(favorites, { lat: c.lat, lon: c.lng });
  pickPlace(fav ? { ...fav } : { name: `Map point ${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`, lat: c.lat, lon: c.lng }, false);
});

// Snap-back button: return to the phone's own position and follow it again.
meBtn.addEventListener("click", returnToPhone);

// Star: keep the place shown as a favorite, or remove it.
starBtn.addEventListener("click", () => {
  if (!active) return;
  const existing = findFavorite(favorites, active);
  if (existing) {
    favorites = removeFavorite(favorites, active);
    say(`Removed ${existing.name} from favorites.`, 4000);
  } else {
    const name = favoriteName(active.name);
    favorites = addFavorite(favorites, { name, lat: active.lat, lon: active.lon, tz: active.id === GPS_ID ? displayZone() : active.tz });
    say(`Saved ${name} as a favorite.`, 4000);
  }
  saveFavorites();
  showPlaceName();
});

const placesSheet = createPlacesSheet($("places"), {
  currentLocation: returnToPhone,
  home: () => pickPlace({ name: HOME.name, lat: HOME.lat, lon: HOME.lon, tz: HOME.tz }, true),
  pick: (place) => { hush(); pickPlace(place, true); },
  removeFavorite(f) { favorites = removeFavorite(favorites, f); saveFavorites(); showPlaceName(); },
});
placeBtn.addEventListener("click", () => { stop(); placesSheet.open(); });

showPlaceName();
renderOutlook(outlookEl, [], "loading");
// If no position arrives soon after opening, start from home rather than leaving the panels empty.
window.setTimeout(() => { if (!active) { following = true; setActivePlace(HOME, false); say("Still finding your location. Showing Memphis / Southaven until it is found."); } }, 8000);
