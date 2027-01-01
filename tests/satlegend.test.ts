import { describe, expect, it } from "vitest";
import { colorStartsF, fToKelvin, IR_STOPS, IR_TICKS_F, kelvinToF, legendGradient, legendPercent } from "../src/lib/satlegend";

const isGray = ([, r, g, b]: number[]) => r === g && g === b;

describe("infrared legend", () => {
  it("converts between kelvin and Fahrenheit", () => {
    expect(kelvinToF(273.15)).toBeCloseTo(32, 5);
    expect(kelvinToF(233.15)).toBeCloseTo(-40, 5);
    expect(fToKelvin(0)).toBeCloseTo(255.372, 2);
    expect(kelvinToF(fToKelvin(-80))).toBeCloseTo(-80, 5);
  });
  it("runs from warm to cold in even steps of about 4 K, as read from the source ramp", () => {
    for (let i = 1; i < IR_STOPS.length; i++) {
      const step = IR_STOPS[i - 1][0] - IR_STOPS[i][0];
      expect(step).toBeGreaterThan(3.8); expect(step).toBeLessThan(4.1);
    }
    expect(IR_STOPS[0][0]).toBeCloseTo(298.8, 1);                        // about 78°F
    expect(IR_STOPS[IR_STOPS.length - 1][0]).toBeCloseTo(196.2, 1);      // about -106°F
  });
  it("is gray for warm temperatures and switches to color at about 0°F", () => {
    const firstColor = IR_STOPS.findIndex((s) => !isGray(s));
    expect(IR_STOPS.slice(0, firstColor).every(isGray)).toBe(true);
    expect(colorStartsF()).toBe(0);
  });
  it("orders the colors purple, blue, green, yellow, red as tops get colder", () => {
    const at = (k: number) => IR_STOPS.find((s) => Math.abs(s[0] - k) < 0.05)!.slice(1);
    expect(at(251.5)).toEqual([166, 0, 255]);   // purple, about -7°F
    expect(at(243.6)).toEqual([0, 25, 229]);    // blue, about -21°F
    expect(at(227.8)).toEqual([0, 255, 0]);     // green, about -50°F
    expect(at(216.0)).toEqual([255, 204, 0]);   // yellow-orange, about -71°F
    expect(at(208.1)).toEqual([255, 25, 0]);    // red, about -85°F
  });
  it("places temperatures on the bar in proportion, warm at the left", () => {
    expect(legendPercent(IR_STOPS[0][0])).toBe(0);
    expect(legendPercent(IR_STOPS[IR_STOPS.length - 1][0])).toBe(100);
    expect(legendPercent(247.5)).toBeCloseTo(50, 0);
    expect(legendPercent(400)).toBe(0);
    expect(legendPercent(100)).toBe(100);
  });
  it("puts the tick marks inside the bar, in order, with 0°F where color begins", () => {
    const pos = IR_TICKS_F.map((f) => legendPercent(fToKelvin(f)));
    for (let i = 1; i < pos.length; i++) expect(pos[i]).toBeGreaterThan(pos[i - 1]);
    expect(pos[0]).toBeGreaterThan(5); expect(pos[pos.length - 1]).toBeLessThan(95);
    const colorStart = legendPercent(IR_STOPS.find((s) => !isGray(s))![0]);
    expect(Math.abs(legendPercent(fToKelvin(0)) - colorStart)).toBeLessThan(1);
  });
  it("builds a gradient with one stop per color, from 0% to 100%", () => {
    const g = legendGradient();
    expect(g.startsWith("linear-gradient(to right, rgb(6 6 6) 0.0%")).toBe(true);
    expect(g.endsWith("rgb(20 20 20) 100.0%)")).toBe(true);
    expect(g.split("rgb(").length - 1).toBe(IR_STOPS.length);
  });
});
