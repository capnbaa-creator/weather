// Screen-space path helpers for drawing fronts.

export type XY = [number, number];

/** Smooth a polyline with a Catmull-Rom spline that passes through every input point. */
export function smoothPath(points: XY[], samples = 8): XY[] {
  if (points.length < 3) return points.slice();
  const out: XY[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < samples; s++) {
      const t = s / samples, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)) as XY);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export function pathLength(path: XY[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return len;
}

export interface Station { x: number; y: number; angle: number } // angle of travel, radians (screen coords, y down)

/** Evenly spaced positions along a path, centred so the leftover length is split between both ends. */
export function walkPath(path: XY[], spacing: number): Station[] {
  const total = pathLength(path);
  const count = Math.floor(total / spacing);
  if (count < 1 || spacing <= 0) return [];
  const out: Station[] = [];
  let next = (total - (count - 1) * spacing) / 2, walked = 0;
  for (let i = 1; i < path.length && out.length < count; i++) {
    const dx = path[i][0] - path[i - 1][0], dy = path[i][1] - path[i - 1][1], seg = Math.hypot(dx, dy);
    while (seg > 0 && next <= walked + seg && out.length < count) {
      const f = (next - walked) / seg;
      out.push({ x: path[i - 1][0] + dx * f, y: path[i - 1][1] + dy * f, angle: Math.atan2(dy, dx) });
      next += spacing;
    }
    walked += seg;
  }
  return out;
}
