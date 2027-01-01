import { describe, expect, it } from "vitest";
import { parsePointInfo, parseStations, regionStates } from "../src/data/nws";
import stations from "./fixtures/nws_stations_meg.json";

describe("parseStations", () => {
  it("reads id, name, and position (API order is lon, lat) from a saved response", () => {
    const s = parseStations(stations);
    expect(s).toHaveLength(8);
    expect(s[0]).toEqual({ id: "KMEM", name: "Memphis International Airport", lat: 35.05644, lon: -89.98634, state: "TN" });
  });
  it("skips malformed entries", () => {
    expect(parseStations({ features: [{ properties: {} }, { geometry: { coordinates: [1, 2] } }, null] })).toEqual([]);
    expect(parseStations({})).toEqual([]);
  });
});

describe("parsePointInfo", () => {
  const point = (extra: object = {}) => ({ properties: {
    cwa: "OKX", timeZone: "America/New_York", observationStations: "https://api.weather.gov/gridpoints/OKX/33,35/stations",
    relativeLocation: { properties: { city: "New York", state: "NY" } }, ...extra } });
  it("reads the time zone, state, nearest town, and station list", () => {
    expect(parsePointInfo(point())).toEqual({ timeZone: "America/New_York", state: "NY", city: "New York", office: "OKX", stationsUrl: "https://api.weather.gov/gridpoints/OKX/33,35/stations" });
  });
  it("tolerates missing optional fields", () => {
    const i = parsePointInfo(point({ timeZone: undefined, relativeLocation: undefined, cwa: "not an office" }));
    expect([i.timeZone, i.state, i.city, i.office]).toEqual([null, null, null, null]);
  });
  it("rejects a response with no station list, or one pointing at another host", () => {
    expect(() => parsePointInfo({ title: "Data Unavailable For Requested Point" })).toThrow();
    expect(() => parsePointInfo(point({ observationStations: "https://example.com/stations" }))).toThrow();
    expect(() => parsePointInfo(null)).toThrow();
  });
});

describe("regionStates", () => {
  const s = parseStations(stations);
  it("lists the point's own state first, then the states of its nearest stations, without repeats", () => {
    expect(regionStates({ timeZone: null, state: "TN", city: null, office: null, stationsUrl: "" }, s)).toEqual(["TN", "AR", "MS"]);
  });
  it("works before the stations or the point lookup are known", () => {
    expect(regionStates({ timeZone: null, state: "NY", city: null, office: null, stationsUrl: "" }, [])).toEqual(["NY"]);
    expect(regionStates(null, s)).toEqual(["TN", "AR", "MS"]);
    expect(regionStates(null, [])).toEqual([]);
  });
});
