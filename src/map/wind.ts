import L from "leaflet";
import type { Station } from "../data/nws";
import type { Observation } from "../data/observations";
import { windArrow } from "../ui/conditions";

/** Wind arrows at nearby stations. Arrows point downwind; the number is speed in mph. */
export function createWindLayer(map: L.Map, onSelect: (id: string) => void) {
  const group = L.layerGroup().addTo(map);

  function update(stations: Station[], latest: Map<string, Observation>, selectedId: string | null) {
    group.clearLayers();
    for (const s of stations) {
      const o = latest.get(s.id);
      const mph = o && o.windMph !== null ? Math.round(o.windMph) : null;
      const arrow = o && mph !== null && mph > 0 && o.windFromDeg !== null ? windArrow(o.windFromDeg, 20) : `<span class="dot"></span>`;
      const icon = L.divIcon({
        className: "wind-marker" + (s.id === selectedId ? " selected" : ""),
        html: `${arrow}<span class="mph">${mph === null ? "–" : mph}</span>`,
        iconSize: [36, 40], iconAnchor: [18, 12],
      });
      L.marker([s.lat, s.lon], { icon, title: s.name, keyboard: false })
        .on("click", () => onSelect(s.id))
        .addTo(group);
    }
  }
  return { update, setVisible: (on: boolean) => { if (on) group.addTo(map); else group.remove(); } };
}
