import L from "leaflet";
import type { Front, FrontChart } from "../data/fronts";
import { smoothPath, walkPath, type XY } from "../lib/path";
import { mbToInHg } from "../lib/units";

// Standard surface-chart conventions. Shape carries the meaning as well as color:
// triangles = cold, semicircles = warm, both alternating = stationary or occluded, dashed = trough.
const COLD = "#4d94ff", WARM = "#ff5252", OCCLUDED = "#c07bff", TROUGH = "#d9a04a";
const HALO = "rgba(16, 21, 28, 0.75)";
const SPACING = 30, PIP = 7;

/** Canvas overlay that draws one front chart. Symbols sit on the side the front is moving toward. */
export function createFrontLayer(map: L.Map) {
  const pane = map.createPane("fronts");
  pane.style.zIndex = "460";
  pane.style.pointerEvents = "none";
  const canvas = L.DomUtil.create("canvas", "", pane) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let chart: FrontChart | null = null;
  let visible = false;

  function stroke(path: XY[], color: string, width: number, dash: number[] = [], offset = 0) {
    ctx.beginPath();
    path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineDashOffset = offset;
    ctx.lineJoin = "round"; ctx.lineCap = dash.length ? "butt" : "round";
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** Draw a pip at a station. side = +1 puts it on the left of the direction of travel, -1 on the right. */
  function pip(kind: "triangle" | "semicircle", s: { x: number; y: number; angle: number }, color: string, side: 1 | -1) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.scale(1, -side); // after rotation +x is along the path; canvas -y is then its left
    ctx.beginPath();
    if (kind === "triangle") { ctx.moveTo(-PIP, 0); ctx.lineTo(0, PIP * 1.3); ctx.lineTo(PIP, 0); }
    else ctx.arc(0, 0, PIP * 0.9, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = color; ctx.strokeStyle = HALO; ctx.lineWidth = 1;
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawFront(front: Front, size: L.Point) {
    const pts = front.points.map((p) => { const c = map.latLngToContainerPoint(p); return [c.x, c.y] as XY; });
    const m = 80;
    if (pts.every(([x]) => x < -m) || pts.every(([x]) => x > size.x + m) || pts.every(([, y]) => y < -m) || pts.every(([, y]) => y > size.y + m)) return;
    const path = smoothPath(pts);
    stroke(path, HALO, 6);
    if (front.type === "trough") { stroke(path, TROUGH, 2.5, [9, 7]); return; }
    const stations = walkPath(path, SPACING);
    switch (front.type) {
      case "cold":
        stroke(path, COLD, 2.5);
        stations.forEach((s) => pip("triangle", s, COLD, 1));
        break;
      case "warm":
        stroke(path, WARM, 2.5);
        stations.forEach((s) => pip("semicircle", s, WARM, 1));
        break;
      case "occluded":
        stroke(path, OCCLUDED, 2.5);
        stations.forEach((s, i) => pip(i % 2 ? "semicircle" : "triangle", s, OCCLUDED, 1));
        break;
      case "stationary":
        // Alternating blue and red segments; triangles on one side, semicircles on the other.
        stroke(path, COLD, 2.5);
        stroke(path, WARM, 2.5, [SPACING, SPACING], -SPACING / 2);
        stations.forEach((s, i) => (i % 2 ? pip("semicircle", s, WARM, -1) : pip("triangle", s, COLD, 1)));
        break;
    }
  }

  function drawCenters(size: L.Point) {
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    for (const c of chart!.centers) {
      const p = map.latLngToContainerPoint([c.lat, c.lon]);
      if (p.x < -30 || p.y < -30 || p.x > size.x + 30 || p.y > size.y + 30) continue;
      const color = c.kind === "high" ? COLD : WARM;
      const text = (t: string, font: string, dy: number) => {
        ctx.font = font; ctx.strokeStyle = HALO; ctx.lineWidth = 4; ctx.strokeText(t, p.x, p.y + dy);
        ctx.fillStyle = color; ctx.fillText(t, p.x, p.y + dy);
      };
      text(c.kind === "high" ? "H" : "L", "700 22px system-ui, sans-serif", 8);
      text(mbToInHg(c.mb).toFixed(2), "600 11px system-ui, sans-serif", 22);
    }
  }

  function draw() {
    const size = map.getSize(), dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
      canvas.width = size.x * dpr; canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
    }
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    if (!visible || !chart) return;
    chart.fronts.forEach((f) => drawFront(f, size));
    drawCenters(size);
  }

  map.on("move zoomend resize viewreset", draw);
  // The canvas is not scaled during an animated zoom; hide it until the new view settles.
  map.on("zoomanim", () => { canvas.style.visibility = "hidden"; });
  map.on("zoomend", () => { canvas.style.visibility = ""; });

  return {
    setChart(next: FrontChart | null) { if (next !== chart) { chart = next; draw(); } },
    setVisible(on: boolean) { visible = on; draw(); },
  };
}
