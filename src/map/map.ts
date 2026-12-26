import L from "leaflet";
import { tileUrl, type RadarFrame } from "../data/mesonet";

// Default view: Memphis / Southaven (TN-MS-AR tri-state). Zoom 4 shows the continental US.
const HOME: L.LatLngTuple = [35.07, -90.03];

export function createMap(el: HTMLElement) {
  const map = L.map(el, { center: HOME, zoom: 7, minZoom: 4, maxZoom: 12, zoomControl: false });
  L.control.zoom({ position: "topright" }).addTo(map);

  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png", {
    subdomains: "abcd",
    attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
  }).addTo(map);

  // Place names sit above the radar so towns stay readable under precipitation.
  map.createPane("labels").style.zIndex = "450";
  map.getPane("labels")!.style.pointerEvents = "none";
  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png", {
    subdomains: "abcd", pane: "labels",
  }).addTo(map);

  let radar: L.TileLayer | null = null;
  function showRadar(frame: RadarFrame) {
    const next = L.tileLayer(tileUrl(frame.layer), {
      opacity: 0.75, maxNativeZoom: 10,
      attribution: "Radar: Iowa Environmental Mesonet / NWS",
    }).addTo(map);
    const prev = radar;
    radar = next;
    // Remove the old frame only after the new one has drawn, to avoid a blank flash.
    if (prev) next.once("load", () => prev.remove());
  }
  return { map, showRadar };
}
