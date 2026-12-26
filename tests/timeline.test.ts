import { describe, expect, it } from "vitest";
import { buildFcstFrames, buildObsFrames, buildTimeline, hrrrLayer, nearestIndex, nowIndex } from "../src/lib/timeline";

const obs = new Date("2026-12-26T00:25:00Z");
const init = new Date("2026-12-25T22:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 16) + "Z";

describe("observed frames", () => {
  const f = buildObsFrames(obs);
  it("covers the previous 2 hours in 10-minute steps, oldest first, ending at the latest frame", () => {
    expect(f).toHaveLength(13);
    expect(iso(f[0].valid)).toBe("2026-12-25T22:25Z");
    expect(iso(f[12].valid)).toBe("2026-12-26T00:25Z");
  });
  it("names layers with UTC stamps across the date boundary", () => {
    expect(f[0].layer).toBe("ridge::USCOMP-N0Q-202612252225");
    expect(f[12].layer).toBe("ridge::USCOMP-N0Q-202612260025");
  });
});

describe("forecast frames", () => {
  const f = buildFcstFrames(obs, init);
  it("names layers by run time and zero-padded forecast minute", () => {
    expect(hrrrLayer(init, 150)).toBe("hrrr::REFD-F0150-202612252200");
    expect(hrrrLayer(init, 1080)).toBe("hrrr::REFD-F1080-202612252200");
  });
  it("starts strictly after the latest observation", () => {
    expect(iso(f[0].valid)).toBe("2026-12-26T00:30Z");
    expect(f[0].layer).toBe("hrrr::REFD-F0150-202612252200");
    expect(f.every((x) => x.valid > obs)).toBe(true);
  });
  it("ends at the last frame of the 18-hour run", () => {
    expect(iso(f[f.length - 1].valid)).toBe("2026-12-26T16:00Z");
  });
  it("is every 15 min to +3 h, every 30 min to +6 h, then hourly", () => {
    const gaps = f.slice(1).map((x, i) => (x.valid.getTime() - f[i].valid.getTime()) / 60_000);
    const lead = f.slice(1).map((x) => (x.valid.getTime() - obs.getTime()) / 60_000);
    gaps.forEach((g, i) => {
      if (lead[i] <= 180) expect(g).toBe(15);
      else if (lead[i] <= 360) expect(g).toBeLessThanOrEqual(30);
      else expect(g).toBeLessThanOrEqual(60);
    });
    expect(gaps[gaps.length - 1]).toBe(60);
  });
  it("is strictly increasing in time with unique layers", () => {
    for (let i = 1; i < f.length; i++) expect(f[i].valid > f[i - 1].valid).toBe(true);
    expect(new Set(f.map((x) => x.layer)).size).toBe(f.length);
  });
  it("is empty when the model run is too old to reach past now", () => {
    expect(buildFcstFrames(obs, new Date("2026-12-25T06:00:00Z"))).toHaveLength(0);
  });
});

describe("timeline", () => {
  const t = buildTimeline(obs, init);
  it("puts 'now' at the last observed frame, with forecast after it", () => {
    expect(nowIndex(t)).toBe(12);
    expect(t[12].kind).toBe("obs");
    expect(t[13].kind).toBe("fcst");
  });
  it("works without a forecast", () => {
    const only = buildTimeline(obs, null);
    expect(only).toHaveLength(13);
    expect(nowIndex(only)).toBe(12);
  });
  it("finds the frame nearest a given time", () => {
    expect(nearestIndex(t, new Date("2026-12-25T23:27:00Z"))).toBe(6);
    expect(nearestIndex(t, new Date("2027-01-01T00:00:00Z"))).toBe(t.length - 1);
    expect(nearestIndex(t, new Date("2020-01-01T00:00:00Z"))).toBe(0);
  });
});
