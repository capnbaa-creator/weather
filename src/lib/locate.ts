// Decision logic for the location controls, kept separate from the map so it can be tested.

export type AimAction = "set" | "return";

/**
 * What the crosshair button does. `offsetPx` is how far, on screen, the crosshair is from the
 * place currently shown. Moved away: make the spot under the crosshair the place.
 * Still on the current place: go back to the phone's own position.
 */
export function aimAction(offsetPx: number, tolerancePx = 30): AimAction {
  return offsetPx > tolerancePx ? "set" : "return";
}

export type PermissionHint = "granted" | "denied" | "prompt" | "unknown";

/**
 * Plain-language explanation for a geolocation failure (codes from the browser's GeolocationPositionError).
 * `permission` is what the browser reports for this site; `ios` selects iPhone/iPad wording.
 */
export function locateErrorText(code: number, permission: PermissionHint = "unknown", ios = false): string {
  if (code === 1) {
    const iosDevice = "Open Settings > Privacy & Security > Location Services, check it is on, then set Safari Websites (or your browser) to While Using the App.";
    // The site itself is allowed, yet the request was refused: the block is at the device level.
    if (permission === "granted")
      return ios
        ? `This site is allowed, but iPhone settings are blocking location for the browser. ${iosDevice} Then tap again.`
        : "This site is allowed, but the device is blocking location for the browser. Turn on location for your browser in the device's settings, then tap again.";
    if (ios)
      return `Location was refused. Check two places. 1: ${iosDevice} 2: In Safari, tap the page menu beside the address, then Website Settings, and set Location to Allow. Then tap again.`;
    return "Location permission is off. Allow location for this site in your browser settings, then tap again.";
  }
  if (code === 2) return "Your location could not be determined right now.";
  if (code === 3) return "Finding your location timed out. Tap to try again.";
  return "Location is not available.";
}

/**
 * Vertical position (px from the top) of the centre of the map area not covered by controls.
 * Falls back to the true centre if the insets leave too little room.
 */
export function visibleCentreY(height: number, topInset: number, bottomInset: number): number {
  const visible = height - topInset - bottomInset;
  return visible < 120 ? height / 2 : topInset + visible / 2;
}

/**
 * Where the point of interest should sit vertically. Prefers `anchorY` (the bottom edge of the
 * button stack) so the pin lines up with it; uses the centre of the uncovered area when the
 * anchor is missing or would put the point under, or too near, the bottom controls.
 */
export function focusY(height: number, topInset: number, bottomInset: number, anchorY: number | null): number {
  const lowest = height - bottomInset - 40;
  return anchorY !== null && anchorY > topInset && anchorY <= lowest ? anchorY : visibleCentreY(height, topInset, bottomInset);
}
