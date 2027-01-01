import { describe, expect, it } from "vitest";
import { inchesToIndex, mmToIndex, PTYPE_KEY, rampColor, TOTAL_TICKS_IN, totalsGradient, totalsPercent } from "../src/lib/precipscale";
import { parseTotalPeriod, totalLayer } from "../src/data/mesonet";
import { assembleTimeline, buildFcstFrames, buildObsFrames, hrrrLayer } from "../src/lib/timeline";

describe("precipitation amount to image index (Mesonet's published rules)", () => {
  it("uses 0.25 mm steps below 25 mm", () => {
    expect(mmToIndex(0)).toBe(0);
    expect(mmToIndex(0.25)).toBe(1);
    expect(mmToIndex(24.75)).toBe(99);
  });
  it("uses 1.25 mm steps from 25 to 125 mm", () => {
    expect(mmToIndex(25)).toBe(100);
    expect(mmToIndex(123.75)).toBe(179);
  });
  it("uses 5 mm steps from 125 to 500 mm, and tops out at 254", () => {
    expect(mmToIndex(125)).toBe(180);
    expect(mmToIndex(495)).toBe(254);
    expect(mmToIndex(500)).toBe(254);
    expect(mmToIndex(2000)).toBe(254);
  });
  it("never goes below zero and always increases with amount", () => {
    expect(mmToIndex(-5)).toBe(0);
    let prev = -1;
    for (let mm = 0; mm <= 500; mm += 0.5) { const i = mmToIndex(mm); expect(i).toBeGreaterThanOrEqual(prev); prev = i; }
  });
  it("converts inches", () => {
    expect(inchesToIndex(1)).toBeCloseTo(100.32, 2);   // 25.4 mm
    expect(inchesToIndex(0.1)).toBeCloseTo(10.16, 2);
    expect(inchesToIndex(5)).toBeCloseTo(180.4, 1);
  });
});

describe("color ramp (ported from Mesonet's source)", () => {
  it("matches colors actually found in the live map tiles", () => {
    // The two most common colors in a fetched 72-hour totals tile were these, for the lightest amounts.
    expect(rampColor(1)).toEqual([0, 6, 255]);
    expect(rampColor(2)).toEqual([0, 12, 255]);
  });
  it("runs blue, cyan, green, yellow, red, magenta as amounts grow", () => {
    expect(rampColor(20)).toEqual([0, 120, 255]);    // blue, about 0.2 in
    expect(rampColor(37)).toEqual([0, 254, 240]);    // cyan, about 0.36 in
    expect(rampColor(77)).toEqual([0, 254, 0]);      // green, about 0.76 in
    expect(rampColor(117)).toEqual([254, 234, 0]);   // yellow, about 1.8 in
    expect(rampColor(156)).toEqual([254, 0, 0]);     // red, about 3.7 in
    expect(rampColor(196)).toEqual([254, 0, 254]);   // magenta, about 8 in
  });
  it("reserves gray for areas outside radar coverage", () => {
    expect(rampColor(255)).toEqual([144, 144, 144]);
  });
  it("stays within valid color values for every index", () => {
    for (let i = 0; i <= 255; i++) for (const v of rampColor(i)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(255); }
  });
});

describe("totals legend", () => {
  it("places tick marks in order inside the bar", () => {
    const pos = TOTAL_TICKS_IN.map(totalsPercent);
    for (let i = 1; i < pos.length; i++) expect(pos[i]).toBeGreaterThan(pos[i - 1]);
    expect(pos[0]).toBeGreaterThan(2);
    expect(pos[pos.length - 1]).toBeLessThan(90);
    expect(totalsPercent(1)).toBeCloseTo(39.5, 1); // 1 inch sits about two-fifths along: fine detail for common amounts
  });
  it("builds a gradient from a trace to the top of the scale", () => {
    const g = totalsGradient();
    expect(g.startsWith("linear-gradient(to right, rgb(0 6 255) 0.4%")).toBe(true);
    expect(g).toContain("rgb(254 0 0)");
    expect(g.endsWith("100.0%)")).toBe(true);
  });
  it("reads the period an image covers, and rejects bad metadata", () => {
    const p = parseTotalPeriod({ meta: { start_valid: "2026-12-31T13:00:00Z", end_valid: "2027-01-01T13:00:00Z", units: "mm" } }); // as served
    expect((p.end.getTime() - p.start.getTime()) / 3_600_000).toBe(24);
    for (const bad of [null, {}, { meta: { start_valid: "x", end_valid: "y" } }, { meta: { start_valid: "2027-01-01T13:00:00Z", end_valid: "2026-12-31T13:00:00Z" } }])
      expect(() => parseTotalPeriod(bad)).toThrow();
  });
  it("names the tile layer for each period", () => {
    expect([1, 24, 72].map((h) => totalLayer(h as 1 | 24 | 72))).toEqual(["mrms::p1h-0", "mrms::p24h-0", "mrms::p72h-0"]);
  });
});

describe("forecast radar by precipitation type", () => {
  const obs = new Date("2027-01-01T13:40:00Z"), init = new Date("2027-01-01T10:00:00Z");
  it("names the by-type layer like the plain one, with a different product code", () => {
    expect(hrrrLayer(init, 600)).toBe("hrrr::REFD-F0600-202701011000");
    expect(hrrrLayer(init, 600, "REFP")).toBe("hrrr::REFP-F0600-202701011000");
  });
  it("switches only the forecast frames; observed radar is unchanged", () => {
    const plain = assembleTimeline(buildObsFrames(obs), init, true), typed = assembleTimeline(buildObsFrames(obs), init, true, "REFP");
    expect(typed).toHaveLength(plain.length);
    typed.forEach((f, i) => {
      expect(f.valid.getTime()).toBe(plain[i].valid.getTime());
      if (f.kind === "obs") expect(f.layer).toBe(plain[i].layer);
      else expect(f.layer).toBe(plain[i].layer.replace("REFD", "REFP"));
    });
    expect(buildFcstFrames(obs, init, "REFP").every((f) => f.layer.startsWith("hrrr::REFP-"))).toBe(true);
  });
  it("has a key entry for each of the four types the model distinguishes", () => {
    expect(PTYPE_KEY.map((k) => k.label)).toEqual(["Rain", "Snow", "Freezing rain", "Sleet"]);
    for (const k of PTYPE_KEY) for (const c of k.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});
