import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { displayZone } from "../lib/time";

// Chart chrome: recessive hairlines one step off the surface; text in text inks.
const INK = "#9aa6b2", GRID = "#27303a", AXIS = "#3d4854";

export const axisStyle = {
  stroke: INK, grid: { stroke: GRID, width: 1 }, ticks: { stroke: AXIS, width: 1 }, font: "11px system-ui",
};

/** Options shared by every chart: axis in the display time zone, no built-in legend, a cursor synced by key. */
export function baseOptions(width: number, height: number, syncKey: string): Pick<uPlot.Options, "width" | "height" | "tzDate" | "legend" | "cursor"> {
  return {
    width, height,
    tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), displayZone()),
    legend: { show: false },
    cursor: { y: false, drag: { x: false, y: false }, sync: { key: syncKey }, points: { size: 8 } },
  };
}

/** uPlot follows the mouse; this adds finger dragging. Vertical swipes still scroll the page. */
export function enableTouchCursor(plot: uPlot) {
  const over = plot.over;
  over.style.touchAction = "pan-y";
  const move = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const r = over.getBoundingClientRect();
    // The third argument (publish to the other synced charts) exists at runtime but is missing from the typings.
    (plot.setCursor as (o: { left: number; top: number }, fire?: boolean, pub?: boolean) => void)(
      { left: Math.max(0, Math.min(r.width, e.clientX - r.left)), top: r.height / 2 }, true, true);
  };
  over.addEventListener("pointerdown", move);
  over.addEventListener("pointermove", move);
}

export { uPlot };
