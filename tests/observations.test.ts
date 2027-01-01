import { describe, expect, it } from "vitest";
import { historyDates, iemId, mergeHistory, parseCurrents, parseHistory } from "../src/data/observations";
import { parseStations } from "../src/data/nws";
import { pressureTrend } from "../src/lib/pressure";
import { windText } from "../src/ui/conditions";
import currents from "./fixtures/iem_currents.json";
import history from "./fixtures/iem_obhistory_mem.json";
import stations from "./fixtures/nws_stations_meg.json";

describe("iemId", () => {
  it("drops the leading K of US airport ids only", () => {
    expect(iemId("KMEM")).toBe("MEM");
    expect(iemId("KM01")).toBe("M01");
    expect(iemId("PHNL")).toBe("PHNL");
    expect(iemId("MEM")).toBe("MEM");
  });
  it("maps every saved NWS station to a station in the saved Mesonet response", () => {
    const c = parseCurrents(currents);
    for (const s of parseStations(stations)) expect(c.has(iemId(s.id))).toBe(true);
  });
});

describe("parseCurrents (saved response)", () => {
  const c = parseCurrents(currents);
  it("reads Memphis in US units with a UTC time", () => {
    const mem = c.get("MEM")!;
    expect(mem.network).toBe("TN_ASOS");
    expect(mem.obs.time.toISOString()).toBe("2026-12-26T00:54:00.000Z");
    expect(mem.obs.windFromDeg).toBe(170);
    expect(mem.obs.windMph).toBeCloseTo(8.06, 2); // 7 kt
    expect(mem.obs.pressureInHg).toBe(30.32);
    expect(mem.obs.tempF).toBe(43);
    expect(windText(mem.obs)).toBe("S 8 mph");
  });
  it("derives the station's UTC offset from its local time (Central standard = -360)", () => {
    expect(c.get("MEM")!.utcOffsetMin).toBe(-360);
  });
  it("keeps missing wind as null instead of zero", () => {
    const awm = c.get("AWM")!.obs;
    expect([awm.windMph, awm.windFromDeg]).toEqual([null, null]);
    expect(windText(awm)).toBe("not reported");
    expect(awm.pressureInHg).toBe(30.31);
  });
});

describe("parseCurrents edge cases", () => {
  const row = (extra: object) => ({ station: "XYZ", network: "TN_ASOS", utc_valid: "2026-07-04T18:00:00Z", local_valid: "2026-07-04T13:00:00", ...extra });
  const one = (extra: object) => parseCurrents({ data: [row(extra)] }).get("XYZ");
  it("handles daylight time offsets", () => {
    expect(one({})!.utcOffsetMin).toBe(-300);
  });
  it("falls back to sea-level pressure when the altimeter setting is missing", () => {
    expect(one({ alti: null, mslp: 1013.25 })!.obs.pressureInHg).toBeCloseTo(29.92, 2);
    expect(one({ alti: null, mslp: null })!.obs.pressureInHg).toBeNull();
  });
  it("describes calm, variable, and gusty winds", () => {
    expect(windText(one({ sknt: 0, drct: 0 })!.obs)).toBe("Calm");
    expect(windText(one({ sknt: 4, drct: null })!.obs)).toBe("Variable 5 mph");
    expect(windText(one({ sknt: 17.4, drct: 315, gust: 30.4 })!.obs)).toBe("NW 20 mph, gusts 35");
  });
  it("ignores non-airport networks, bad times, and times without a UTC marker", () => {
    expect(one({ network: "TN_COOP" })).toBeUndefined();
    expect(one({ utc_valid: "garbage" })).toBeUndefined();
    expect(one({ utc_valid: "2026-07-04T18:00:00" })).toBeUndefined();
    expect(parseCurrents({}).size).toBe(0);
  });
  it("keeps the first row when a station id appears twice", () => {
    const c = parseCurrents({ data: [row({ tmpf: 1 }), row({ tmpf: 2 })] });
    expect(c.get("XYZ")!.obs.tempF).toBe(1);
  });
});

describe("history (saved Memphis response)", () => {
  const h = parseHistory(history);
  it("is newest first, parsing times that lack seconds", () => {
    expect(h).toHaveLength(60);
    expect(h[0].time.toISOString()).toBe("2026-12-26T00:54:00.000Z");
    expect(h[59].time.toISOString()).toBe("2026-12-25T20:15:00.000Z");
    for (let i = 1; i < h.length; i++) expect(h[i].time < h[i - 1].time).toBe(true);
  });
  it("yields a 3-hour pressure trend from real data", () => {
    const t = pressureTrend(h.flatMap((o) => (o.pressureInHg === null ? [] : [{ time: o.time, inHg: o.pressureInHg }])))!;
    expect(t.delta).toBe(0.02);
    expect(t.spanMin).toBe(180);
    expect(t.label).toBe("Rising slowly");
  });
  it("merges with the current report without duplicates and trims old rows", () => {
    const current = parseCurrents(currents).get("MEM")!.obs;
    const since = Date.parse("2026-12-25T21:00:00Z");
    const m = mergeHistory([[current], h, h], since);
    expect(m[0]).toBe(current);
    expect(new Set(m.map((o) => o.time.getTime())).size).toBe(m.length);
    expect(m.every((o) => o.time.getTime() >= since)).toBe(true);
    expect(m.length).toBeLessThan(h.length);
  });
});

describe("historyDates", () => {
  const cst = -360;
  it("needs one local day in the evening", () => {
    expect(historyDates(new Date("2026-12-26T00:54:00Z"), cst)).toEqual(["2026-12-25"]); // 6:54 PM CST
  });
  it("needs yesterday too just after local midnight", () => {
    expect(historyDates(new Date("2026-12-26T07:30:00Z"), cst)).toEqual(["2026-12-25", "2026-12-26"]); // 1:30 AM CST
  });
  it("uses the station's zone, not UTC, across year end", () => {
    expect(historyDates(new Date("2027-01-01T02:00:00Z"), cst)).toEqual(["2026-12-31"]); // 8 PM CST Dec 31
    expect(historyDates(new Date("2027-01-01T07:00:00Z"), cst)).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

describe("stale reports", () => {
  const row = (valid: string) => ({ station: "XYZ", network: "TN_ASOS", utc_valid: valid, local_valid: valid.replace("Z", ""), tmpf: 50, sknt: 5, drct: 180 });
  const now = new Date("2027-01-01T14:00:00Z");
  it("keeps a report from within the last two hours", () => {
    expect(parseCurrents({ data: [row("2027-01-01T12:10:00Z")] }, now).has("XYZ")).toBe(true);
  });
  it("drops a station whose newest report is older than that, however it is presented", () => {
    expect(parseCurrents({ data: [row("2027-01-01T11:50:00Z")] }, now).has("XYZ")).toBe(false);
    expect(parseCurrents({ data: [row("2026-12-30T16:00:00Z")] }, now).has("XYZ")).toBe(false); // 46 hours old, as seen live
  });
  it("applies no age limit when no current time is given", () => {
    expect(parseCurrents({ data: [row("2026-12-30T16:00:00Z")] }).has("XYZ")).toBe(true);
  });
});
