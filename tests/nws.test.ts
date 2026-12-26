import { describe, expect, it } from "vitest";
import { parseStations } from "../src/data/nws";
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
