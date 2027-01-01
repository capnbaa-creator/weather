/** Which key is in view: the one whose left edge is nearest the scroll position. */
export function keyIndex(scrollLeft: number, offsets: number[]): number {
  let best = 0;
  for (let i = 1; i < offsets.length; i++) if (Math.abs(offsets[i] - scrollLeft) < Math.abs(offsets[best] - scrollLeft)) best = i;
  return best;
}
