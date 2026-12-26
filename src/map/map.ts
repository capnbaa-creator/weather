import L from "leaflet";
import { tileUrl, type RadarFrame } from "../data/mesonet";

// Default view: Memphis / Southaven (TN-MS-AR tri-state). Zoom 4 shows the continental US.
const HOME: L.LatLngTuple = [35.07, -90.03];

export function createMap(el: HTMLElement) {
  const map = L.map(el, { center: HOME, zoom: 7, minZoom: 4, maxZoom: 12, zoomControl: false });
  L.control.zoom({ position: "topright" }).addTo(map);

  // Esri Dark Gray Canvas: no API key. Base layer below the radar, labels above it.
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
  L.tileLayer(`${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 16,
    attribution: "Basemap: Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
  }).addTo(map);

  // Place names sit above the radar so towns stay readable under precipitation.
  map.createPane("labels").style.zIndex = "450";
  map.getPane("labels")!.style.pointerEvents = "none";
  L.tileLayer(`${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 16, pane: "labels",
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
