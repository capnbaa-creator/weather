import L from "leaflet";
import type { Discussion, OutlookArea, Watch } from "../data/outlooks";
import { formatTime } from "../lib/time";

const POPUP: L.PopupOptions = { className: "dark-popup", maxWidth: 250, autoPanPaddingTopLeft: [8, 150], autoPanPaddingBottomRight: [118, 16] };
const block = (cls: string, text: string) => { const e = document.createElement("div"); e.className = cls; e.textContent = text; return e; };
const popup = (title: string, sub: string, note?: string) => () => {
  const box = document.createElement("div");
  box.className = "s-pop";
  box.append(block("s-title", title), block("s-sub", sub));
  if (note) box.append(block("s-note", note));
  return box;
};

/** Today's severe weather outlook areas, with active watches and mesoscale discussions outlined on top. */
export function createOutlookLayer(map: L.Map) {
  const pane = map.createPane("outlook");
  pane.style.zIndex = "350"; // above the radar tiles, below markers and the other overlays
  const group = L.layerGroup();
  let on = false;

  function update(areas: OutlookArea[], watches: Watch[], discussions: Discussion[]) {
    group.clearLayers();
    const now = new Date();
    for (const a of areas) {
      const title = a.info.rank === 0 ? a.info.label : `${a.info.label} (${a.info.rank} of ${a.info.of})`;
      L.geoJSON(a.geometry, { pane: "outlook", style: { color: a.info.color, weight: 1.5, fillColor: a.info.color, fillOpacity: a.info.rank === 0 ? 0.08 : 0.2 } })
        .bindPopup(popup(title, `SPC severe weather outlook · until ${formatTime(a.end, now)}`, "The chance of severe storms within 25 miles of a point, as judged by SPC forecasters. Risk areas nest: the highest one at a spot applies."), POPUP)
        .addTo(group);
    }
    for (const d of discussions) {
      L.geoJSON(d.geometry, { pane: "outlook", style: { color: "#e8edf2", weight: 2, dashArray: "3 6", fill: true, fillOpacity: 0 } })
        .bindPopup(popup(`Mesoscale discussion ${d.number}`, `${d.concerning || "Details not given"} · until ${formatTime(d.end, now)}`,
          d.watchChance !== null ? `Chance a watch is issued: ${Math.round(d.watchChance)}%` : undefined), POPUP)
        .addTo(group);
    }
    for (const w of watches) {
      const color = w.kind === "Tornado Watch" ? "#ff4d4d" : "#4da3ff";
      L.geoJSON(w.geometry, { pane: "outlook", style: { color, weight: 3, dashArray: "10 6", fill: true, fillOpacity: 0 } })
        .bindPopup(popup(`${w.kind} ${w.number}`, `until ${formatTime(w.end, now)}`, "Conditions favor these storms in and near the outlined area. A watch is not a warning."), POPUP)
        .addTo(group);
    }
  }
  return { update, setVisible(v: boolean) { on = v; if (v) group.addTo(map); else group.remove(); }, isOn: () => on };
}
