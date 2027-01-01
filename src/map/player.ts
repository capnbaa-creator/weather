import L from "leaflet";
import { tileUrl } from "../data/mesonet";
import type { Frame } from "../lib/timeline";
import { retryFailedTiles } from "./tileretry";

const OPACITY = 0.75;
/** A single radar's layer, as opposed to the national composite or the model. */
const isSiteLayer = (name: string) => name.startsWith("ridge::") && !name.startsWith("ridge::USCOMP");

/**
 * Shows one timeline frame at a time. Only the current frame and its neighbours are kept
 * on the map (invisible, preloading) so panning does not reload dozens of layers.
 */
export function createRadarPlayer(map: L.Map) {
  const layers = new Map<string, L.TileLayer>();
  let visible: L.TileLayer | null = null;
  let pending: L.TileLayer | null = null;

  function ensure(name: string): L.TileLayer {
    let layer = layers.get(name);
    if (!layer) {
      layer = retryFailedTiles(L.tileLayer(tileUrl(name), {
        // The national mosaic and the model are coarse; a single radar's own data is worth drawing two levels finer.
        opacity: 0, maxNativeZoom: isSiteLayer(name) ? 12 : 10, zIndex: 5, // above the base map and satellite imagery
        attribution: "Radar &amp; HRRR: Iowa Environmental Mesonet / NWS",
      })).addTo(map);
      layers.set(name, layer);
    }
    return layer;
  }

  let enabled = true;
  let last: { frames: Frame[]; index: number } | null = null;

  function show(frames: Frame[], index: number) {
    last = { frames, index };
    if (!enabled || !frames.length) return;
    const n = frames.length;
    const want = new Set([index - 1, index, index + 1, index + 2].map((k) => frames[((k % n) + n) % n].layer));
    for (const [name, layer] of layers) {
      if (!want.has(name) && layer !== visible) { layer.remove(); layers.delete(name); }
    }
    for (const name of want) ensure(name);

    const target = layers.get(frames[index].layer)!;
    pending = target;
    // Keep the previous frame on screen until the new one has drawn, to avoid a blank flash.
    const swap = () => {
      if (pending !== target) return;
      if (visible && visible !== target) visible.setOpacity(0);
      target.setOpacity(OPACITY);
      visible = target;
    };
    if (target.isLoading()) target.once("load", swap); else swap();
  }

  /** True once a frame's tiles have finished loading (used to pace playback). */
  function ready(frame: Frame): boolean {
    if (!enabled) return true;
    const layer = layers.get(frame.layer);
    return !!layer && !layer.isLoading();
  }

  /** Turn the radar layer on or off. While off, nothing is loaded. */
  function setEnabled(on: boolean) {
    enabled = on;
    if (on) { if (last) show(last.frames, last.index); return; }
    for (const layer of layers.values()) layer.remove();
    layers.clear();
    visible = pending = null;
  }

  return { show, ready, setEnabled };
}
