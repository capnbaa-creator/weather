import { describe, expect, it } from "vitest";
import { ageMinutes, floorTo5Min, formatCentral, mesonetStamp, parseMesonetStamp } from "../src/lib/time";

describe("mesonet timestamps", () => {
  it("formats in UTC regardless of local zone", () => {
    expect(mesonetStamp(new Date("2026-12-24T21:45:00Z"))).toBe("202612242145");
  });
  it("round-trips across a year boundary", () => {
    const d = parseMesonetStamp("202612312355");
    expect(d.toISOString()).toBe("2026-12-31T23:55:00.000Z");
    expect(mesonetStamp(new Date(d.getTime() + 5 * 60_000))).toBe("202701010000");
  });
  it("handles leap day", () => {
    expect(parseMesonetStamp("202802290000").toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });
  it("rejects malformed and impossible stamps", () => {
    for (const bad of ["", "2026122421", "20261224214500", "202613010000", "202602300000", "202612242460", "abcdefghijkl"])
      expect(() => parseMesonetStamp(bad)).toThrow();
  });
});

describe("floorTo5Min", () => {
  it("rounds down, never up", () => {
    expect(floorTo5Min(new Date("2026-07-04T12:04:59.999Z")).toISOString()).toBe("2026-07-04T12:00:00.000Z");
    expect(floorTo5Min(new Date("2026-07-04T12:05:00Z")).toISOString()).toBe("2026-07-04T12:05:00.000Z");
  });
});

describe("formatCentral", () => {
  it("shows CST in winter and CDT in summer", () => {
    expect(formatCentral(new Date("2026-12-24T21:45:00Z"))).toBe("3:45 PM CST");
    expect(formatCentral(new Date("2026-07-04T21:45:00Z"))).toBe("4:45 PM CDT");
  });
  it("is correct on both sides of the spring-forward change (2027-03-14 08:00Z)", () => {
    expect(formatCentral(new Date("2027-03-14T07:55:00Z"))).toBe("1:55 AM CST");
    expect(formatCentral(new Date("2027-03-14T08:00:00Z"))).toBe("3:00 AM CDT");
  });
  it("distinguishes the repeated hour at fall-back (2026-11-01 07:00Z)", () => {
    expect(formatCentral(new Date("2026-11-01T06:30:00Z"))).toBe("1:30 AM CDT");
    expect(formatCentral(new Date("2026-11-01T07:30:00Z"))).toBe("1:30 AM CST");
  });
});

describe("ageMinutes", () => {
  it("floors and never goes negative", () => {
    const f = new Date("2026-12-24T21:45:00Z");
    expect(ageMinutes(f, new Date("2026-12-24T21:52:59Z"))).toBe(7);
    expect(ageMinutes(f, new Date("2026-12-24T21:40:00Z"))).toBe(0);
  });
});

import { formatOffset } from "../src/lib/time";

describe("formatCentral with a reference day", () => {
  const now = new Date("2026-12-26T00:30:00Z"); // Fri 6:30 PM CST
  it("omits the weekday on the same Central day, even when the UTC date differs", () => {
    expect(formatCentral(new Date("2026-12-25T23:00:00Z"), now)).toBe("5:00 PM CST");
    expect(formatCentral(new Date("2026-12-26T05:45:00Z"), now)).toBe("11:45 PM CST");
  });
  it("adds the weekday once the Central date changes", () => {
    expect(formatCentral(new Date("2026-12-26T06:00:00Z"), now)).toBe("Sat 12:00 AM CST");
    expect(formatCentral(new Date("2026-12-26T16:00:00Z"), now)).toBe("Sat 10:00 AM CST");
  });
});

describe("formatOffset", () => {
  const now = new Date("2026-12-26T00:30:30Z");
  const at = (s: string) => formatOffset(new Date(s), now);
  it("describes past, present, and future", () => {
    expect(at("2026-12-26T00:30:00Z")).toBe("now");
    expect(at("2026-12-26T00:18:00Z")).toBe("12 min ago");
    expect(at("2026-12-25T23:25:00Z")).toBe("1 h 5 min ago");
    expect(at("2026-12-26T03:21:00Z")).toBe("in 2 h 50 min");
    expect(at("2026-12-26T03:31:00Z")).toBe("in 3 h");
  });
});
