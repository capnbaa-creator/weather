// Decision logic for the "my location" button, kept separate from the map so it can be tested.

export type LocateAction = "start" | "recenter" | "stop";

/**
 * Off: start. On but looking elsewhere: bring the pin back to the centre.
 * On and already centred on the pin: turn it off.
 */
export function nextAction(on: boolean, hasFix: boolean, centred: boolean): LocateAction {
  if (!on) return "start";
  return hasFix && !centred ? "recenter" : "stop";
}

/** Plain-language explanation for a geolocation failure (codes from the browser's GeolocationPositionError). */
export function locateErrorText(code: number): string {
  if (code === 1) return "Location permission is off. Allow location for this site in your browser settings, then tap again.";
  if (code === 2) return "Your location could not be determined right now.";
  if (code === 3) return "Finding your location timed out. Tap to try again.";
  return "Location is not available.";
}
