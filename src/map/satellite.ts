import L from "leaflet";
import { retryFailedTiles } from "./tileretry";
import { SATELLITE_LAYER, tileUrl } from "../data/mesonet";
import type { SatelliteProduct } from "../lib/sky";
import { useImageryLabels } from "./map";

/** The latest satellite image, drawn above the base map and below the radar. */
export function createSatelliteLayer(map: L.Map) {
  const layers: L.TileLayer[] = []; // oldest first; normally one, more while a newer image is loading
  let shown = ""; // product and image stamp currently on the map
  let on = false;

  /** Show `product`; `stamp` changes when a new image is available, so the browser fetches it afresh. */
  function show(product: SatelliteProduct, stamp: string) {
    if (!on) return;
    const key = `${product}|${stamp}`;
    if (key === shown) return;
    const next = retryFailedTiles(L.tileLayer(`${tileUrl(SATELLITE_LAYER[product])}?t=${encodeURIComponent(stamp)}`, {
      zIndex: 2, maxNativeZoom: product === "visible" ? 9 : 7, attribution: "Satellite: NOAA GOES via Iowa Environmental Mesonet",
    })).addTo(map);
    layers.push(next);
    shown = key;
    // Keep earlier images until the new one has drawn, to avoid a flash of the bare map.
    next.once("load", () => { const i = layers.indexOf(next); if (i > 0) for (const old of layers.splice(0, i)) old.remove(); });
  }

  function setVisible(v: boolean) {
    on = v;
    useImageryLabels(map, v);
    if (!v) { for (const l of layers.splice(0)) l.remove(); shown = ""; }
  }
  return { show, setVisible, isOn: () => on };
}
