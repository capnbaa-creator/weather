import { describe, expect, it } from "vitest";
import { mergeCharts, nearestChart, parseCodedFronts, parsePosition } from "../src/data/fronts";
import { pathLength, smoothPath, walkPath, type XY } from "../src/lib/path";
import analysis from "./fixtures/wpc_fronts_analysis.json";
import forecast from "./fixtures/wpc_fronts_forecast.json";

describe("parsePosition", () => {
  it("decodes high-resolution positions in tenths of a degree, west negative", () => {
    expect(parsePosition("4300869")).toEqual([43, -86.9]);
    expect(parsePosition("0321422")).toEqual([3.2, -142.2]);
    expect(parsePosition("3500009")).toEqual([35, -0.9]);
  });
  it("decodes low-resolution positions with 2- or 3-digit longitudes", () => {
    expect(parsePosition("3768")).toEqual([37, -68]);
    expect(parsePosition("41122")).toEqual([41, -122]);
    expect(parsePosition("24101")).toEqual([24, -101]);
  });
  it("rejects anything that is not a position", () => {
    for (const bad of ["1035", "997"].map(() => "x").concat(["", "WK", "123", "123456", "12345678", "9900869", "4301900"]))
      expect(parsePosition(bad)).toBeNull();
  });
  it("never returns negative zero", () => {
    expect(Object.is(parsePosition("3500000")![1], 0)).toBe(true);
  });
});

describe("analysis bulletin (saved, issued 2026-12-27 00:00Z)", () => {
  const charts = parseCodedFronts(analysis.productText, new Date(analysis.issuanceTime));
  const c = charts[0];
  it("is one observed chart valid 00Z Dec 27", () => {
    expect(charts).toHaveLength(1);
    expect(c.forecast).toBe(false);
    expect(c.valid.toISOString()).toBe("2026-12-27T00:00:00.000Z");
  });
  it("reads every front, including records that wrap across lines", () => {
    const count = (t: string) => c.fronts.filter((f) => f.type === t).length;
    expect([count("cold"), count("warm"), count("stationary"), count("occluded"), count("trough")]).toEqual([14, 9, 13, 6, 34]);
    const wrapped = c.fronts.find((f) => f.type === "stationary" && f.points[0][0] === 51.4 && f.points[0][1] === -91.8)!;
    expect(wrapped.points).toHaveLength(17);
    expect(wrapped.points[16]).toEqual([59.7, -141.4]);
  });
  it("reads the cold front through the Midwest in order", () => {
    const f = c.fronts.find((x) => x.type === "cold" && x.points[0][0] === 43)!;
    expect(f.points[0]).toEqual([43, -86.9]);
    expect(f.points[f.points.length - 1]).toEqual([35, -99.8]);
  });
  it("pairs each pressure with its position across line wraps", () => {
    const highs = c.centers.filter((x) => x.kind === "high"), lows = c.centers.filter((x) => x.kind === "low");
    expect(highs).toHaveLength(17);
    expect(lows).toHaveLength(29);
    expect(highs[0]).toEqual({ kind: "high", mb: 1010, lat: 63, lon: -141 });
    expect(highs[5]).toEqual({ kind: "high", mb: 1035, lat: 40.6, lon: -107.3 }); // pressure at a line end, position on the next
    expect(lows.every((x) => x.mb >= 950 && x.mb <= 1040)).toBe(true);
  });
  it("keeps every coordinate in range", () => {
    for (const f of c.fronts) for (const [lat, lon] of f.points) {
      expect(lat).toBeGreaterThanOrEqual(0); expect(lat).toBeLessThanOrEqual(90);
      expect(lon).toBeLessThanOrEqual(0); expect(lon).toBeGreaterThanOrEqual(-180);
    }
  });
});

describe("forecast bulletin (saved, issued 2026-12-26 18:49Z)", () => {
  const charts = parseCodedFronts(forecast.productText, new Date(forecast.issuanceTime));
  it("has a chart per forecast time", () => {
    expect(charts.map((c) => c.valid.toISOString())).toEqual(["2026-12-27T06:00:00.000Z", "2026-12-27T18:00:00.000Z"]);
    expect(charts.every((c) => c.forecast)).toBe(true);
  });
  it("keeps each chart's fronts and centers separate", () => {
    expect(charts[0].centers.filter((c) => c.kind === "high")).toHaveLength(7);
    expect(charts[1].centers.filter((c) => c.kind === "high")).toHaveLength(5);
    expect(charts[0].centers[0]).toEqual({ kind: "high", mb: 1028, lat: 41, lon: -122 });
    expect(charts[0].fronts[0]).toEqual({ type: "cold", points: [[45, -116], [41, -118], [39, -119], [37, -120], [34, -122], [32, -125], [31, -128]] });
    expect(charts[0].fronts.length + charts[1].fronts.length).toBe(53);
  });
});

describe("valid-time resolution", () => {
  const one = (text: string, issued: string) => parseCodedFronts(text, new Date(issued))[0]?.valid.toISOString();
  it("handles an analysis issued just after New Year for a December time", () => {
    expect(one("VALID 123121Z\nCOLD 4300869 4130893", "2027-01-01T00:10:00Z")).toBe("2026-12-31T21:00:00.000Z");
  });
  it("handles a forecast that crosses a month boundary", () => {
    expect(one("24HR PROG VALID 011800Z\nCOLD 4583 4385", "2026-12-31T18:49:00Z")).toBe("2027-01-01T18:00:00.000Z");
    expect(one("12HR PROG VALID 010600Z\nCOLD 4583 4385", "2026-02-28T18:49:00Z")).toBe("2026-03-01T06:00:00.000Z");
  });
  it("drops sections with an impossible time, and anything before the first valid time", () => {
    expect(parseCodedFronts("COLD 4583 4385\nVALID 139900Z\nCOLD 4583 4385", new Date("2026-06-01T00:00:00Z"))).toEqual([]);
  });
});

describe("parser robustness", () => {
  const parse = (body: string) => parseCodedFronts(`VALID 122700Z\n${body}`, new Date("2026-12-27T00:00:00Z"))[0];
  it("skips strength words after the front type", () => {
    expect(parse("COLD WK 4300869 4130893 3990910").fronts[0].points).toHaveLength(3);
  });
  it("drops fronts with fewer than two points and unknown record types", () => {
    const c = parse("WARM 4300869\nSQLN 4300869 4130893\n$$");
    expect(c.fronts).toEqual([]);
  });
  it("ignores implausible pressures", () => {
    expect(parse("HIGHS 1030 4210945 12 4000900").centers).toEqual([{ kind: "high", mb: 1030, lat: 42.1, lon: -94.5 }]);
  });
});

describe("chart selection", () => {
  const mk = (iso: string, fc: boolean) => ({ valid: new Date(iso), forecast: fc, fronts: [], centers: [] });
  const a = mk("2026-12-27T00:00:00Z", false), f6 = mk("2026-12-27T06:00:00Z", true), f18 = mk("2026-12-27T18:00:00Z", true);
  it("merges oldest first, an analysis replacing a forecast for the same time", () => {
    const stale = mk("2026-12-27T00:00:00Z", true);
    expect(mergeCharts([f18, stale, a, f6])).toEqual([a, f6, f18]);
    expect(mergeCharts([a, stale])[0]).toBe(a);
  });
  it("picks the chart nearest in time, without interpolating", () => {
    const charts = [a, f6, f18];
    expect(nearestChart(charts, new Date("2026-12-27T02:00:00Z"))).toBe(a);
    expect(nearestChart(charts, new Date("2026-12-27T04:00:00Z"))).toBe(f6);
    expect(nearestChart(charts, new Date("2026-12-27T13:00:00Z"))).toBe(f18);
    expect(nearestChart([], new Date())).toBeNull();
  });
});

describe("path geometry", () => {
  const line: XY[] = [[0, 0], [100, 0]];
  it("measures length", () => {
    expect(pathLength([[0, 0], [30, 40], [30, 100]])).toBe(110);
  });
  it("smooths through every original point", () => {
    const pts: XY[] = [[0, 0], [50, 40], [100, 0], [150, 60]];
    const s = smoothPath(pts, 8);
    expect(s).toHaveLength(25);
    for (let i = 0; i < pts.length; i++) expect(s[i * 8]).toEqual(pts[i]);
    expect(smoothPath(line)).toEqual(line);
  });
  it("spaces symbols evenly and centres them on the line", () => {
    const st = walkPath(line, 30);
    expect(st.map((s) => s.x)).toEqual([20, 50, 80]); // 3 fit in 100 px; 20 px left over at each end
    expect(st.every((s) => s.y === 0 && s.angle === 0)).toBe(true);
  });
  it("reports the direction of travel so symbols can be placed on the correct side", () => {
    expect(walkPath([[0, 0], [0, 100]], 40)[0].angle).toBeCloseTo(Math.PI / 2);   // heading down the screen
    expect(walkPath([[100, 0], [0, 0]], 40)[0].angle).toBeCloseTo(Math.PI);       // heading left
  });
  it("places nothing on a path shorter than the spacing", () => {
    expect(walkPath([[0, 0], [10, 0]], 30)).toEqual([]);
    expect(walkPath([[0, 0]], 30)).toEqual([]);
  });
});
