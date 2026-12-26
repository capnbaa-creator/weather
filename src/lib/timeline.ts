import { mesonetStamp } from "./time";

/** One step on the radar timeline: an observed frame or a model forecast frame. */
export interface Frame {
  kind: "obs" | "fcst";
  layer: string; // Mesonet tile layer name
  valid: Date;
}

const MIN = 60_000;
export const HRRR_STEP_MIN = 15;
export const HRRR_MAX_MIN = 18 * 60;

export function obsLayer(valid: Date): string {
  return `ridge::USCOMP-N0Q-${mesonetStamp(valid)}`;
}

/** HRRR simulated reflectivity for a specific model run and forecast minute. */
export function hrrrLayer(init: Date, minute: number): string {
  return `hrrr::REFD-F${String(minute).padStart(4, "0")}-${mesonetStamp(init)}`;
}

/** Observed frames ending at `latest`, oldest first. */
export function buildObsFrames(latest: Date, spanMin = 120, stepMin = 10): Frame[] {
  const frames: Frame[] = [];
  for (let back = spanMin; back >= 0; back -= stepMin) {
    const valid = new Date(latest.getTime() - back * MIN);
    frames.push({ kind: "obs", layer: obsLayer(valid), valid });
  }
  return frames;
}

/**
 * Forecast frames strictly after the latest observation.
 * Every 15 min for the first 3 h, every 30 min to 6 h, then hourly to the end of the run.
 */
export function buildFcstFrames(latestObs: Date, init: Date): Frame[] {
  const frames: Frame[] = [];
  for (let m = 0; m <= HRRR_MAX_MIN; m += HRRR_STEP_MIN) {
    const valid = new Date(init.getTime() + m * MIN);
    const lead = (valid.getTime() - latestObs.getTime()) / MIN;
    if (lead <= 0) continue;
    if (lead <= 180 || (lead <= 360 && m % 30 === 0) || m % 60 === 0)
      frames.push({ kind: "fcst", layer: hrrrLayer(init, m), valid });
  }
  return frames;
}

export function buildTimeline(latestObs: Date, hrrrInit: Date | null): Frame[] {
  return [...buildObsFrames(latestObs), ...(hrrrInit ? buildFcstFrames(latestObs, hrrrInit) : [])];
}

/** Index of the most recent observed frame ("now" on the timeline). */
export function nowIndex(frames: Frame[]): number {
  let i = -1;
  frames.forEach((f, k) => { if (f.kind === "obs") i = k; });
  return i;
}

/** Index of the frame whose valid time is closest to `t`. */
export function nearestIndex(frames: Frame[], t: Date): number {
  let best = 0;
  frames.forEach((f, k) => {
    if (Math.abs(f.valid.getTime() - t.getTime()) < Math.abs(frames[best].valid.getTime() - t.getTime())) best = k;
  });
  return best;
}
