export interface PressureSample { time: Date; inHg: number }

export type TrendLabel = "Rising rapidly" | "Rising slowly" | "Steady" | "Falling slowly" | "Falling rapidly";

export interface PressureTrend {
  delta: number;      // inHg change over the window, rounded to 0.01
  label: TrendLabel;
  spanMin: number;    // actual minutes between the two samples used
}

const MIN = 60_000;

/**
 * Change in pressure over ~3 hours, comparing the newest sample with the one closest to
 * 3 hours earlier (must be within `toleranceMin`, otherwise no trend is reported).
 * Categories follow the common home-barometer convention, per 3 hours:
 * under 0.02 inHg steady, 0.02 to under 0.06 slowly, 0.06 or more rapidly.
 */
export function pressureTrend(samples: PressureSample[], windowMin = 180, toleranceMin = 30): PressureTrend | null {
  if (samples.length < 2) return null;
  const sorted = [...samples].sort((a, b) => b.time.getTime() - a.time.getTime());
  const latest = sorted[0];
  const target = latest.time.getTime() - windowMin * MIN;
  let ref: PressureSample | null = null;
  for (const s of sorted.slice(1)) {
    if (!ref || Math.abs(s.time.getTime() - target) < Math.abs(ref.time.getTime() - target)) ref = s;
  }
  if (!ref || Math.abs(ref.time.getTime() - target) > toleranceMin * MIN) return null;

  const delta = Math.round((latest.inHg - ref.inHg) * 100) / 100;
  const abs = Math.abs(delta);
  const label: TrendLabel =
    abs < 0.02 ? "Steady"
    : delta > 0 ? (abs >= 0.06 ? "Rising rapidly" : "Rising slowly")
    : (abs >= 0.06 ? "Falling rapidly" : "Falling slowly");
  return { delta: delta === 0 ? 0 : delta, label, spanMin: Math.round((latest.time.getTime() - ref.time.getTime()) / MIN) };
}
