import "leaflet/dist/leaflet.css";
import "./style.css";
import { createMap, HOME_POINT } from "./map/map";
import { createWindLayer } from "./map/wind";
import { fetchHistory, fetchLatest, fetchStations, type Observation, type Station } from "./data/nws";
import { renderConditions } from "./ui/conditions";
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
  playTimer = window.setTimeout(tick, next === frames.length - 1 ? 1800 : 450);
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

// ---- Local conditions: wind and pressure from the nearest NWS stations ----

const conditionsEl = $("conditions");
let stations: Station[] = [];
let selectedId: string | null = null;
let history: Observation[] = [];
const latestByStation = new Map<string, Observation>();
let conditionsFailed = false;
let conditionsSeq = 0;

const selected = () => stations.find((s) => s.id === selectedId) ?? null;
const windLayer = createWindLayer(map, (id) => { selectedId = id; history = []; refreshConditions(); });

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
    const id = selectedId;
    if (!id) throw new Error("No stations");
    const [hist] = await Promise.all([
      fetchHistory(id),
      // Other stations only feed the map arrows; one failing must not block the rest.
      ...stations.filter((s) => s.id !== id).map((s) =>
        fetchLatest(s.id).then((o) => { if (o) latestByStation.set(s.id, o); }).catch(() => {})),
    ]);
    if (seq !== conditionsSeq) return; // a newer refresh (or station change) superseded this one
    history = hist;
    if (hist[0]) latestByStation.set(id, hist.find((o) => o.windMph !== null) ?? hist[0]);
    conditionsFailed = false;
  } catch {
    if (seq !== conditionsSeq) return;
    conditionsFailed = true;
  }
  renderLocal();
}

refreshConditions();
setInterval(refreshConditions, 5 * 60_000);
setInterval(renderLocal, 60_000); // keep "x min ago" current between fetches
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshConditions(); });
