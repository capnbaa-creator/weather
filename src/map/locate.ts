import L from "leaflet";
import { locateErrorText, nextAction, type PermissionHint } from "../lib/locate";
import { focusOn, focusPoint } from "./map";

const KEY = "weather.locate.v1";

/**
 * A conspicuous pin at the phone's position, with an accuracy circle.
 * Centring never changes the zoom level.
 * While it is on, the app also uses the position as the place for forecasts, alerts, and stations.
 */
export interface LocatorEvents {
  onFix: (lat: number, lon: number) => void; // every position update while on
  onOff: () => void;                         // turned off by the user or by a refused permission
}

export function createLocator(map: L.Map, button: HTMLButtonElement, say: (text: string) => void, events: LocatorEvents) {
  let watchId: number | null = null;
  let fix: L.LatLng | null = null;
  let centreOnFirstFix = false;
  const pin = L.marker([0, 0], {
    icon: L.divIcon({ className: "me-pin", html: '<span class="me-pulse"></span><span class="me-dot"></span>', iconSize: [26, 26], iconAnchor: [13, 13] }),
    interactive: false, keyboard: false, zIndexOffset: 2000,
  });
  const accuracy = L.circle([0, 0], { radius: 0, color: "#4da3ff", weight: 1, fillColor: "#4da3ff", fillOpacity: 0.12, interactive: false });

  const remember = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not persisted */ } };
  const centred = () => !!fix && map.latLngToContainerPoint(fix).distanceTo(focusPoint(map)) < 40;
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  /** What the browser says about this site's permission; "unknown" where it cannot be asked. */
  async function permissionHint(): Promise<PermissionHint> {
    try {
      const status = await navigator.permissions.query({ name: "geolocation" });
      return status.state;
    } catch { return "unknown"; }
  }

  function render() {
    const on = watchId !== null;
    button.classList.toggle("on", on && !!fix);
    button.classList.toggle("seeking", on && !fix);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? (fix ? "My location: on. Tap to centre or turn off." : "Finding your location") : "Show my location");
  }

  function stop() {
    const wasOn = watchId !== null;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    fix = null;
    pin.remove();
    accuracy.remove();
    render();
    if (wasOn) events.onOff();
  }

  function start(centre: boolean) {
    if (!("geolocation" in navigator)) { say(locateErrorText(0)); return; }
    centreOnFirstFix = centre;
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        fix = L.latLng(pos.coords.latitude, pos.coords.longitude);
        pin.setLatLng(fix).addTo(map);
        // Only draw the uncertainty when it is large enough to matter at map scale.
        if (pos.coords.accuracy > 50) accuracy.setLatLng(fix).setRadius(pos.coords.accuracy).addTo(map); else accuracy.remove();
        if (centreOnFirstFix) { centreOnFirstFix = false; focusOn(map, fix); }
        render();
        events.onFix(fix.lat, fix.lng);
      },
      (err) => {
        // A denied permission will not fix itself; a timeout or outage may, so keep watching for those.
        if (err.code === 1) { stop(); remember(false); }
        // Include the browser's own wording: it helps tell a site-level refusal from a device-level one.
        const detail = err.message ? ` (Browser: ${err.message})` : "";
        void permissionHint().then((hint) => say(locateErrorText(err.code, hint, isIos) + detail));
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
    render();
  }

  button.addEventListener("click", () => {
    const action = nextAction(watchId !== null, !!fix, centred());
    if (action === "start") { start(true); remember(true); }
    else if (action === "recenter") focusOn(map, fix!);
    else { stop(); remember(false); }
  });

  // If it was on last time, show the pin again without moving the map.
  let wasOn = false;
  try { wasOn = localStorage.getItem(KEY) === "1"; } catch { /* storage unavailable */ }
  if (wasOn) start(false);
  render();

  return {
    isOn: () => watchId !== null,
    /** Turn on and centre, as a tap on the button would. */
    turnOn() { if (watchId === null) { start(true); remember(true); } else if (fix) focusOn(map, fix); },
    turnOff() { if (watchId !== null) { stop(); remember(false); } },
  };
}
