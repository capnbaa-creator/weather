import { describe, expect, it } from "vitest";
import { levelOf, parseAlerts } from "../src/data/alerts";
import { timingText } from "../src/ui/alerts";
import fixture from "./fixtures/nws_alerts_area.json";

const NOW = new Date("2026-12-27T01:52:00Z"); // 7:52 PM CST, when the response was saved

describe("levelOf", () => {
  it("classifies by the last word of the event name", () => {
    expect(levelOf("Tornado Warning")).toBe("warning");
    expect(levelOf("Severe Thunderstorm Watch")).toBe("watch");
    expect(levelOf("Winter Weather Advisory")).toBe("advisory");
    expect(levelOf("Special Weather Statement")).toBe("statement");
    expect(levelOf("Hazardous Weather Outlook")).toBe("statement");
  });
  it("is not fooled by the word appearing mid-name", () => {
    expect(levelOf("Warning Coordination Message")).toBe("statement");
  });
});

describe("parseAlerts (saved TN/MS/AR response)", () => {
  const a = parseAlerts(fixture, NOW);
  it("keeps all six active alerts, most serious first", () => {
    expect(a).toHaveLength(6);
    expect(a.map((x) => x.level)).toEqual(["warning", "advisory", "advisory", "advisory", "advisory", "statement"]);
    expect(a[0].event).toBe("Severe Thunderstorm Warning");
  });
  it("reads the storm warning's polygon, hazards, and end time", () => {
    const w = a[0];
    expect(w.geometry?.type).toBe("Polygon");
    expect(w.hazards).toEqual(["Wind 60 MPH", "Tornado possible"]);
    expect(w.ends?.toISOString()).toBe("2026-12-27T02:00:00.000Z");
    expect(timingText(w, NOW)).toBe("until 8:00 PM CST");
  });
  it("uses the hazard's end, not the earlier message expiry", () => {
    const adv = a.find((x) => x.area.startsWith("Pickett"))!;
    expect(adv.ends?.toISOString()).toBe("2026-12-27T17:00:00.000Z"); // 11 AM CST; the message itself expires at 12:15 AM
    expect(timingText(adv, NOW)).toBe("from Sun 5:00 AM CST until Sun 11:00 AM CST");
  });
  it("converts Eastern-zone alert times to Central for display", () => {
    const adv = a.find((x) => x.area.startsWith("Cherokee"))!; // issued as 7 AM to 1 PM EST
    expect(timingText(adv, NOW)).toBe("from Sun 6:00 AM CST until Sun 12:00 PM CST");
  });
  it("falls back to the message expiry when the hazard has no stated end", () => {
    const sws = a.find((x) => x.level === "statement")!;
    expect(sws.ends?.toISOString()).toBe("2026-12-27T15:00:00.000Z");
    expect(sws.geometry).toBeNull();
  });
  it("drops alerts whose end time has passed", () => {
    const later = parseAlerts(fixture, new Date("2026-12-27T02:00:00Z")); // exactly 8:00 PM CST
    expect(later).toHaveLength(5);
    expect(later.some((x) => x.event === "Severe Thunderstorm Warning")).toBe(false);
  });
});

describe("parseAlerts safety", () => {
  const f = (p: object, geometry: unknown = null) => ({ geometry, properties: { id: "a", event: "Flood Warning", status: "Actual", messageType: "Alert", severity: "Severe", ...p } });
  const parse = (...features: object[]) => parseAlerts({ features }, NOW);
  it("ignores tests, exercises, and cancellations", () => {
    expect(parse(f({ status: "Test" }))).toHaveLength(0);
    expect(parse(f({ status: "Exercise" }))).toHaveLength(0);
    expect(parse(f({ messageType: "Cancel" }))).toHaveLength(0);
    expect(parse(f({ messageType: "Update" }))).toHaveLength(1);
  });
  it("keeps an alert with no end time rather than dropping it", () => {
    const [a] = parse(f({}));
    expect(a.ends).toBeNull();
    expect(timingText(a, NOW)).toBe("until further notice");
  });
  it("orders by level, then severity, then soonest end", () => {
    const out = parse(
      f({ id: "adv", event: "Wind Advisory", severity: "Moderate" }),
      f({ id: "watch", event: "Tornado Watch", severity: "Extreme" }),
      f({ id: "svr", event: "Severe Thunderstorm Warning", severity: "Severe", ends: "2026-12-27T03:00:00Z" }),
      f({ id: "tor", event: "Tornado Warning", severity: "Extreme", ends: "2026-12-27T04:00:00Z" }),
      f({ id: "svr2", event: "Severe Thunderstorm Warning", severity: "Severe", ends: "2026-12-27T02:30:00Z" }),
    );
    expect(out.map((x) => x.id)).toEqual(["tor", "svr2", "svr", "watch", "adv"]);
  });
  it("removes duplicate ids and skips malformed entries", () => {
    expect(parse(f({}), f({}), { properties: null }, f({ id: "" }), f({ event: "" }))).toHaveLength(1);
  });
  it("accepts only polygon geometry", () => {
    expect(parse(f({}, { type: "Point", coordinates: [0, 0] }))[0].geometry).toBeNull();
    expect(parse(f({}, { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }))[0].geometry?.type).toBe("Polygon");
  });
  it("omits zero-value hazards", () => {
    expect(parse(f({ parameters: { maxWindGust: ["0 MPH"], maxHailSize: ["0.00"] } }))[0].hazards).toEqual([]);
    expect(parse(f({ parameters: { maxWindGust: ["70 MPH"], maxHailSize: ["1.75"] } }))[0].hazards).toEqual(["Wind 70 MPH", "Hail 1.75 in"]);
  });
  it("throws on a response without a feature list, so a failure is never read as 'no alerts'", () => {
    expect(() => parseAlerts({}, NOW)).toThrow();
    expect(() => parseAlerts(null, NOW)).toThrow();
    expect(parseAlerts({ features: [] }, NOW)).toEqual([]);
  });
});
