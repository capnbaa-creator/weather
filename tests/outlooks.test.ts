import { describe, expect, it } from "vitest";
import { day1Candidates, outlookText, parseDiscussions, parseOutlookAreas, parsePointOutlooks, parseWatches, riskInfo, SEVERE_RISK } from "../src/data/outlooks";
import byPoint from "./fixtures/iem_outlook_by_point.json";
import day1 from "./fixtures/iem_spc_day1.json";
import watches from "./fixtures/iem_spc_watches.json";
import mcd from "./fixtures/iem_spc_mcd.json";

const NOW = new Date("2026-12-31T23:30:00Z"); // when the saved outlooks were fetched

describe("outlooks at a point (saved response, inside a marginal-risk area in California)", () => {
  const o = parsePointOutlooks(byPoint, NOW);
  it("groups rows by kind and day, severe first", () => {
    expect(o.map((x) => `${x.type}${x.day}`)).toEqual(["C1", "C2", "E1", "E2"]);
  });
  it("reads the risk category and the hazard probabilities", () => {
    expect(o[0]).toMatchObject({ level: "MRGL", probs: [{ hazard: "tornado", pct: 2 }, { hazard: "wind", pct: 5 }] });
    expect(outlookText(o[0])).toBe("Marginal risk (1 of 5) · wind 5%, tornado 2%");
    expect(outlookText(o[1])).toBe("Slight risk (2 of 5) · wind 15%, tornado 5%");
  });
  it("reads the excessive rainfall outlook on its own four-level scale", () => {
    expect(outlookText(o[2])).toBe("Moderate risk (3 of 4)");
  });
  it("carries each outlook's valid period", () => {
    expect(o[0].end.toISOString()).toBe("2027-01-01T12:00:00.000Z");
    expect(o[1].start.toISOString()).toBe("2027-01-01T12:00:00.000Z");
  });
  it("drops outlooks that have ended", () => {
    expect(parsePointOutlooks(byPoint, new Date("2027-01-01T12:00:00Z")).map((x) => `${x.type}${x.day}`)).toEqual(["C2", "E2"]);
  });
});

describe("parsePointOutlooks rules", () => {
  const row = (extra: object) => ({ day: 1, outlook_type: "C", issue: "2026-12-31T20:00:00Z", expire: "2027-01-01T12:00:00Z", category: "CATEGORICAL", threshold: "SLGT", ...extra });
  const parse = (...rows: object[]) => parsePointOutlooks({ data: rows }, NOW);
  it("keeps the highest of nested risk areas", () => {
    expect(parse(row({ threshold: "TSTM" }), row({ threshold: "ENH" }), row({ threshold: "MRGL" }))[0].level).toBe("ENH");
  });
  it("keeps the highest probability for a hazard", () => {
    expect(parse(row({ category: "HAIL", threshold: "0.05" }), row({ category: "HAIL", threshold: "0.30" }))[0].probs).toEqual([{ hazard: "hail", pct: 30 }]);
  });
  it("describes general thunderstorms without a risk number", () => {
    expect(outlookText(parse(row({ threshold: "TSTM" }))[0])).toBe("Thunderstorms, not expected to be severe");
  });
  it("handles day 4-8 outlooks, which give only a probability of severe storms", () => {
    const [o] = parse(row({ day: 5, category: "ANY SEVERE", threshold: "0.15", issue: "2027-01-04T12:00:00Z", expire: "2027-01-05T12:00:00Z" }));
    expect(o.level).toBeNull();
    expect(outlookText(o)).toBe("any severe 15%");
  });
  it("flags significant-severe areas", () => {
    expect(outlookText(parse(row({ threshold: "ENH" }), row({ category: "TORNADO", threshold: "0.10" }), row({ category: "TORNADO", threshold: "SIGN" }))[0])).toBe("Enhanced risk (3 of 5) · tornado 10% · significant severe possible");
  });
  it("ignores unknown thresholds and malformed rows, and reports nothing when the point is outside every area", () => {
    expect(parse(row({ threshold: "PURPLE" }), { day: "x" }, row({ outlook_type: "Q" }), row({ issue: "garbage" }))).toEqual([]);
    expect(parse()).toEqual([]);
    expect(() => parsePointOutlooks({}, NOW)).toThrow();
  });
  it("labels fire weather outlooks", () => {
    expect(outlookText(parse(row({ outlook_type: "F", threshold: "CRIT" }))[0])).toBe("Critical (2 of 3)");
    expect(riskInfo("F", "MRGL")).toBeNull();
  });
});

describe("today's outlook areas (saved Day 1 outlook)", () => {
  it("keeps only the categorical areas, lowest risk first", () => {
    const a = parseOutlookAreas(day1, NOW);
    expect(a.map((x) => x.threshold)).toEqual(["TSTM", "MRGL"]);
    expect(a[1].info).toBe(SEVERE_RISK.MRGL);
    expect(a[0].geometry.type).toBe("MultiPolygon");
  });
  it("returns nothing for an outlook that is over or not yet in effect", () => {
    expect(parseOutlookAreas(day1, new Date("2027-01-01T12:00:00Z"))).toEqual([]);
    expect(parseOutlookAreas(day1, new Date("2026-12-31T19:00:00Z"))).toEqual([]);
  });
  it("throws on a malformed response and tolerates bad entries", () => {
    expect(() => parseOutlookAreas(null, NOW)).toThrow();
    expect(parseOutlookAreas({ features: [null, { properties: { category: "CATEGORICAL", threshold: "SLGT" } }] }, NOW)).toEqual([]);
  });
});

describe("day1Candidates", () => {
  const list = (iso: string) => day1Candidates(new Date(iso)).map((c) => `${c.valid}/${c.cycle}`);
  it("tries the issuances sent so far for the outlook day in effect, newest first", () => {
    expect(list("2026-12-31T23:30:00Z")).toEqual(["2026-12-31/20", "2026-12-31/16", "2026-12-31/13", "2026-12-31/6"]);
    expect(list("2026-12-31T14:00:00Z")).toEqual(["2026-12-31/13", "2026-12-31/6"]);
  });
  it("allows an issuance that arrives before its nominal hour", () => {
    expect(list("2026-12-31T19:55:00Z")[0]).toBe("2026-12-31/20");
    expect(list("2026-12-31T18:55:00Z")[0]).toBe("2026-12-31/16");
  });
  it("files the 01 UTC update under the day it updates, not the new calendar day", () => {
    // Checked against the service on 1 Jan 2027: valid=2026-12-31&cycle=1 was sent at 00:44 UTC on 1 Jan
    // and runs 01:00 to 12:00 UTC; valid=2027-01-01&cycle=1 was empty.
    expect(list("2027-01-01T03:00:00Z")).toEqual(["2026-12-31/1", "2026-12-31/20", "2026-12-31/16", "2026-12-31/13", "2026-12-31/6"]);
    expect(list("2027-01-01T08:00:00Z")[0]).toBe("2026-12-31/1");
    expect(list("2027-01-01T00:10:00Z")[0]).toBe("2026-12-31/1"); // may not be out yet; the 20 UTC one is tried next
  });
  it("moves to the new outlook day at 12 UTC, starting from the issuance sent at 06 UTC", () => {
    expect(list("2027-01-01T11:59:00Z")[0]).toBe("2026-12-31/1");
    expect(list("2027-01-01T12:00:00Z")).toEqual(["2027-01-01/13", "2027-01-01/6"]);
  });
  it("never asks for an issuance filed under a date that has not started its outlook day", () => {
    for (let h = 0; h < 48; h++) {
      const now = new Date(Date.UTC(2027, 0, 1, h, 30));
      for (const c of day1Candidates(now)) expect(Date.parse(`${c.valid}T12:00:00Z`)).toBeLessThanOrEqual(now.getTime());
    }
  });
});

describe("watches and mesoscale discussions", () => {
  it("reads watches in effect, with kind, number, and end time (saved response from 15 Mar 2026)", () => {
    const w = parseWatches(watches, new Date("2026-03-15T21:00:00Z"));
    expect(w).toHaveLength(4);
    expect(w[0]).toMatchObject({ kind: "Tornado Watch", number: 52 });
    expect(w[0].end.toISOString()).toBe("2026-03-16T00:35:00.000Z");
    expect(parseWatches(watches, new Date("2026-03-16T01:00:00Z"))).toHaveLength(3); // watch 52 has ended
  });
  it("names severe thunderstorm watches and skips unknown kinds", () => {
    const f = (type: string) => ({ geometry: { type: "Polygon", coordinates: [] }, properties: { type, num: 9, utc_expired: "2027-01-01T03:00:00Z" } });
    expect(parseWatches({ features: [f("SVR"), f("XYZ")] }, NOW).map((x) => x.kind)).toEqual(["Severe Thunderstorm Watch"]);
  });
  it("reads discussions in effect, with subject and watch chance", () => {
    const d = parseDiscussions(mcd, new Date("2026-12-30T20:00:00Z"));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ number: 2612, concerning: "SEVERE POTENTIAL...WATCH UNLIKELY", watchChance: 5 });
    expect(parseDiscussions(mcd, NOW)).toEqual([]);
  });
  it("throws on malformed responses", () => {
    expect(() => parseWatches({}, NOW)).toThrow();
    expect(() => parseDiscussions(null, NOW)).toThrow();
  });
});
