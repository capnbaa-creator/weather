// A wind field for the flow animation, built from scattered airport reports.
//
// Each report is split into eastward (u) and northward (v) parts, and every point of a regular
// latitude/longitude grid takes a distance-weighted average of the reports around it. Where no
// airport is near enough (open water, mostly) the grid holds no value and nothing is drawn.

export interface WindStation { lat: number; lon: number; u: number; v: number } // mph; u toward east, v toward north

/** Split a wind into parts. Direction is where the wind blows FROM, in degrees clockwise from north. */
export function windComponents(speedMph: number, fromDeg: number): { u: number; v: number } {
  const r = (fromDeg * Math.PI) / 180;
  return { u: -speedMph * Math.sin(r), v: -speedMph * Math.cos(r) };
}

export interface WindGrid {
  south: number; west: number; step: number; nx: number; ny: number;
  u: Float32Array; v: Float32Array; // row by row from the south; NaN where there is no value
}

export const GRID_BOUNDS = { south: 23, north: 51, west: -127, east: -65 }; // the lower 48 with a margin

const KM_PER_DEG = 111.2;

/**
 * Weighted average of nearby reports at each grid point. A report's weight falls off as a bell
 * curve of its distance (`sigmaKm` wide) and is ignored beyond `cutoffKm`. A point whose total
 * weight is under `minWeight` (no airport within roughly 130 km) is left empty.
 */
export function buildWindGrid(stations: WindStation[], bounds = GRID_BOUNDS, step = 0.25, sigmaKm = 70, cutoffKm = 220, minWeight = 0.03): WindGrid {
  const nx = Math.round((bounds.east - bounds.west) / step) + 1, ny = Math.round((bounds.north - bounds.south) / step) + 1;
  const u = new Float32Array(nx * ny).fill(NaN), v = new Float32Array(nx * ny).fill(NaN);
  // Sort stations into one-degree bins so each grid point only looks at its neighbourhood.
  const bins = new Map<number, WindStation[]>();
  const key = (lat: number, lon: number) => Math.floor(lat) * 1000 + Math.floor(lon);
  for (const s of stations) {
    const k = key(s.lat, s.lon);
    const bin = bins.get(k);
    if (bin) bin.push(s); else bins.set(k, [s]);
  }
  const reachLat = Math.ceil(cutoffKm / KM_PER_DEG);
  for (let j = 0; j < ny; j++) {
    const lat = bounds.south + j * step, cos = Math.cos((lat * Math.PI) / 180);
    const reachLon = Math.ceil(cutoffKm / (KM_PER_DEG * cos));
    for (let i = 0; i < nx; i++) {
      const lon = bounds.west + i * step;
      let su = 0, sv = 0, sw = 0;
      for (let by = Math.floor(lat) - reachLat; by <= Math.floor(lat) + reachLat; by++) {
        for (let bx = Math.floor(lon) - reachLon; bx <= Math.floor(lon) + reachLon; bx++) {
          const bin = bins.get(by * 1000 + bx);
          if (!bin) continue;
          for (const s of bin) {
            const dx = (s.lon - lon) * KM_PER_DEG * cos, dy = (s.lat - lat) * KM_PER_DEG, d2 = dx * dx + dy * dy;
            if (d2 > cutoffKm * cutoffKm) continue;
            const w = Math.exp(-d2 / (sigmaKm * sigmaKm));
            su += w * s.u; sv += w * s.v; sw += w;
          }
        }
      }
      if (sw >= minWeight) { u[j * nx + i] = su / sw; v[j * nx + i] = sv / sw; }
    }
  }
  return { south: bounds.south, west: bounds.west, step, nx, ny, u, v };
}

/** The wind at a point, blended from the four surrounding grid points; null outside the grid or where it is empty. */
export function sampleWind(grid: WindGrid, lat: number, lon: number): { u: number; v: number } | null {
  const x = (lon - grid.west) / grid.step, y = (lat - grid.south) / grid.step;
  if (!(x >= 0 && y >= 0 && x <= grid.nx - 1 && y <= grid.ny - 1)) return null;
  const i = Math.min(Math.floor(x), grid.nx - 2), j = Math.min(Math.floor(y), grid.ny - 2), fx = x - i, fy = y - j;
  const at = (a: Float32Array) => {
    const p = j * grid.nx + i, a00 = a[p], a10 = a[p + 1], a01 = a[p + grid.nx], a11 = a[p + grid.nx + 1];
    return (a00 * (1 - fx) + a10 * fx) * (1 - fy) + (a01 * (1 - fx) + a11 * fx) * fy;
  };
  const u = at(grid.u), v = at(grid.v);
  return Number.isNaN(u) || Number.isNaN(v) ? null : { u, v };
}

/** Streak styles by wind speed: light, moderate, and strong (drawn in gold). */
export const STRONG_WIND_MPH = 25;
export const FLOW_STYLES = ["rgba(190, 215, 245, 0.55)", "rgba(235, 244, 255, 0.85)", "rgba(255, 209, 102, 0.95)"] as const;
export function flowBand(mph: number): 0 | 1 | 2 {
  return mph >= STRONG_WIND_MPH ? 2 : mph >= 10 ? 1 : 0;
}
