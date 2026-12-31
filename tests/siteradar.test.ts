import { describe, expect, it } from "vitest";
import { nearestRadar, parseRadars, parseScans } from "../src/data/mesonet";
import { assembleTimeline, buildObsFrames, buildSiteFrames, nowIndex, siteLayer } from "../src/lib/timeline";
import { readChoice } from "../src/ui/layers";

// As returned by the live service for Memphis on 31 Dec 2026 (trimmed).
const radarList = { radars: [
  { id: "USCOMP", name: "National Composite", lat: 42.5, lon: -95, type: "COMPOSITE" },
  { id: "MEM", name: "Memphis", lat: 34.89, lon: -89.99, type: "TWDR" },
  { id: "NQA", name: "Memphis", lat: 35.345, lon: -89.873, type: "NEXRAD" },
  { id: "PAH", name: "Paducah", lat: 37.068, lon: -88.772, type: "NEXRAD" },
  { id: "DGX", name: "Jackson", lat: 32.28, lon: -89.984, type: "NEXRAD" },
] };
const scanList = { scans: [{ ts: "2026-12-31T21:46Z" }, { ts: "2026-12-31T21:49Z" }, { ts: "2026-12-31T21:54Z" }, { ts: "2026-12-31T23:37Z" }, { ts: "2026-12-31T23:41Z" }] };

describe("radar sites", () => {
  const sites = parseRadars(radarList);
  it("keeps only full weather radars, not the composite or the airport terminal radar", () => {
    expect(sites.map((s) => s.id)).toEqual(["NQA", "PAH", "DGX"]);
  });
  it("picks the nearest site to a point", () => {
    expect(nearestRadar(sites, 35.07, -90.03)?.id).toBe("NQA");   // Memphis
    expect(nearestRadar(sites, 32.3, -90.2)?.id).toBe("DGX");     // Jackson, MS
    expect(nearestRadar(sites, 37.0, -88.6)?.id).toBe("PAH");     // Paducah
    expect(nearestRadar([], 35, -90)).toBeNull();
  });
  it("rejects a malformed list and skips bad entries", () => {
    expect(() => parseRadars({})).toThrow();
    expect(parseRadars({ radars: [null, { type: "NEXRAD", id: "X" }, { type: "NEXRAD", id: 5, lat: 1, lon: 2 }] })).toEqual([]);
  });
});

describe("scan times", () => {
  it("reads minute-resolution UTC times, oldest first", () => {
    const t = parseScans(scanList);
    expect(t.map((d) => d.toISOString())).toEqual(["2026-12-31T21:46:00.000Z", "2026-12-31T21:49:00.000Z", "2026-12-31T21:54:00.000Z", "2026-12-31T23:37:00.000Z", "2026-12-31T23:41:00.000Z"]);
  });
  it("sorts, removes repeats, and skips anything that is not a UTC minute stamp", () => {
    const t = parseScans({ scans: [{ ts: "2026-12-31T23:41Z" }, { ts: "2026-12-31T21:46Z" }, { ts: "2026-12-31T23:41Z" }, { ts: "2026-12-31T23:41" }, { ts: "garbage" }, {}, null] });
    expect(t.map((d) => d.toISOString().slice(11, 16))).toEqual(["21:46", "23:41"]);
  });
  it("handles an empty list and rejects a malformed response", () => {
    expect(parseScans({ scans: [] })).toEqual([]);
    expect(() => parseScans(null)).toThrow();
  });
});

describe("single-site timeline", () => {
  const scans = parseScans(scanList);
  it("names each frame's layer by site, product, and scan time", () => {
    expect(siteLayer("NQA", "N0B", scans[4])).toBe("ridge::NQA-N0B-202612312341");
    expect(siteLayer("NQA", "N0S", scans[0])).toBe("ridge::NQA-N0S-202612312146");
  });
  it("uses the radar's actual scan times, keeping the most recent ones", () => {
    const f = buildSiteFrames("NQA", "N0B", scans);
    expect(f.map((x) => x.valid.toISOString().slice(11, 16))).toEqual(["21:46", "21:49", "21:54", "23:37", "23:41"]);
    expect(f.every((x) => x.kind === "obs")).toBe(true);
    expect(buildSiteFrames("NQA", "N0B", scans, 2).map((x) => x.valid.toISOString().slice(11, 16))).toEqual(["23:37", "23:41"]);
  });
  it("appends forecast frames after the latest scan for reflectivity", () => {
    const init = new Date("2026-12-31T20:00:00Z");
    const t = assembleTimeline(buildSiteFrames("NQA", "N0B", scans), init, true);
    expect(nowIndex(t)).toBe(4);
    expect(t[5].kind).toBe("fcst");
    expect(t[5].valid.toISOString()).toBe("2026-12-31T23:45:00.000Z"); // first 15-minute model frame after the 23:41 scan
  });
  it("stops at the latest scan for velocity, which has no forecast", () => {
    const t = assembleTimeline(buildSiteFrames("NQA", "N0S", scans), new Date("2026-12-31T20:00:00Z"), false);
    expect(t).toHaveLength(5);
    expect(nowIndex(t)).toBe(4);
  });
  it("gives the same result as before for the national mosaic", () => {
    const latest = new Date("2026-12-31T23:40:00Z"), init = new Date("2026-12-31T20:00:00Z");
    const t = assembleTimeline(buildObsFrames(latest), init, true);
    expect(t[0].layer).toBe("ridge::USCOMP-N0Q-202612312140");
    expect(nowIndex(t)).toBe(24);
    expect(t[25].kind).toBe("fcst");
  });
  it("copes with no observations and with no model run", () => {
    expect(assembleTimeline([], new Date(), true)).toEqual([]);
    expect(assembleTimeline(buildSiteFrames("NQA", "N0B", scans), null, true)).toHaveLength(5);
  });
});

describe("remembered radar view", () => {
  const options = [{ id: "national" }, { id: "site" }, { id: "velocity" }];
  it("restores a stored choice that is still offered, and otherwise uses the default", () => {
    expect(readChoice("velocity", options, "national")).toBe("velocity");
    expect(readChoice("satellite", options, "national")).toBe("national");
    expect(readChoice(null, options, "national")).toBe("national");
    expect(readChoice("", options, "national")).toBe("national");
  });
});
