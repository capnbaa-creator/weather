import L from "leaflet";
import { focusY } from "../lib/locate";

// Default view: Memphis / Southaven (TN-MS-AR tri-state). Zoom 4 shows the continental US.
const HOME: L.LatLngTuple = [35.07, -90.03];

export const HOME_POINT = { lat: HOME[0], lon: HOME[1] };
/** States whose alerts are listed and drawn; tied to the home point for now. */
export const HOME_STATES = ["TN", "MS", "AR"];

export function createMap(el: HTMLElement): L.Map {
  const map = L.map(el, { center: HOME, zoom: 7, minZoom: 4, maxZoom: 14, zoomControl: false });
  L.control.zoom({ position: "topright" }).addTo(map);
  map.attributionControl.setPosition("bottomleft").setPrefix(false);

  // Esri Dark Gray Canvas: no API key. Base layer below the radar, labels above it.
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
  L.tileLayer(`${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 16,
    attribution: "Leaflet · Esri, HERE, Garmin, &copy; OpenStreetMap",
  }).addTo(map);

  // Place names sit above the radar so towns stay readable under precipitation.
  map.createPane("labels").style.zIndex = "450";
  map.getPane("labels")!.style.pointerEvents = "none";
  L.tileLayer(`${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 16, pane: "labels",
  }).addTo(map);

  // Streets sit above the radar so they stay visible through precipitation, below the place names.
  map.createPane("roads").style.zIndex = "440";
  map.getPane("roads")!.style.pointerEvents = "none";

  return map;
}

/** Esri's keyless roads overlay: highways when zoomed out, major streets with names when zoomed in. */
export function createStreetsLayer(map: L.Map) {
  const layer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", {
    pane: "roads", opacity: 0.6, maxNativeZoom: 16,
  });
  return { setVisible: (on: boolean) => { if (on) layer.addTo(map); else layer.remove(); } };
}

/** Pixels of the map covered by the alert banner (top) and the forecast strip and timeline (bottom). */
export function coveredInsets(): { top: number; bottom: number } {
  const banner = document.getElementById("alert-banner"), bottom = document.getElementById("bottom");
  return {
    top: banner && !banner.hidden ? banner.offsetHeight : 0,
    bottom: bottom ? window.innerHeight - bottom.getBoundingClientRect().top : 0,
  };
}

/** Where a point of interest should sit: horizontally centred, level with the bottom of the Models button. */
export function focusPoint(map: L.Map): L.Point {
  const size = map.getSize(), inset = coveredInsets();
  const models = document.getElementById("open-forecast");
  const anchor = models ? models.getBoundingClientRect().bottom - map.getContainer().getBoundingClientRect().top : null;
  return L.point(size.x / 2, focusY(size.y, inset.top, inset.bottom, anchor));
}

/** Move the map so `target` sits at the focus point rather than the physical centre of the screen. */
export function focusOn(map: L.Map, target: L.LatLngExpression, zoom = map.getZoom(), animate = true) {
  const size = map.getSize();
  const shifted = map.project(target, zoom).add([0, size.y / 2 - focusPoint(map).y]);
  map.setView(map.unproject(shifted, zoom), zoom, { animate });
}
