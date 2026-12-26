import { describe, expect, it } from "vitest";
import { pressureTrend } from "../src/lib/pressure";

const t0 = Date.parse("2026-12-26T00:00:00Z");
const at = (minAgo: number, inHg: number) => ({ time: new Date(t0 - minAgo * 60_000), inHg });

describe("pressureTrend", () => {
  it("compares the newest sample with the one nearest 3 hours earlier", () => {
    const t = pressureTrend([at(0, 30.1), at(60, 30.5), at(175, 30.06), at(240, 29.0)])!;
    expect(t.delta).toBe(0.04);
    expect(t.spanMin).toBe(175);
    expect(t.label).toBe("Rising slowly");
  });
  it("does not depend on input order", () => {
    expect(pressureTrend([at(180, 30.0), at(0, 29.9)])!.delta).toBe(-0.1);
  });
  it("classifies by the 0.02 and 0.06 inHg thresholds, both directions", () => {
    const label = (d: number) => pressureTrend([at(0, 30 + d), at(180, 30)])!.label;
    expect(label(0)).toBe("Steady");
    expect(label(0.01)).toBe("Steady");
    expect(label(-0.01)).toBe("Steady");
    expect(label(0.02)).toBe("Rising slowly");
    expect(label(0.05)).toBe("Rising slowly");
    expect(label(0.06)).toBe("Rising rapidly");
    expect(label(-0.02)).toBe("Falling slowly");
    expect(label(-0.06)).toBe("Falling rapidly");
    expect(label(-0.2)).toBe("Falling rapidly");
  });
  it("reports no trend rather than a misleading one when history is too short or has a gap", () => {
    expect(pressureTrend([])).toBeNull();
    expect(pressureTrend([at(0, 30)])).toBeNull();
    expect(pressureTrend([at(0, 30), at(60, 30.1), at(120, 30.2)])).toBeNull(); // only 2 h back
    expect(pressureTrend([at(0, 30), at(260, 30.2)])).toBeNull();               // gap around 3 h
    expect(pressureTrend([at(0, 30), at(150, 30.2)])).not.toBeNull();           // edge of tolerance
    expect(pressureTrend([at(0, 30), at(149, 30.2)])).toBeNull();
  });
  it("never reports negative zero", () => {
    expect(Object.is(pressureTrend([at(0, 29.999), at(180, 30.001)])!.delta, 0)).toBe(true);
  });
});
