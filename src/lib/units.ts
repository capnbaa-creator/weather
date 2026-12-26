// Mesonet reports wind in knots and pressure as altimeter (inHg) or sea-level (mb).

export function ktToMph(kt: number): number { return kt * 1.150779; }
export function mbToInHg(mb: number): number { return mb * 0.0295300; }

const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** 16-point compass name for a bearing in degrees (the direction wind blows FROM). */
export function compass16(deg: number): string {
  return POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
