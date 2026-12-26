import { describe, expect, it } from "vitest";
import { cToF, compass16, paToInHg, speedMph } from "../src/lib/units";

describe("unit conversion", () => {
  it("converts pressure: standard atmosphere is 29.92 inHg", () => {
    expect(paToInHg(101325)).toBeCloseTo(29.92, 2);
    expect(paToInHg(102641.44)).toBeCloseTo(30.31, 2);
  });
  it("converts temperature", () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(-40)).toBe(-40);
    expect(cToF(100)).toBe(212);
  });
  it("converts wind speed from km/h and m/s", () => {
    expect(speedMph({ value: 16.0934, unitCode: "wmoUnit:km_h-1" })).toBeCloseTo(10, 3);
    expect(speedMph({ value: 4.4704, unitCode: "wmoUnit:m_s-1" })).toBeCloseTo(10, 3);
    expect(speedMph({ value: 0, unitCode: "wmoUnit:km_h-1" })).toBe(0);
  });
  it("returns null for missing values or unknown units, never a guess", () => {
    expect(speedMph({ value: null, unitCode: "wmoUnit:km_h-1" })).toBeNull();
    expect(speedMph({ value: 10, unitCode: "wmoUnit:kt" })).toBeNull();
    expect(speedMph({ value: 10 })).toBeNull();
    expect(speedMph(null)).toBeNull();
  });
});

describe("compass16", () => {
  it("names the cardinal and intercardinal points", () => {
    expect([0, 90, 180, 270, 45, 225].map(compass16)).toEqual(["N", "E", "S", "W", "NE", "SW"]);
  });
  it("rounds to the nearest point and wraps at north", () => {
    expect(compass16(11)).toBe("N");
    expect(compass16(12)).toBe("NNE");
    expect(compass16(349)).toBe("N");
    expect(compass16(360)).toBe("N");
    expect(compass16(-90)).toBe("W");
  });
});
