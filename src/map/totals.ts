import L from "leaflet";
import { retryFailedTiles } from "./tileretry";
import { tileUrl, totalLayer, type TotalHours } from "../data/mesonet";

/** Radar-estimated precipitation totals, drawn above the base map and satellite, below the radar. */
export function createTotalsLayer(map: L.Map) {
  const layers: L.TileLayer[] = []; // oldest first; normally one, more while a newer image is loading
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
    layers.push(next);
    shown = key;
    // Keep earlier images until the new one has drawn, to avoid a flash of the bare map.
    next.once("load", () => { const i = layers.indexOf(next); if (i > 0) for (const old of layers.splice(0, i)) old.remove(); });
  }
  function setVisible(v: boolean) {
    on = v;
    if (!v) { for (const l of layers.splice(0)) l.remove(); shown = ""; }
  }
  return { show, setVisible, isOn: () => on };
}
