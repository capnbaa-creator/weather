import type L from "leaflet";
import { MAX_TILE_RETRIES, retryDelayMs, retryUrl } from "../lib/tileretry";

/** Re-request tiles that fail to load, a couple of times, so a server hiccup does not leave a hole in the map. */
export function retryFailedTiles<T extends L.TileLayer>(layer: T): T {
  layer.on("tileerror", (e: L.TileErrorEvent) => {
    const img = e.tile as HTMLImageElement;
    const attempt = Number(img.dataset.retry ?? 0) + 1;
    if (attempt > MAX_TILE_RETRIES) return;
    img.dataset.retry = String(attempt);
    window.setTimeout(() => { if (img.isConnected) img.src = retryUrl(img.src, attempt); }, retryDelayMs(attempt));
  });
  return layer;
}
