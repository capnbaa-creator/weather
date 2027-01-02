import L from "leaflet";
import { FLOW_STYLES, flowBand, sampleWind, type WindGrid } from "../lib/windfield";
import { flowPx } from "./flowspeed";

const CELL = 16;            // screen pixels between wind samples
const FRAME_MS = 33;        // about 30 frames a second
const MAX_AGE = 90;         // frames before a streak starts again somewhere else
const FADE = 0.1;           // how much of the old trail is erased each frame

/** Animated streaks that follow the wind. Pauses whenever it cannot be seen. */
export function createWindFlowLayer(map: L.Map) {
  const pane = map.createPane("windflow");
  pane.style.zIndex = "430"; // above the radar, below roads, labels and markers
  pane.style.pointerEvents = "none";
  const canvas = L.DomUtil.create("canvas", "", pane) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  let grid: WindGrid | null = null;
  let visible = false, moving = false;
  let raf = 0, last = 0;
  // Wind sampled on a coarse screen grid; NaN where there is none.
  let cols = 0, rows = 0, fx = new Float32Array(0), fy = new Float32Array(0);
  let n = 0, px = new Float32Array(0), py = new Float32Array(0), age = new Uint16Array(0);
  let w = 0, h = 0;

  function layout() {
    const size = map.getSize(), dpr = window.devicePixelRatio || 1;
    w = size.x; h = size.y;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    }
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!grid) return;
    cols = Math.ceil(w / CELL) + 1; rows = Math.ceil(h / CELL) + 1;
    fx = new Float32Array(cols * rows); fy = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const ll = map.containerPointToLatLng([i * CELL, j * CELL]);
      const wind = sampleWind(grid, ll.lat, ll.lng);
      // Stored as the wind itself (mph, screen y downward); converted to screen travel when a streak moves.
      fx[j * cols + i] = wind ? wind.u : NaN;
      fy[j * cols + i] = wind ? -wind.v : NaN;
    }
    n = Math.min(900, Math.round((w * h) / 430));
    px = new Float32Array(n); py = new Float32Array(n); age = new Uint16Array(n);
    for (let k = 0; k < n; k++) spawn(k, true);
  }

  function spawn(k: number, anyAge = false) {
    px[k] = Math.random() * w; py[k] = Math.random() * h;
    age[k] = anyAge ? Math.floor(Math.random() * MAX_AGE) : 0;
  }

  /** Wind at a screen position, blended from the four surrounding samples. Returns false where there is none. */
  const sample = { dx: 0, dy: 0 };
  function windAt(x: number, y: number): boolean {
    const gx = x / CELL, gy = y / CELL, i = Math.floor(gx), j = Math.floor(gy);
    if (i < 0 || j < 0 || i >= cols - 1 || j >= rows - 1) return false;
    const p = j * cols + i, tx = gx - i, ty = gy - j;
    const dx = (fx[p] * (1 - tx) + fx[p + 1] * tx) * (1 - ty) + (fx[p + cols] * (1 - tx) + fx[p + cols + 1] * tx) * ty;
    if (Number.isNaN(dx)) return false;
    sample.dx = dx;
    sample.dy = (fy[p] * (1 - tx) + fy[p + 1] * tx) * (1 - ty) + (fy[p + cols] * (1 - tx) + fy[p + cols + 1] * tx) * ty;
    return true;
  }

  function step(fade: boolean) {
    if (fade) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0, 0, 0, ${FADE})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
    }
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    for (let k = 0; k < n; k++) {
      if (age[k] >= MAX_AGE || !windAt(px[k], py[k])) { spawn(k); continue; }
      const mph = Math.hypot(sample.dx, sample.dy), scale = mph > 0 ? flowPx(mph) / mph : 0;
      const x = px[k] + sample.dx * scale, y = py[k] + sample.dy * scale;
      const band = flowBand(mph);
      paths[band].moveTo(px[k], py[k]);
      paths[band].lineTo(x, y);
      px[k] = x; py[k] = y; age[k]++;
      if (x < 0 || y < 0 || x > w || y > h) spawn(k);
    }
    ctx.lineWidth = 1.3; ctx.lineCap = "round";
    paths.forEach((p, b) => { ctx.strokeStyle = FLOW_STYLES[b]; ctx.stroke(p); });
  }

  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    if (t - last < FRAME_MS) return;
    last = t;
    step(true);
  }

  /** Run only while there is something to see: the layer is on, has data, and nothing hides or moves the map. */
  function sync() {
    const show = visible && !!grid && !moving;
    canvas.style.visibility = show ? "" : "hidden";
    const run = show && !still && !document.hidden && !document.body.classList.contains("sheet-open");
    if (run && !raf) raf = requestAnimationFrame(frame);
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  function redraw() {
    if (!visible || !grid) { ctx.clearRect(0, 0, w, h); sync(); return; }
    layout();
    // With reduced motion requested, draw one still picture of the flow instead of animating.
    if (still) for (let i = 0; i < 45; i++) step(false);
    sync();
  }

  map.on("movestart zoomstart", () => { moving = true; sync(); });
  map.on("moveend zoomend", () => { moving = false; redraw(); });
  map.on("resize viewreset", redraw);
  document.addEventListener("visibilitychange", sync);
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] }); // a sheet opened or closed

  return {
    setGrid(next: WindGrid | null) { grid = next; redraw(); },
    setVisible(on: boolean) { visible = on; redraw(); },
    isOn: () => visible,
    /** For checks: whether the animation loop is currently running. */
    isRunning: () => raf !== 0,
  };
}
