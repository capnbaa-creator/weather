import { describe, expect, it } from "vitest";
import { parseHrrrInit, parseLatestComposite, pickCompleteRun, tileUrl } from "../src/data/mesonet";
import tms from "./fixtures/tms.json";
import hrrr from "./fixtures/hrrr_refd_0000.json";

describe("parseLatestComposite", () => {
  it("reads the composite's UTC valid time from a saved response", () => {
    expect(parseLatestComposite(tms).toISOString()).toBe("2026-12-24T21:45:00.000Z");
  });
  it("throws when the layer is missing", () => {
    expect(() => parseLatestComposite({ services: [] })).toThrow();
    expect(() => parseLatestComposite({})).toThrow();
  });
});

describe("HRRR run metadata", () => {
  it("reads the run time from a saved response", () => {
    expect(parseHrrrInit(hrrr).toISOString()).toBe("2026-12-25T22:00:00.000Z");
  });
  it("rejects missing, malformed, or zone-less times", () => {
    for (const bad of [{}, { model_init_utc: 5 }, { model_init_utc: "soon" }, { model_init_utc: "2026-12-25T22:00:00" }])
      expect(() => parseHrrrInit(bad)).toThrow();
  });
  it("uses the older run while a new one is still being written", () => {
    const older = new Date("2026-12-25T18:00:00Z"), newer = new Date("2026-12-25T22:00:00Z");
    expect(pickCompleteRun(newer, older)).toBe(older);
    expect(pickCompleteRun(newer, newer)).toBe(newer);
  });
});

it("builds a Leaflet tile template", () => {
  expect(tileUrl("x")).toBe("https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/x/{z}/{x}/{y}.png");
});
