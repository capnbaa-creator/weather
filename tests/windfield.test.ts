import { describe, expect, it } from "vitest";
import { buildWindGrid, flowBand, sampleWind, windComponents, type WindStation } from "../src/lib/windfield";
import { parseWindReports } from "../src/data/windfield";
import { flowPx } from "../src/map/flowspeed";
import sample from "./fixtures/iem_currents_us_sample.json";

const NOW = new Date("2027-01-02T16:38:00Z"); // when the sample was fetched
const BOX = { south: 34, north: 36, west: -91, east: -89 };

describe("windComponents", () => {
  it("turns a direction the wind blows FROM into motion toward the opposite side", () => {
    const north = windComponents(10, 0), west = windComponents(10, 270), south = windComponents(10, 180), east = windComponents(10, 90);
    expect(north.u).toBeCloseTo(0, 6); expect(north.v).toBeCloseTo(-10, 6);   // a north wind moves air southward
    expect(west.u).toBeCloseTo(10, 6); expect(west.v).toBeCloseTo(0, 6);      // a west wind moves air eastward
    expect(south.v).toBeCloseTo(10, 6);
    expect(east.u).toBeCloseTo(-10, 6);
  });
  it("keeps the speed", () => {
    for (const d of [0, 37, 145, 260, 359]) { const c = windComponents(17, d); expect(Math.hypot(c.u, c.v)).toBeCloseTo(17, 6); }
  });
});

describe("buildWindGrid and sampleWind", () => {
  const one: WindStation[] = [{ lat: 35, lon: -90, u: 8, v: -3 }];
  it("spreads a lone report over its surroundings unchanged", () => {
    const g = buildWindGrid(one, BOX);
    const w = sampleWind(g, 35.3, -89.7)!;
    expect(w.u).toBeCloseTo(8, 4); expect(w.v).toBeCloseTo(-3, 4);
  });
  it("leaves points far from any airport empty", () => {
    const g = buildWindGrid(one, { south: 30, north: 40, west: -95, east: -85 });
    expect(sampleWind(g, 35, -90)).not.toBeNull();
    expect(sampleWind(g, 35, -92.5)).toBeNull();   // about 230 km west
    expect(sampleWind(g, 38.5, -90)).toBeNull();   // about 390 km north
  });
  it("blends two reports by distance: each dominates near itself, and they meet in the middle", () => {
    const two: WindStation[] = [{ lat: 35, lon: -91, u: 10, v: 0 }, { lat: 35, lon: -89, u: 0, v: 10 }];
    const g = buildWindGrid(two, { south: 34, north: 36, west: -92, east: -88 });
    const nearA = sampleWind(g, 35, -91)!, nearB = sampleWind(g, 35, -89)!, mid = sampleWind(g, 35, -90)!;
    expect(nearA.u).toBeGreaterThan(9); expect(nearA.v).toBeLessThan(1);
    expect(nearB.v).toBeGreaterThan(9); expect(nearB.u).toBeLessThan(1);
    expect(mid.u).toBeCloseTo(5, 1); expect(mid.v).toBeCloseTo(5, 1);
  });
  it("lets opposing winds cancel where they meet, as along a boundary", () => {
    const opposed: WindStation[] = [{ lat: 35, lon: -90.5, u: 12, v: 0 }, { lat: 35, lon: -89.5, u: -12, v: 0 }];
    const mid = sampleWind(buildWindGrid(opposed, BOX), 35, -90)!;
    expect(Math.abs(mid.u)).toBeLessThan(0.01);
  });
  it("never produces a wind stronger than the strongest report", () => {
    const st: WindStation[] = [{ lat: 34.5, lon: -90.4, u: 20, v: 5 }, { lat: 35.4, lon: -89.6, u: -3, v: 14 }, { lat: 35.1, lon: -90.1, u: 6, v: -9 }];
    const g = buildWindGrid(st, BOX);
    const max = Math.max(...st.map((s) => Math.hypot(s.u, s.v)));
    for (let i = 0; i < g.u.length; i++) if (!Number.isNaN(g.u[i])) expect(Math.hypot(g.u[i], g.v[i])).toBeLessThanOrEqual(max + 1e-3);
  });
  it("returns nothing outside the grid, and handles its edges", () => {
    const g = buildWindGrid(one, BOX);
    expect(sampleWind(g, 33.9, -90)).toBeNull();
    expect(sampleWind(g, 35, -88.9)).toBeNull();
    expect(sampleWind(g, 35, -89)).not.toBeNull();  // on the east edge, about 90 km from the report
    expect(sampleWind(g, 34, -90)).not.toBeNull();  // on the south edge, about 110 km away
    expect(sampleWind(g, 36, -89)).toBeNull();      // the corner is about 145 km away: beyond reach
  });
  it("is empty with no reports", () => {
    expect(sampleWind(buildWindGrid([], BOX), 35, -90)).toBeNull();
  });
});

describe("parseWindReports (saved sample of the national response)", () => {
  const all = (sample as { data: any[] }).data;
  const r = parseWindReports(sample, NOW);
  it("keeps fresh reports and drops stale ones", () => {
    const stale = all.filter((x) => NOW.getTime() - Date.parse(x.utc_valid) > 90 * 60_000);
    expect(stale.length).toBeGreaterThan(0);
    expect(r.stations.length).toBeGreaterThan(40);
    expect(r.stations.length).toBeLessThan(all.length);
    const staleSpots = new Set(stale.map((x) => `${x.lat},${x.lon}`));
    expect(r.stations.some((s) => staleSpots.has(`${s.lat},${s.lon}`))).toBe(false);
  });
  it("reads Memphis correctly: knots to mph, and direction to motion", () => {
    const row = all.find((x) => x.station === "MEM"), got = r.stations.find((s) => s.lat === row.lat && s.lon === row.lon)!;
    expect(Math.hypot(got.u, got.v)).toBeCloseTo(row.sknt * 1.150779, 3);
    const want = windComponents(row.sknt * 1.150779, row.drct);
    expect(got.u).toBeCloseTo(want.u, 6); expect(got.v).toBeCloseTo(want.v, 6);
  });
  it("counts a calm report as zero wind and skips a report with speed but no direction", () => {
    const calm = all.find((x) => x.sknt === 0 && NOW.getTime() - Date.parse(x.utc_valid) < 90 * 60_000);
    const got = r.stations.find((s) => s.lat === calm.lat && s.lon === calm.lon)!;
    expect(got.u).toBe(0); expect(got.v).toBe(0);
    const noDir = all.find((x) => x.sknt > 0 && x.drct === null && NOW.getTime() - Date.parse(x.utc_valid) < 90 * 60_000);
    if (noDir) expect(r.stations.some((s) => s.lat === noDir.lat && s.lon === noDir.lon)).toBe(false);
  });
  it("reports the newest observation time, never later than the fetch", () => {
    expect(r.newest!.getTime()).toBeLessThanOrEqual(NOW.getTime() + 10 * 60_000);
    expect(NOW.getTime() - r.newest!.getTime()).toBeLessThan(30 * 60_000);
  });
  it("ignores malformed rows and an empty or missing list", () => {
    const bad = { data: [null, {}, { utc_valid: "x", lat: 1, lon: 1, sknt: 5, drct: 10 }, { utc_valid: NOW.toISOString(), lat: "35", lon: -90, sknt: 5, drct: 10 }, { utc_valid: NOW.toISOString(), lat: 35, lon: -90, sknt: -1, drct: 10 }] };
    expect(parseWindReports(bad, NOW).stations).toEqual([]);
    expect(parseWindReports({}, NOW).stations).toEqual([]);
    expect(parseWindReports(null, NOW).newest).toBeNull();
  });
  it("makes a usable field around Memphis from the sample", () => {
    const g = buildWindGrid(r.stations, { south: 33, north: 37.5, west: -93, east: -87 });
    const w = sampleWind(g, 35.07, -90.03)!;
    expect(w).not.toBeNull();
    expect(Math.hypot(w.u, w.v)).toBeLessThan(40);
  });
});

describe("flowBand", () => {
  it("separates light, moderate, and strong wind", () => {
    expect([0, 9.9, 10, 24.9, 25, 60].map(flowBand)).toEqual([0, 0, 1, 1, 2, 2]);
  });
});

describe("flowPx (how fast a streak moves on screen)", () => {
  it("is still for calm air and always faster for stronger wind", () => {
    expect(flowPx(0)).toBe(0);
    let prev = 0;
    for (let mph = 1; mph <= 80; mph++) { const v = flowPx(mph); expect(v).toBeGreaterThan(prev); prev = v; }
  });
  it("keeps a light breeze visibly moving and a gale on the screen", () => {
    expect(flowPx(3) * 30).toBeGreaterThan(8);    // more than 8 px a second at 3 mph
    expect(flowPx(60) * 30).toBeLessThan(90);     // under 90 px a second at 60 mph
  });
});
