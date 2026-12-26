import { describe, expect, it } from "vitest";
import { parseObservation, parseObservations, parseStations } from "../src/data/nws";
import { pressureTrend } from "../src/lib/pressure";
import { windText } from "../src/ui/conditions";
import obs from "./fixtures/nws_observations_kmem.json";
import stations from "./fixtures/nws_stations_meg.json";

describe("parseStations", () => {
  it("reads id, name, and position (API order is lon, lat) from a saved response", () => {
    const s = parseStations(stations);
    expect(s).toHaveLength(8);
    expect(s[0]).toEqual({ id: "KMEM", name: "Memphis International Airport", lat: 35.05644, lon: -89.98634 });
  });
  it("skips malformed entries", () => {
    expect(parseStations({ features: [{ properties: {} }, { geometry: { coordinates: [1, 2] } }, null] })).toEqual([]);
    expect(parseStations({})).toEqual([]);
  });
});

describe("parseObservations (saved KMEM history)", () => {
  const h = parseObservations(obs);
  it("returns reports newest first with UTC times", () => {
    expect(h).toHaveLength(21);
    expect(h[0].time.toISOString()).toBe("2026-12-25T23:55:00.000Z");
    for (let i = 1; i < h.length; i++) expect(h[i].time <= h[i - 1].time).toBe(true);
  });
  it("converts to US units", () => {
    expect(h[0].stationId).toBe("KMEM");
    expect(h[0].windFromDeg).toBe(180);
    expect(h[0].windMph).toBeCloseTo(8.05, 2);     // 12.96 km/h
    expect(h[0].pressureInHg).toBeCloseTo(30.31, 2); // 102641.44 Pa
    expect(h[0].tempF).toBeCloseTo(42.8, 1);        // 6 °C
    expect(h[0].gustMph).toBeNull();
    expect(windText(h[0])).toBe("S 8 mph");
  });
  it("yields a 3-hour pressure trend from real data", () => {
    const t = pressureTrend(h.flatMap((o) => (o.pressureInHg === null ? [] : [{ time: o.time, inHg: o.pressureInHg }])))!;
    expect(t.delta).toBe(0.01);
    expect(t.label).toBe("Steady");
    expect(t.spanMin).toBe(175);
  });
});

describe("parseObservation edge cases", () => {
  const base = { stationId: "KAWM", timestamp: "2026-12-25T23:55:00+00:00" };
  it("keeps missing values as null instead of zero", () => {
    const o = parseObservation({
      ...base,
      windDirection: { value: null }, windSpeed: { unitCode: "wmoUnit:km_h-1", value: null },
      windGust: { unitCode: "wmoUnit:km_h-1", value: null },
      barometricPressure: { value: null }, seaLevelPressure: { value: null }, temperature: { value: null },
    })!;
    expect([o.windFromDeg, o.windMph, o.gustMph, o.pressureInHg, o.tempF]).toEqual([null, null, null, null, null]);
    expect(windText(o)).toBe("not reported");
  });
  it("falls back to sea-level pressure when the altimeter setting is missing", () => {
    const o = parseObservation({ ...base, barometricPressure: { value: null }, seaLevelPressure: { value: 101325 } })!;
    expect(o.pressureInHg).toBeCloseTo(29.92, 2);
  });
  it("describes calm, variable, and gusty winds", () => {
    const w = (dir: number | null, kmh: number, gust: number | null) => windText(parseObservation({
      ...base, windDirection: { value: dir }, windSpeed: { unitCode: "wmoUnit:km_h-1", value: kmh },
      windGust: { unitCode: "wmoUnit:km_h-1", value: gust },
    })!);
    expect(w(null, 0, null)).toBe("Calm");
    expect(w(null, 8, null)).toBe("Variable 5 mph");
    expect(w(315, 32.2, 56.3)).toBe("NW 20 mph, gusts 35");
  });
  it("rejects records without a valid timestamp", () => {
    expect(parseObservation({ stationId: "X" })).toBeNull();
    expect(parseObservation({ timestamp: "garbage" })).toBeNull();
    expect(parseObservation(undefined)).toBeNull();
  });
});
