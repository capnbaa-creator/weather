import { afterEach, describe, expect, it } from "vitest";
import { addPlace, chosenPlace, distanceKm, HOME, loadPlaces, MAX_SAVED, movedEnough, parseSearch, removePlace, renamePlace, resultLabel, searchUrl, type Place } from "../src/lib/places";
import { fromToday, outlookUrl } from "../src/data/outlook";
import { localForecastUrl } from "../src/data/localForecast";
import { displayZone, formatTime, sameLocalDay, setDisplayZone, weekdayName } from "../src/lib/time";
import geocode from "./fixtures/geocode_nashville.json";

const nashville: Place = { id: "p1", name: "Nashville, Tennessee", lat: 36.16589, lon: -86.78444, tz: "America/Chicago" };
const nyc: Place = { id: "p2", name: "New York, New York", lat: 40.7128, lon: -74.006, tz: "America/New_York" };

describe("distance", () => {
  it("measures Memphis to Nashville as about 320 km", () => {
    expect(distanceKm(HOME, nashville)).toBeGreaterThan(300);
    expect(distanceKm(HOME, nashville)).toBeLessThan(340);
    expect(distanceKm(HOME, HOME)).toBe(0);
  });
  it("refetches only after the phone has moved about 8 km", () => {
    expect(movedEnough(null, HOME)).toBe(true);
    expect(movedEnough(HOME, { lat: HOME.lat + 0.05, lon: HOME.lon })).toBe(false); // ~5.6 km
    expect(movedEnough(HOME, { lat: HOME.lat + 0.08, lon: HOME.lon })).toBe(true);  // ~8.9 km
  });
});

describe("saved places", () => {
  const empty = loadPlaces(null);
  it("starts at home with nothing saved", () => {
    expect(empty).toEqual({ saved: [], activeId: "home" });
    expect(chosenPlace(empty)).toBe(HOME);
  });
  it("adds a place and makes it the chosen one", () => {
    const s = addPlace(empty, nashville);
    expect(s.saved).toEqual([nashville]);
    expect(chosenPlace(s)).toEqual(nashville);
  });
  it("reuses an existing entry within 1 km instead of adding a duplicate", () => {
    const s = addPlace(addPlace(empty, nashville), nyc);
    const again = addPlace(s, { ...nashville, id: "p9", lat: nashville.lat + 0.005 });
    expect(again.saved).toHaveLength(2);
    expect(again.activeId).toBe("p1");
  });
  it("treats a place at home as home", () => {
    const s = addPlace(addPlace(empty, nyc), { id: "p9", name: "Southaven-ish", lat: HOME.lat + 0.002, lon: HOME.lon });
    expect(s.saved).toHaveLength(1);
    expect(s.activeId).toBe("home");
  });
  it("drops the oldest past the cap", () => {
    let s = empty;
    for (let i = 0; i < MAX_SAVED + 2; i++) s = addPlace(s, { id: `q${i}`, name: `P${i}`, lat: 30 + i * 0.5, lon: -95 });
    expect(s.saved).toHaveLength(MAX_SAVED);
    expect(s.saved[0].id).toBe("q2");
    expect(s.activeId).toBe(`q${MAX_SAVED + 1}`);
  });
  it("falls back to home when the chosen place is removed, and leaves the choice alone otherwise", () => {
    const s = addPlace(addPlace(empty, nashville), nyc);
    expect(removePlace(s, "p2")).toEqual({ saved: [nashville], activeId: "home" });
    expect(removePlace(s, "p1").activeId).toBe("p2");
  });
  it("renames in place", () => {
    expect(renamePlace(addPlace(empty, nashville), "p1", "Near Nashville, TN").saved[0].name).toBe("Near Nashville, TN");
  });
});

describe("loadPlaces", () => {
  it("round-trips saved state", () => {
    const s = addPlace(addPlace(loadPlaces(null), nashville), nyc);
    expect(loadPlaces(JSON.stringify(s))).toEqual(s);
  });
  it("never throws on damaged storage, and discards bad entries", () => {
    for (const raw of ["", "not json", "[]", "5", '{"saved":"x"}']) expect(loadPlaces(raw)).toEqual({ saved: [], activeId: "home" });
    const messy = { activeId: "ghost", saved: [nashville, { id: "home", name: "Fake home", lat: 1, lon: 1 }, { id: "gps", name: "x", lat: 1, lon: 1 },
      { id: "p3", name: "", lat: 1, lon: 1 }, { id: "p4", name: "Off the map", lat: 123, lon: 1 }, { id: "p5", name: "No coords" }, null] };
    expect(loadPlaces(JSON.stringify(messy))).toEqual({ saved: [nashville], activeId: "home" });
  });
});

describe("place search", () => {
  const r = parseSearch(geocode);
  it("reads results from a saved response", () => {
    expect(r).toHaveLength(6);
    expect(r[0]).toEqual({ name: "Nashville", detail: "Davidson, Tennessee", lat: 36.16589, lon: -86.78444, tz: "America/Chicago" });
    expect(resultLabel(r[0])).toBe("Nashville, Tennessee");
    expect(resultLabel(r[1])).toBe("Nashville, North Carolina");
  });
  it("returns nothing for an empty or malformed response", () => {
    expect(parseSearch({ generationtime_ms: 0.4 })).toEqual([]);
    expect(parseSearch(null)).toEqual([]);
    expect(parseSearch({ results: [{ name: "No coords" }, null, { latitude: 1, longitude: 2 }] })).toEqual([]);
  });
  it("labels a result with no region by its name alone", () => {
    expect(resultLabel({ name: "Somewhere", detail: "", lat: 0, lon: 0 })).toBe("Somewhere");
  });
  it("builds a US-only query with the text safely encoded", () => {
    const u = new URL(searchUrl("  St. Louis & co "));
    expect(u.host).toBe("geocoding-api.open-meteo.com");
    expect(u.searchParams.get("name")).toBe("St. Louis & co");
    expect(u.searchParams.get("countryCode")).toBe("US");
  });
});

describe("display time zone", () => {
  afterEach(() => { setDisplayZone("America/Chicago"); });
  const t = new Date("2026-12-29T12:12:00Z");
  it("defaults to Central and switches to the place's zone, always labelled", () => {
    expect(formatTime(t)).toBe("6:12 AM CST");
    expect(setDisplayZone("America/New_York")).toBe(true);
    expect(displayZone()).toBe("America/New_York");
    expect(formatTime(t)).toBe("7:12 AM EST");
    setDisplayZone("America/Denver");
    expect(formatTime(t)).toBe("5:12 AM MST");
    setDisplayZone("America/Los_Angeles");
    expect(formatTime(new Date("2026-07-04T19:00:00Z"))).toBe("12:00 PM PDT");
  });
  it("ignores an invalid or missing zone and keeps the current one", () => {
    setDisplayZone("America/New_York");
    expect(setDisplayZone("Mars/Olympus")).toBe(false);
    expect(setDisplayZone(undefined)).toBe(false);
    expect(setDisplayZone("")).toBe(false);
    expect(displayZone()).toBe("America/New_York");
  });
  it("decides 'same day' and the weekday by the place's calendar", () => {
    const a = new Date("2026-12-29T04:30:00Z"), b = new Date("2026-12-29T05:30:00Z"); // 10:30 PM and 11:30 PM CST Dec 28
    expect(sameLocalDay(a, b)).toBe(true);
    expect(weekdayName(b)).toBe("Mon");
    setDisplayZone("America/New_York");                                              // 11:30 PM Dec 28 and 12:30 AM Dec 29 EST
    expect(sameLocalDay(a, b)).toBe(false);
    expect(weekdayName(b)).toBe("Tue");
    expect(formatTime(b, a)).toBe("Tue 12:30 AM EST");
  });
  it("picks 'today' in the day tiles by the place's calendar", () => {
    const day = (iso: string) => ({ start: Date.parse(iso) / 1000, code: 0, hi: 1, lo: 0, precipIn: 0, chance: 0 });
    const eastern = [day("2026-12-28T05:00Z"), day("2026-12-29T05:00Z"), day("2026-12-30T05:00Z")]; // Eastern midnights
    setDisplayZone("America/New_York");
    expect(fromToday(eastern, new Date("2026-12-29T05:30:00Z"))[0].start).toBe(eastern[1].start); // 12:30 AM EST Dec 29
    expect(fromToday(eastern, new Date("2026-12-29T04:30:00Z"))[0].start).toBe(eastern[0].start); // 11:30 PM EST Dec 28
  });
  it("asks the forecast services for days in the place's zone", () => {
    expect(new URL(outlookUrl(40.7, -74, "America/New_York")).searchParams.get("timezone")).toBe("America/New_York");
    expect(new URL(localForecastUrl(40.7, -74, "America/New_York")).searchParams.get("timezone")).toBe("America/New_York");
    expect(new URL(outlookUrl(35, -90)).searchParams.get("timezone")).toBe("America/Chicago");
  });
});
