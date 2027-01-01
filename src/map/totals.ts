import L from "leaflet";
import { retryFailedTiles } from "./tileretry";
import { tileUrl, totalLayer, type TotalHours } from "../data/mesonet";

/** Radar-estimated precipitation totals, drawn above the base map and satellite, below the radar. */
export function createTotalsLayer(map: L.Map) {
  let layer: L.TileLayer | null = null;
  let shown = "";
  let on = false;

  /** Show the total for `hours`; `stamp` changes when a newer image exists, so it is fetched afresh. */
  function show(hours: TotalHours, stamp: string) {
    if (!on) return;
    const key = `${hours}|${stamp}`;
    if (key === shown) return;
    const next = retryFailedTiles(L.tileLayer(`${tileUrl(totalLayer(hours))}?t=${encodeURIComponent(stamp)}`, {
      zIndex: 4, opacity: 0.8, maxNativeZoom: 9, attribution: "Precipitation totals: NOAA MRMS via Iowa Environmental Mesonet",
    })).addTo(map);
    const prev = layer;
    layer = next;
    shown = key;
    if (prev) next.once("load", () => prev.remove());
  }
  function setVisible(v: boolean) {
    on = v;
    if (!v) { layer?.remove(); layer = null; shown = ""; }
  }
  return { show, setVisible, isOn: () => on };
}
