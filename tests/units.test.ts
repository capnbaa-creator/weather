import { describe, expect, it } from "vitest";
import { compass16, ktToMph, mbToInHg } from "../src/lib/units";

describe("unit conversion", () => {
  it("converts knots to mph", () => {
    expect(ktToMph(10)).toBeCloseTo(11.51, 2);
    expect(ktToMph(0)).toBe(0);
  });
  it("converts millibars to inHg: standard atmosphere is 29.92", () => {
    expect(mbToInHg(1013.25)).toBeCloseTo(29.92, 2);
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
