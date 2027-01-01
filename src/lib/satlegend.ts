// Legend for the infrared satellite image: what each color means as a cloud-top temperature.
//
// Source: Iowa Mesonet's own published ramp for GOES channel 13 (its /images/goes_c13.png), which
// is drawn on a straight-line temperature scale with ticks at 139.0, 188.3, 237.7, 287.0, and
// 336.3 K. These stops were read from that image every 4 pixels (about 4 K), warmest first.

export type ColorStop = [kelvin: number, r: number, g: number, b: number];

export const IR_STOPS: ColorStop[] = [
  [298.8, 6, 6, 6], [294.9, 30, 30, 30], [290.9, 54, 54, 54], [287.0, 78, 78, 78], [283.1, 93, 93, 93], [279.1, 103, 103, 103],
  [275.2, 130, 130, 130], [271.2, 157, 157, 157], [267.3, 184, 184, 184], [263.3, 211, 211, 211], [259.4, 238, 238, 238],
  [255.4, 224, 139, 252], [251.5, 166, 0, 255], [247.5, 76, 0, 255], [243.6, 0, 25, 229], [239.6, 0, 102, 153], [235.7, 0, 153, 102],
  [231.7, 0, 204, 51], [227.8, 0, 255, 0], [223.9, 102, 255, 0], [219.9, 204, 255, 0], [216.0, 255, 204, 0], [212.0, 255, 102, 0],
  [208.1, 255, 25, 0], [204.1, 178, 0, 0], [200.2, 76, 0, 0], [196.2, 20, 20, 20],
];

export const kelvinToF = (k: number): number => ((k - 273.15) * 9) / 5 + 32;
export const fToKelvin = (f: number): number => ((f - 32) * 5) / 9 + 273.15;

const WARM = IR_STOPS[0][0], COLD = IR_STOPS[IR_STOPS.length - 1][0];

/** Position along the legend bar, 0 (warm end) to 100 (cold end), for a temperature in kelvin. */
export function legendPercent(kelvin: number): number {
  return Math.max(0, Math.min(100, ((WARM - kelvin) / (WARM - COLD)) * 100));
}

/** The legend bar as a CSS gradient, warm on the left and cold on the right. */
export function legendGradient(): string {
  const stops = IR_STOPS.map(([k, r, g, b]) => `rgb(${r} ${g} ${b}) ${legendPercent(k).toFixed(1)}%`);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

/** Tick marks for the bar, in °F. Color begins at about 0°F. */
export const IR_TICKS_F = [40, 0, -40, -80];

/** The temperature, in °F, at which the image switches from gray to color. */
export function colorStartsF(): number {
  const firstColor = IR_STOPS.find(([, r, g, b]) => !(r === g && g === b))!;
  return Math.round(kelvinToF(firstColor[0]));
}
