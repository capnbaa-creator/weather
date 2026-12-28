import L from "leaflet";
import { locateErrorText, type PermissionHint } from "../lib/locate";

export interface LocatorEvents {
  onFix: (lat: number, lon: number) => void; // every position update
  onUnavailable: () => void;                 // no position can be had (refused, unsupported, or first try failed)
}

/**
 * Watches the phone's position from the moment the app opens and marks it with a conspicuous pin
 * and an accuracy circle. The position is not stored between visits.
 */
export function createLocator(map: L.Map, say: (text: string) => void, events: LocatorEvents) {
  let watchId: number | null = null;
  let fix: L.LatLng | null = null;
  const pin = L.marker([0, 0], {
    icon: L.divIcon({ className: "me-pin", html: '<span class="me-pulse"></span><span class="me-dot"></span>', iconSize: [26, 26], iconAnchor: [13, 13] }),
    interactive: false, keyboard: false, zIndexOffset: 2000,
  });
  const accuracy = L.circle([0, 0], { radius: 0, color: "#4da3ff", weight: 1, fillColor: "#4da3ff", fillOpacity: 0.12, interactive: false });
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  /** What the browser says about this site's permission; "unknown" where it cannot be asked. */
  async function permissionHint(): Promise<PermissionHint> {
    try {
      const status = await navigator.permissions.query({ name: "geolocation" });
      return status.state;
    } catch { return "unknown"; }
  }

  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function start() {
    if (watchId !== null) return;
    if (!("geolocation" in navigator)) { say(locateErrorText(0)); events.onUnavailable(); return; }
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        fix = L.latLng(pos.coords.latitude, pos.coords.longitude);
        pin.setLatLng(fix).addTo(map);
        // Only draw the uncertainty when it is large enough to matter at map scale.
        if (pos.coords.accuracy > 50) accuracy.setLatLng(fix).setRadius(pos.coords.accuracy).addTo(map); else accuracy.remove();
        events.onFix(fix.lat, fix.lng);
      },
      (err) => {
        // A refused permission will not fix itself; a timeout or outage may, so keep watching for those.
        if (err.code === 1) stop();
        if (!fix) events.onUnavailable();
        // Include the browser's own wording: it helps tell a site-level refusal from a device-level one.
        const detail = err.message ? ` (Browser: ${err.message})` : "";
        void permissionHint().then((hint) => say(locateErrorText(err.code, hint, isIos) + detail));
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
  }

  start();
  return {
    /** The latest known position, or null. */
    fix: () => fix,
    /** Try again after a refusal or failure (for example once permission has been granted). */
    retry: start,
  };
}
