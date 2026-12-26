import "leaflet/dist/leaflet.css";
import "./style.css";
import { createMap } from "./map/map";
import { fetchLatestComposite } from "./data/mesonet";
import { ageMinutes, formatCentral } from "./lib/time";

const { showRadar } = createMap(document.getElementById("map")!);
const status = document.getElementById("status")!;
let current: { layer: string; valid: Date } | null = null;

function renderStatus(error?: string) {
  if (!current) {
    status.textContent = error ?? "Loading radar…";
    status.classList.toggle("stale", !!error);
    return;
  }
  const age = ageMinutes(current.valid, new Date());
  // A healthy composite is under ~10 minutes old; flag anything older.
  const stale = age > 15 || !!error;
  status.textContent = `Radar ${formatCentral(current.valid)} · ${age} min ago` + (error ? " · update failed" : "");
  status.classList.toggle("stale", stale);
}

async function refresh() {
  try {
    const frame = await fetchLatestComposite();
    if (frame.layer !== current?.layer) {
      current = frame;
      showRadar(frame);
    }
    renderStatus();
  } catch {
    renderStatus(current ? "error" : "Radar unavailable");
  }
}

refresh();
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
