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

// Forecast radar products: plain simulated reflectivity, or the same colored by precipitation type.
export type FcstProduct = "REFD" | "REFP";

/** HRRR simulated reflectivity for a specific model run and forecast minute. */
export function hrrrLayer(init: Date, minute: number, product: FcstProduct = "REFD"): string {
  return `hrrr::${product}-F${String(minute).padStart(4, "0")}-${mesonetStamp(init)}`;
}

/** Observed frames ending at `latest`, oldest first. */
export function buildObsFrames(latest: Date, spanMin = 120, stepMin = 5): Frame[] {
  const frames: Frame[] = [];
  for (let back = spanMin; back >= 0; back -= stepMin) {
    const valid = new Date(latest.getTime() - back * MIN);
    frames.push({ kind: "obs", layer: obsLayer(valid), valid });
  }
  return frames;
}

/** Forecast frames strictly after the latest observation: every 15 minutes to the end of the run. */
export function buildFcstFrames(latestObs: Date, init: Date, product: FcstProduct = "REFD"): Frame[] {
  const frames: Frame[] = [];
  for (let m = 0; m <= HRRR_MAX_MIN; m += HRRR_STEP_MIN) {
    const valid = new Date(init.getTime() + m * MIN);
    if (valid.getTime() > latestObs.getTime()) frames.push({ kind: "fcst", layer: hrrrLayer(init, m, product), valid });
  }
  return frames;
}

// Single-site products: super-resolution base reflectivity, and storm-relative radial velocity.
export type SiteProduct = "N0B" | "N0S";

export function siteLayer(siteId: string, product: SiteProduct, valid: Date): string {
  return `ridge::${siteId}-${product}-${mesonetStamp(valid)}`;
}

/** Observed frames for one radar at its actual scan times (the most recent `max`), oldest first. */
export function buildSiteFrames(siteId: string, product: SiteProduct, scans: Date[], max = 30): Frame[] {
  return scans.slice(-max).map((valid) => ({ kind: "obs" as const, layer: siteLayer(siteId, product, valid), valid }));
}

/** Observed frames followed, optionally, by forecast frames after the last observation. */
export function assembleTimeline(obs: Frame[], hrrrInit: Date | null, withForecast: boolean, product: FcstProduct = "REFD"): Frame[] {
  const last = obs[obs.length - 1];
  return [...obs, ...(withForecast && hrrrInit && last ? buildFcstFrames(last.valid, hrrrInit, product) : [])];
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
