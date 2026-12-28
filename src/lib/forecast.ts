type Column = (number | null)[];

/**
 * Running precipitation total from the start of the series. Each hourly value is the amount
 * that fell in the hour ENDING at that time, so the first value (already past) is excluded
 * and the total starts at zero. Hours a model does not cover stay null: the line ends
 * where the model ends instead of flat-lining.
 */
export function accumulate(hourly: Column): Column {
  let sum = 0;
  return hourly.map((v, i) => {
    if (v === null) return null;
    if (i > 0) sum += v;
    return Math.round(sum * 1000) / 1000;
  });
}

/** Number of leading hours a column covers before its last non-null value (0 if empty). */
export function coverageHours(col: Column): number {
  for (let i = col.length - 1; i >= 0; i--) if (col[i] !== null) return i;
  return 0;
}

/** Spread (max minus min) across models at one hour, ignoring missing values; null if under two. */
export function spreadAt(columns: Column[], index: number): number | null {
  const vals = columns.map((c) => c[index]).filter((v): v is number => v !== null && v !== undefined);
  return vals.length < 2 ? null : Math.max(...vals) - Math.min(...vals);
}

/**
 * Total precipitation over the next `steps` intervals. Index 0 is the interval that has
 * already ended, so it is excluded. Null if no interval in the window has data.
 */
export function totalOver(precip: Column, steps: number): number | null {
  const window = precip.slice(1, steps + 1).filter((v): v is number => v !== null);
  return window.length ? Math.round(window.reduce((a, b) => a + b, 0) * 1000) / 1000 : null;
}

/**
 * Start time (unix seconds) of the first upcoming interval with measurable precipitation
 * (0.01 in or more), or null if there is none in the series.
 */
export function precipOnset(time: number[], precip: Column, threshold = 0.01): number | null {
  for (let i = 1; i < precip.length; i++) {
    const v = precip[i];
    if (v !== null && v >= threshold) return time[i - 1];
  }
  return null;
}

/** Night intervals [start, end] (unix seconds) within [t0, t1], from sunrise/sunset pairs. */
export function nightBands(sun: { rise: number; set: number }[], t0: number, t1: number): [number, number][] {
  const days = [...sun].sort((a, b) => a.rise - b.rise);
  if (!days.length) return [];
  const bands: [number, number][] = [];
  const push = (a: number, b: number) => { const s = Math.max(a, t0), e = Math.min(b, t1); if (e > s) bands.push([s, e]); };
  push(-Infinity, days[0].rise);                                        // before the first known sunrise
  for (let i = 0; i < days.length - 1; i++) push(days[i].set, days[i + 1].rise);
  push(days[days.length - 1].set, Infinity);                            // after the last known sunset
  return bands;
}

/** Total precipitation in intervals ending after `afterSec` and at or before `untilSec`; null if none have data. */
export function totalBetween(time: number[], precip: Column, afterSec: number, untilSec: number): number | null {
  const window = precip.filter((v, i): v is number => v !== null && time[i] > afterSec && time[i] <= untilSec);
  return window.length ? Math.round(window.reduce((a, b) => a + b, 0) * 1000) / 1000 : null;
}

/**
 * Split precipitation into intervals that fall as rain and intervals with snow, for drawing in two
 * colors. Both stay in liquid-equivalent inches, so they share one axis. An interval counts as snow
 * when any snowfall is forecast in it; with no snowfall data, everything is treated as rain.
 */
export function splitBySnow(precip: Column, snow: Column): { rain: Column; snowy: Column; anySnow: boolean } {
  const rain: Column = [], snowy: Column = [];
  let anySnow = false;
  precip.forEach((v, i) => {
    const s = snow[i];
    const isSnow = v !== null && v > 0 && s !== null && s !== undefined && s > 0;
    if (isSnow) anySnow = true;
    rain.push(isSnow ? null : v);
    snowy.push(isSnow ? v : null);
  });
  return { rain, snowy, anySnow };
}
