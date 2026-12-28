import { afterEach, describe, expect, it } from "vitest";
import { addFavorite, distanceKm, favoriteName, findFavorite, HOME, loadFavorites, MAX_FAVORITES, movedEnough, parseSearch, removeFavorite, renameFavorite, resultLabel, searchUrl, tidyTown, type Favorite, type Place } from "../src/lib/places";
import { fromToday, outlookUrl } from "../src/data/outlook";
import { localForecastUrl } from "../src/data/localForecast";
import { displayZone, formatTime, sameLocalDay, setDisplayZone, weekdayName } from "../src/lib/time";
import geocode from "./fixtures/geocode_nashville.json";

const nashville: Place = { id: "p1", name: "Nashville, Tennessee", lat: 36.16589, lon: -86.78444, tz: "America/Chicago" };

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

describe("tidyTown", () => {
  it("shortens census-style names of consolidated cities", () => {
    expect(tidyTown("Nashville-Davidson metropolitan government (balance)")).toBe("Nashville");
    expect(tidyTown("Louisville/Jefferson County metro government (balance)")).toBe("Louisville");
    expect(tidyTown("Athens-Clarke County unified government (balance)")).toBe("Athens");
    expect(tidyTown("Lexington-Fayette urban county")).toBe("Lexington");
  });
  it("leaves ordinary names alone, including hyphenated ones", () => {
    for (const name of ["Memphis", "Winston-Salem", "Wilkes-Barre", "St. Louis", "Hustonville"]) expect(tidyTown(name)).toBe(name);
  });
  it("drops a parenthetical but never returns an empty name", () => {
    expect(tidyTown("Indianapolis city (balance)")).toBe("Indianapolis city");
    expect(tidyTown("(balance)")).toBe("(balance)");
  });
});

describe("favorites", () => {
  const nash: Favorite = { name: "Nashville, TN", lat: 36.16589, lon: -86.78444, tz: "America/Chicago" };
  const nyc: Favorite = { name: "New York, NY", lat: 40.7128, lon: -74.006, tz: "America/New_York" };
  it("adds a place and finds it again from anywhere within 1 km", () => {
    const list = addFavorite([], nash);
    expect(list).toEqual([nash]);
    expect(findFavorite(list, { lat: nash.lat + 0.005, lon: nash.lon })).toBe(list[0]);
    expect(findFavorite(list, { lat: nash.lat + 0.02, lon: nash.lon })).toBeNull();
    expect(findFavorite([], nash)).toBeNull();
  });
  it("does not add the same spot twice, and keeps the original name", () => {
    const list = addFavorite(addFavorite([], nash), { ...nash, name: "Duplicate", lat: nash.lat + 0.003 });
    expect(list).toEqual([nash]);
  });
  it("removes only the favorite at the given spot", () => {
    const list = addFavorite(addFavorite([], nash), nyc);
    expect(removeFavorite(list, nash)).toEqual([nyc]);
    expect(removeFavorite(list, { lat: 0, lon: 0 })).toEqual(list);
  });
  it("renames in place", () => {
    const list = addFavorite(addFavorite([], { name: "Map point 36.17, -86.78", lat: nash.lat, lon: nash.lon }), nyc);
    expect(renameFavorite(list, nash, "Nashville, TN").map((f) => f.name)).toEqual(["Nashville, TN", "New York, NY"]);
  });
  it("drops the oldest past the cap", () => {
    let list: Favorite[] = [];
    for (let i = 0; i < MAX_FAVORITES + 3; i++) list = addFavorite(list, { name: `P${i}`, lat: 25 + i * 0.5, lon: -95 });
    expect(list).toHaveLength(MAX_FAVORITES);
    expect(list[0].name).toBe("P3");
  });
  it("stores only name, position, and time zone", () => {
    const withExtras = { ...nash, id: "gps", secret: 1 } as Favorite;
    expect(addFavorite([], withExtras)).toEqual([nash]);
    expect(addFavorite([], { name: "No zone", lat: 1, lon: 2 })).toEqual([{ name: "No zone", lat: 1, lon: 2 }]);
  });
  it("rounds stored coordinates to about a metre", () => {
    expect(addFavorite([], { name: "Spot", lat: 37.29153547292737, lon: -85.24291992187501 })).toEqual([{ name: "Spot", lat: 37.29154, lon: -85.24292 }]);
  });
  it("round-trips through storage", () => {
    const list = addFavorite(addFavorite([], nash), nyc);
    expect(loadFavorites(JSON.stringify(list))).toEqual(list);
  });
  it("never throws on damaged storage, and discards bad entries", () => {
    for (const raw of [null, "", "not json", "{}", "5", '"x"']) expect(loadFavorites(raw)).toEqual([]);
    const messy = [nash, null, { name: "", lat: 1, lon: 1 }, { name: "Off the map", lat: 123, lon: 1 }, { name: "No coords" }, { name: "Bad zone", lat: 1, lon: 1, tz: 5 }];
    expect(loadFavorites(JSON.stringify(messy))).toEqual([nash]);
  });
  it("names a favorite without the 'Near' prefix", () => {
    expect(favoriteName("Near Nashville, TN")).toBe("Nashville, TN");
    expect(favoriteName("Little Rock, Arkansas")).toBe("Little Rock, Arkansas");
    expect(favoriteName("Current location")).toBe("Current location");
  });
});
