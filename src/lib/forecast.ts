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
