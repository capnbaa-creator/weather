// Color scale for the radar-estimated precipitation total layer, and for the forecast-by-type layer.
//
// Source for totals: Iowa Mesonet's own code. Each image pixel holds an index 0-255, assigned from
// the amount in millimetres (make_mrms_rasters.py, convert_to_image) and colored by a fixed ramp
// (pyIEM, mrms.make_colorramp). Both are reproduced here so the legend matches the map exactly.

/** Image index for a precipitation amount in millimetres. Resolution coarsens as amounts grow. */
export function mmToIndex(mm: number): number {
  if (mm >= 500) return 254;
  if (mm >= 125) return Math.min(254, 180 + (mm - 125) / 5);
  if (mm >= 25) return 100 + (mm - 25) / 1.25;
  return Math.max(0, mm) / 0.25;
}
export const inchesToIndex = (inches: number): number => mmToIndex(inches * 25.4);

/** Color for an image index. Index 0 (no precipitation) is drawn transparent on the map. */
export function rampColor(index: number): [number, number, number] {
  const i = Math.max(0, Math.min(255, Math.round(index)));
  if (i === 255) return [144, 144, 144]; // outside radar coverage
  if (i === 0) return [0, 0, 0];
  const blue = i < 37 ? 255 : i < 77 ? (77 - i) * 6 : i >= 196 ? 254 : i >= 160 ? (i - 160) * 6 : 0;
  const green = i < 37 ? i * 6 : i < 116 ? 254 : i < 156 ? (156 - i) * 6 : i >= 196 ? (i - 196) * 4 : 0;
  const red = i >= 117 ? 254 : i >= 77 ? (i - 77) * 6 : 0;
  return [red, green, blue];
}

/** Legend tick marks, in inches. The bar is laid out by image index, so spacing is not linear in inches. */
export const TOTAL_TICKS_IN = [0.1, 0.5, 1, 2, 5, 10];

/** Position along the legend bar, 0 to 100, for an amount in inches. */
export const totalsPercent = (inches: number): number => (inchesToIndex(inches) / 254) * 100;

/** The legend bar as a CSS gradient, from a trace at the left to 20 inches at the right. */
export function totalsGradient(): string {
  const stops: string[] = [];
  const indexes: number[] = [];
  for (let i = 1; i < 254; i += 6) indexes.push(i);
  indexes.push(254);
  for (const i of indexes) {
    const [r, g, b] = rampColor(i);
    stops.push(`rgb(${r} ${g} ${b}) ${((i / 254) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

// Forecast radar by precipitation type: one ramp per type, light to dark with intensity.
// Source: pyIEM plot.colormaps.radar_ptype. These are a light, a middle, and a heavy color from each ramp.
export const PTYPE_KEY: { label: string; colors: [string, string, string] }[] = [
  { label: "Rain", colors: ["#c7e9c0", "#319a50", "#ffb700"] },
  { label: "Snow", colors: ["#99ccdd", "#006699", "#d81b6a"] },
  { label: "Freezing rain", colors: ["#fdd0bc", "#f7593f", "#940b13"] },
  { label: "Sleet", colors: ["#e6e5f1", "#9390c3", "#4e1c8a"] },
];
