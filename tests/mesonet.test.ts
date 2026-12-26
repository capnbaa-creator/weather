import { describe, expect, it } from "vitest";
import { parseLatestComposite, tileUrl } from "../src/data/mesonet";
import fixture from "./fixtures/tms.json";

describe("parseLatestComposite", () => {
  it("reads the composite layer and its UTC valid time from a saved response", () => {
    const f = parseLatestComposite(fixture);
    expect(f.layer).toBe("ridge::USCOMP-N0Q-202612242145");
    expect(f.valid.toISOString()).toBe("2026-12-24T21:45:00.000Z");
  });
  it("throws when the layer is missing", () => {
    expect(() => parseLatestComposite({ services: [] })).toThrow();
    expect(() => parseLatestComposite({})).toThrow();
  });
});

it("builds a Leaflet tile template", () => {
  expect(tileUrl("x")).toBe("https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/x/{z}/{x}/{y}.png");
});
