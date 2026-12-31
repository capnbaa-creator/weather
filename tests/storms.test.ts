import { describe, expect, it } from "vitest";
import { cellLevel, coneHalfWidthKm, destination, motionText, parseCells, parseReports, projectCell, trackCone, type StormCell } from "../src/data/storms";
import { readSavedLayers } from "../src/ui/layers";
import cells from "./fixtures/iem_storm_cells.json";
import reports from "./fixtures/iem_storm_reports.json";

const NOW = new Date("2026-12-31T14:47:00Z"); // when the saved feeds were fetched
const cell = (extra: Partial<StormCell> = {}): StormCell => ({
  id: "NQA-A1", radar: "NQA", lat: 35, lon: -90, time: NOW, maxDbz: 45, vil: 10, poh: 0, posh: 0, hailIn: 0,
  mesoRank: null, tvs: false, towardDeg: 45, speedMph: 30, rangeNm: 40, ...extra,
});
const feature = (props: object, lon = -90, lat = 35) => ({ geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { nexrad: "NQA", storm_id: "A1", tvs: "NONE", meso: "NONE", posh: 0, poh: 0, max_size: 0, vil: 5, max_dbz: 45, drct: 225, sknt: 20, range: 30, valid: "2026-12-31T14:45:00Z", ...props } });

describe("storm cells (saved feed)", () => {
  const c = parseCells(cells, NOW, true);
  it("reads cells with position, time, and intensity", () => {
    expect(c.length).toBeGreaterThan(15);
    expect(c.length).toBeLessThanOrEqual(26);
    for (const x of c) {
      expect(Math.abs(x.lat)).toBeLessThanOrEqual(90);
      expect(x.lon).toBeLessThan(-60);
      expect(NOW.getTime() - x.time.getTime()).toBeLessThanOrEqual(20 * 60_000);
    }
    expect(c.some((x) => (x.maxDbz ?? 0) >= 50)).toBe(true);
  });
  it("turns the feed's from-direction into a direction of travel", () => {
    // In the saved scan the California cells report 200-260 degrees and were measured moving northeast.
    const moving = c.filter((x) => (x.radar === "MUX" || x.radar === "SOX") && (x.speedMph ?? 0) > 15);
    expect(moving.length).toBeGreaterThan(3);
    const northeast = moving.filter((x) => x.towardDeg! >= 0 && x.towardDeg! < 100);
    expect(northeast.length / moving.length).toBeGreaterThan(0.8); // a few cells in any scan move against the flow
  });
  it("converts speed from knots to mph", () => {
    expect(parseCells({ features: [feature({ sknt: 20 })] }, NOW, true)[0].speedMph).toBeCloseTo(23.0, 1);
  });
});

describe("parseCells rules", () => {
  it("handles both direction conventions and wraps at north", () => {
    expect(parseCells({ features: [feature({ drct: 225 })] }, NOW, true)[0].towardDeg).toBe(45);
    expect(parseCells({ features: [feature({ drct: 225 })] }, NOW, false)[0].towardDeg).toBe(225);
    expect(parseCells({ features: [feature({ drct: 180 })] }, NOW, true)[0].towardDeg).toBe(0);
  });
  it("drops detections older than 20 minutes", () => {
    expect(parseCells({ features: [feature({ valid: "2026-12-31T14:20:00Z" })] }, NOW, true)).toEqual([]);
    expect(parseCells({ features: [feature({ valid: "2026-12-31T14:28:00Z" })] }, NOW, true)).toHaveLength(1);
  });
  it("keeps one detection when two radars see the same storm, preferring the closer radar", () => {
    const out = parseCells({ features: [feature({ nexrad: "LZK", range: 120 }, -90.02, 35.01), feature({ nexrad: "NQA", range: 25 })] }, NOW, true);
    expect(out.map((x) => x.radar)).toEqual(["NQA"]);
  });
  it("keeps separate storms, and separate cells from the same radar even when close", () => {
    expect(parseCells({ features: [feature({ nexrad: "LZK" }, -91, 35), feature({})] }, NOW, true)).toHaveLength(2);
    expect(parseCells({ features: [feature({ storm_id: "B2" }, -90.02, 35.01), feature({})] }, NOW, true)).toHaveLength(2);
  });
  it("reads rotation and vortex flags", () => {
    const [c] = parseCells({ features: [feature({ meso: "7", tvs: "TVS" })] }, NOW, true);
    expect([c.mesoRank, c.tvs]).toEqual([7, true]);
    expect(parseCells({ features: [feature({})] }, NOW, true)[0].mesoRank).toBeNull();
  });
  it("skips malformed entries and throws on a response without a feature list", () => {
    expect(parseCells({ features: [null, { properties: {} }, feature({ valid: "garbage" }), { geometry: { coordinates: ["x", 1] }, properties: { valid: "2026-12-31T14:45:00Z" } }] }, NOW, true)).toEqual([]);
    expect(() => parseCells({}, NOW, true)).toThrow();
  });
});

describe("cellLevel", () => {
  it("ranks a vortex signature above rotation, hail, and strength", () => {
    expect(cellLevel(cell({ tvs: true, mesoRank: 9, posh: 90, maxDbz: 65 }))).toBe("tornado");
    expect(cellLevel(cell({ mesoRank: 5, posh: 90, maxDbz: 60 }))).toBe("rotation");
    expect(cellLevel(cell({ posh: 50 }))).toBe("hail");
    expect(cellLevel(cell({ hailIn: 1 }))).toBe("hail");
    expect(cellLevel(cell({ maxDbz: 50 }))).toBe("strong");
    expect(cellLevel(cell({ maxDbz: 49 }))).toBe("weak");
  });
  it("does not raise a weak echo's level on a rotation flag alone", () => {
    expect(cellLevel(cell({ mesoRank: 5, maxDbz: 44 }))).toBe("weak");
    expect(cellLevel(cell({ mesoRank: 5, maxDbz: 45 }))).toBe("rotation");
    expect(cellLevel(cell({ tvs: true, maxDbz: 35 }))).toBe("weak");
    expect(cellLevel(cell({ tvs: true, maxDbz: 40 }))).toBe("tornado");
    expect(cellLevel(cell({ tvs: true, maxDbz: null }))).toBe("weak");
  });
  it("does not treat weak shear (rank below 5) as rotation", () => {
    expect(cellLevel(cell({ mesoRank: 4 }))).toBe("weak");
    expect(cellLevel(cell({ mesoRank: 4, maxDbz: 55 }))).toBe("strong");
  });
});

describe("projected tracks", () => {
  it("moves a cell the right distance in the right direction", () => {
    const [lat, lon] = projectCell(cell({ towardDeg: 0, speedMph: 60 }), 60)!; // 60 miles due north
    expect(lat - 35).toBeCloseTo(0.868, 2);
    expect(lon).toBeCloseTo(-90, 3);
    const east = projectCell(cell({ towardDeg: 90, speedMph: 60 }), 30)!;       // 30 miles due east
    expect(east[0]).toBeCloseTo(35, 1);
    expect(east[1] + 90).toBeCloseTo(0.53, 2);
  });
  it("scales with time", () => {
    const a = projectCell(cell({ towardDeg: 0 }), 15)!, b = projectCell(cell({ towardDeg: 0 }), 60)!;
    expect((b[0] - 35) / (a[0] - 35)).toBeCloseTo(4, 2);
  });
  it("gives no track for a stationary cell or unknown motion", () => {
    expect(projectCell(cell({ speedMph: 2 }), 60)).toBeNull();
    expect(projectCell(cell({ towardDeg: null }), 60)).toBeNull();
    expect(projectCell(cell({ speedMph: null }), 60)).toBeNull();
  });
  it("handles crossing the antimeridian and the poles without invalid coordinates", () => {
    const [, lon] = destination(0, 179.9, 90, 100);
    expect(lon).toBeLessThan(-179);
    const [lat] = destination(89.9, 0, 0, 100);
    expect(lat).toBeLessThanOrEqual(90);
  });
  it("describes motion in words", () => {
    expect(motionText(cell({ towardDeg: 45, speedMph: 33.4 }))).toBe("NE at 33 mph");
    expect(motionText(cell({ speedMph: 1 }))).toBe("nearly stationary");
    expect(motionText(cell({ towardDeg: null }))).toBe("not reported");
  });
});

describe("storm reports (saved feed)", () => {
  const r = parseReports(reports, NOW);
  it("reads each report newest first", () => {
    expect(r).toHaveLength(8);
    for (let i = 1; i < r.length; i++) expect(r[i].time <= r[i - 1].time).toBe(true);
    expect(r[0]).toMatchObject({ type: "E", label: "FLOOD" });
    expect(r[0].place.startsWith("2 W Piedmont")).toBe(true);
    expect(r[0].place.endsWith(", CA")).toBe(true);
    expect(r.find((x) => x.type === "N")).toMatchObject({ label: "NON-TSTM WND GST", magnitude: "53 mph" });
  });
  it("formats magnitudes with units, and leaves them blank when absent or zero", () => {
    const by = (t: string) => r.find((x) => x.type === t)!;
    expect(by("S").magnitude).toBe("7.5 inch");
    expect(by("H").magnitude).toBe("0.25 inch");
    expect(by("E").magnitude).toBe("");
    expect(by("5").magnitude).toBe("");
  });
  it("drops reports older than the window and skips malformed entries", () => {
    expect(parseReports(reports, NOW, 6).every((x) => NOW.getTime() - x.time.getTime() <= 6 * 3_600_000)).toBe(true);
    expect(parseReports(reports, NOW, 6).length).toBeLessThan(8);
    expect(parseReports({ features: [null, { properties: { typetext: "HAIL" } }, { properties: { lat: 1, lon: 2, valid: "2026-12-31T14:00:00Z" } }] }, NOW)).toEqual([]);
    expect(() => parseReports(null, NOW)).toThrow();
  });
});

describe("projected path cone", () => {
  const km = (a: [number, number], b: [number, number]) =>
    Math.hypot((a[1] - b[1]) * 111.32 * Math.cos((a[0] * Math.PI) / 180), (a[0] - b[0]) * 110.57);
  const north = cell({ towardDeg: 0, speedMph: 40 }); // 64.4 km in an hour
  const cone = trackCone(north)!;
  it("has an edge for the cell now and for 15, 30, 45, and 60 minutes", () => {
    expect(cone.map((e) => e.minutes)).toEqual([0, 15, 30, 45, 60]);
  });
  it("is 10 km wide at the cell and widens by 10 km every 15 minutes, to 50 km at an hour", () => {
    expect([0, 15, 30, 45, 60].map(coneHalfWidthKm)).toEqual([5, 10, 15, 20, 25]);
    const widths = cone.map((e) => km(e.left, e.right));
    [10, 20, 30, 40, 50].forEach((w, i) => expect(widths[i]).toBeCloseTo(w, 0));
  });
  it("matches the NWS default warning polygon's end width at 30 minutes", () => {
    expect(coneHalfWidthKm(30)).toBe(15); // WarnGen: 15 km either side of the projected end point
  });
  it("is at least as wide as the tracking algorithm's published mean position error at every time", () => {
    const meanErrorKm: Record<number, number> = { 15: 5.0, 30: 9.9, 45: 15.2, 60: 22.8 }; // Johnson et al. 1998, Table 6
    for (const [min, err] of Object.entries(meanErrorKm)) expect(coneHalfWidthKm(Number(min))).toBeGreaterThanOrEqual(err);
  });
  it("has the same width for slow and fast storms: uncertainty grows with time, not distance", () => {
    const slow = trackCone(cell({ towardDeg: 0, speedMph: 10 }))!, fast = trackCone(cell({ towardDeg: 0, speedMph: 60 }))!;
    for (let i = 0; i < slow.length; i++) expect(km(slow[i].left, slow[i].right)).toBeCloseTo(km(fast[i].left, fast[i].right), 0);
  });
  it("is centred on the straight-line projection at every time", () => {
    for (const e of cone) {
      const mid: [number, number] = [(e.left[0] + e.right[0]) / 2, (e.left[1] + e.right[1]) / 2];
      const centre = e.minutes === 0 ? [north.lat, north.lon] as [number, number] : projectCell(north, e.minutes)!;
      expect(km(mid, centre)).toBeLessThan(0.2);
    }
  });
  it("puts the left edge on the left of the direction of travel", () => {
    expect(cone[4].left[1]).toBeLessThan(cone[4].right[1]);             // heading north: left is west
    const east = trackCone(cell({ towardDeg: 90, speedMph: 40 }))!;
    expect(east[4].left[0]).toBeGreaterThan(east[4].right[0]);           // heading east: left is north
  });
  it("is longer for a faster cell and absent for a stationary one", () => {
    const fast = trackCone(cell({ towardDeg: 0, speedMph: 60 }))!;
    expect(fast[4].left[0]).toBeGreaterThan(cone[4].left[0]);
    expect(trackCone(cell({ speedMph: 2 }))).toBeNull();
    expect(trackCone(cell({ towardDeg: null }))).toBeNull();
  });
});

describe("saved layer choices", () => {
  it("uses the current version's choices as they are", () => {
    expect(readSavedLayers('{"warnings":true,"fronts":true}', '{"warnings":false}')).toEqual({ warnings: true, fronts: true });
  });
  it("carries the previous version's choices over, with alert areas turned off", () => {
    expect(readSavedLayers(null, '{"radar":true,"fronts":true,"warnings":true,"wind":false}')).toEqual({ radar: true, fronts: true, warnings: false, wind: false });
  });
  it("falls back to defaults when nothing usable is stored", () => {
    for (const raw of [null, "", "not json", "[]", "5"]) expect(readSavedLayers(raw, raw)).toEqual({});
  });
});
