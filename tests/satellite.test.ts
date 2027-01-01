import { describe, expect, it } from "vitest";
import { satelliteProduct, solarElevationDeg } from "../src/lib/sky";
import { parseSatelliteTime, SATELLITE_LAYER } from "../src/data/mesonet";

describe("solarElevationDeg", () => {
  it("puts the sun near the horizon at a known sunrise and sunset", () => {
    // Memphis on 27 Dec 2026: sunrise 13:06 UTC and sunset 22:55 UTC (from the saved forecast response).
    expect(Math.abs(solarElevationDeg(new Date("2026-12-27T13:06:00Z"), 35.07, -90.03))).toBeLessThan(2.5);
    expect(Math.abs(solarElevationDeg(new Date("2026-12-27T22:55:00Z"), 35.07, -90.03))).toBeLessThan(2.5);
  });
  it("gives the right noon height at the solstices", () => {
    // At local solar noon the sun stands at 90 - latitude + declination.
    expect(solarElevationDeg(new Date("2026-12-21T18:00:00Z"), 35, -90)).toBeCloseTo(90 - 35 - 23.44, 0);
    expect(solarElevationDeg(new Date("2026-06-21T18:00:00Z"), 35, -90)).toBeCloseTo(90 - 35 + 23.44, 0);
  });
  it("is well below the horizon at local midnight", () => {
    expect(solarElevationDeg(new Date("2026-12-27T06:00:00Z"), 35.07, -90.03)).toBeLessThan(-60);
  });
  it("shows the day-night line across the country: morning in the east while the west is dark", () => {
    const t = new Date("2027-01-01T13:35:00Z");
    expect(solarElevationDeg(t, 40.7, -74)).toBeGreaterThan(8);      // New York, mid-morning
    expect(solarElevationDeg(t, 37.8, -122.4)).toBeLessThan(-15);    // San Francisco, before dawn
  });
  it("stays within -90 to 90", () => {
    for (const lat of [-89, -45, 0, 45, 89]) for (let h = 0; h < 24; h += 3) {
      const e = solarElevationDeg(new Date(Date.UTC(2026, 2, 20, h)), lat, 10);
      expect(e).toBeGreaterThanOrEqual(-90); expect(e).toBeLessThanOrEqual(90);
    }
  });
});

describe("satellite product choice", () => {
  it("uses visible imagery only when the sun is reasonably high, infrared otherwise", () => {
    expect(satelliteProduct(40)).toBe("visible");
    expect(satelliteProduct(13)).toBe("visible");
    expect(satelliteProduct(12)).toBe("infrared");
    expect(satelliteProduct(0)).toBe("infrared");
    expect(satelliteProduct(-30)).toBe("infrared");
  });
  it("maps each product to its GOES channel", () => {
    expect(SATELLITE_LAYER).toEqual({ visible: "goes_east_conus_ch02", infrared: "goes_east_conus_ch13" });
  });
});

describe("parseSatelliteTime", () => {
  it("reads the image time from the metadata file", () => {
    const meta = { generated_at: "2027-01-01T13:34:13Z", meta: { valid: "2027-01-01T13:31:18Z", proj4str: "+proj=geos" } }; // as served
    expect(parseSatelliteTime(meta).toISOString()).toBe("2027-01-01T13:31:18.000Z");
  });
  it("rejects metadata without a usable time", () => {
    for (const bad of [null, {}, { meta: {} }, { meta: { valid: "soon" } }, { meta: { valid: 5 } }]) expect(() => parseSatelliteTime(bad)).toThrow();
  });
});
