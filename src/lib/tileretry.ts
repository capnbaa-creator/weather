// The map-tile server occasionally fails a tile, and its cache then repeats that failure for five
// minutes. Asking again under a slightly different address gets a fresh attempt.

export const MAX_TILE_RETRIES = 2;

/** The address to try for retry number `attempt` (1, 2, …), replacing any earlier retry marker. */
export function retryUrl(src: string, attempt: number): string {
  const clean = src.replace(/([?&])retry=\d+(&|$)/, (_m, lead: string, tail: string) => (tail ? lead : "")).replace(/[?&]$/, "");
  return `${clean}${clean.includes("?") ? "&" : "?"}retry=${attempt}`;
}

/** How long to wait before retry number `attempt`, in milliseconds. */
export const retryDelayMs = (attempt: number): number => 500 * attempt;
