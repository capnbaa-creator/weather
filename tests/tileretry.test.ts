import { describe, expect, it } from "vitest";
import { MAX_TILE_RETRIES, retryDelayMs, retryUrl } from "../src/lib/tileretry";

const TILE = "https://iem.weather.im/cache/tile.py/1.0.0/hrrr::REFP-F0615-202701011100/5/8/12.png";

describe("tile retry address", () => {
  it("adds a retry marker to a plain address", () => {
    expect(retryUrl(TILE, 1)).toBe(`${TILE}?retry=1`);
  });
  it("keeps an existing query, such as the satellite image stamp", () => {
    expect(retryUrl(`${TILE}?t=2027-01-01T13%3A31%3A18.000Z`, 1)).toBe(`${TILE}?t=2027-01-01T13%3A31%3A18.000Z&retry=1`);
  });
  it("replaces the marker on a second retry instead of stacking them", () => {
    expect(retryUrl(retryUrl(TILE, 1), 2)).toBe(`${TILE}?retry=2`);
    expect(retryUrl(retryUrl(`${TILE}?t=5`, 1), 2)).toBe(`${TILE}?t=5&retry=2`);
    expect(retryUrl(`${TILE}?retry=1&t=5`, 2)).toBe(`${TILE}?t=5&retry=2`);
  });
  it("gives each retry a different address, so a cached failure is not served again", () => {
    const seen = new Set([TILE]);
    for (let n = 1; n <= MAX_TILE_RETRIES; n++) { const u = retryUrl(TILE, n); expect(seen.has(u)).toBe(false); seen.add(u); }
  });
  it("retries a limited number of times, waiting longer each time", () => {
    expect(MAX_TILE_RETRIES).toBe(2);
    expect(retryDelayMs(2)).toBeGreaterThan(retryDelayMs(1));
  });
});
