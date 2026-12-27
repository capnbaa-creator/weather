import L from "leaflet";
import type { WxAlert } from "../data/alerts";
import { LEVEL_STYLE } from "../ui/alerts";

/** Outlines of alerts that carry a polygon (storm-based warnings). Tapping one opens its details. */
export function createAlertLayer(map: L.Map, onSelect: (id: string) => void) {
  const group = L.layerGroup().addTo(map);
  function update(alerts: WxAlert[]) {
    group.clearLayers();
    // Draw the most serious last so it sits on top.
    for (const a of [...alerts].reverse()) {
      if (!a.geometry) continue;
      const color = LEVEL_STYLE[a.level].color;
      L.geoJSON(a.geometry, { style: { color, weight: 2.5, fillColor: color, fillOpacity: 0.12 } })
        .on("click", () => onSelect(a.id))
        .addTo(group);
    }
  }
  return { update, setVisible: (on: boolean) => { if (on) group.addTo(map); else group.remove(); } };
}
