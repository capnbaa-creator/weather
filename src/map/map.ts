import L from "leaflet";

// Default view: Memphis / Southaven (TN-MS-AR tri-state). Zoom 4 shows the continental US.
const HOME: L.LatLngTuple = [35.07, -90.03];

export const HOME_POINT = { lat: HOME[0], lon: HOME[1] };
/** States whose alerts are listed and drawn; tied to the home point for now. */
export const HOME_STATES = ["TN", "MS", "AR"];

export function createMap(el: HTMLElement): L.Map {
  const map = L.map(el, { center: HOME, zoom: 7, minZoom: 4, maxZoom: 12, zoomControl: false });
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

  return map;
}
