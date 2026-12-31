import { afterEach, describe, expect, it, vi } from "vitest";
import { IEM, IEM_HOSTS, iemJson } from "../src/data/iem";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe("Mesonet address handling", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("uses the service's new address first and keeps the old one as a fallback", () => {
    expect(IEM_HOSTS).toEqual(["https://iem.weather.im", "https://mesonet.agron.iastate.edu"]);
    expect(IEM).toBe("https://iem.weather.im");
  });
  it("returns data from the first address when it answers, without contacting the second", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ok({ a: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await iemJson("/json/tms.json")).toEqual({ a: 1 });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://iem.weather.im/json/tms.json"]);
  });
  it("falls back to the next address when a request is blocked, as a refused redirect is", async () => {
    const fetchMock = vi.fn(async (url: string) => { if (url.startsWith("https://iem.weather.im")) throw new TypeError("Load failed"); return ok({ from: "old" }); });
    vi.stubGlobal("fetch", fetchMock);
    expect(await iemJson("/api/1/currents.json?station=MEM")).toEqual({ from: "old" });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://iem.weather.im/api/1/currents.json?station=MEM", "https://mesonet.agron.iastate.edu/api/1/currents.json?station=MEM"]);
  });
  it("falls back on an error status or an unreadable body", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("https://iem.weather.im") ? { ok: false, status: 503, json: async () => ({}) } : ok({ fine: true }))));
    expect(await iemJson("/x")).toEqual({ fine: true });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("https://iem.weather.im") ? { ok: true, status: 200, json: async () => { throw new SyntaxError("bad json"); } } : ok({ fine: true }))));
    expect(await iemJson("/x")).toEqual({ fine: true });
  });
  it("fails, rather than inventing data, when no address answers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed"); }));
    await expect(iemJson("/x")).rejects.toThrow("Load failed");
    await expect(iemJson("/x", undefined, [])).rejects.toThrow("No Mesonet address");
  });
  it("passes request options through", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ok({}));
    vi.stubGlobal("fetch", fetchMock);
    await iemJson("/x", { cache: "no-store" });
    expect(fetchMock.mock.calls[0][1]).toEqual({ cache: "no-store" });
  });
});
