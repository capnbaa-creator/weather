import { describe, expect, it } from "vitest";
import { locateErrorText, nextAction } from "../src/lib/locate";

describe("nextAction (my-location button)", () => {
  it("starts when off, whatever else is true", () => {
    expect(nextAction(false, false, false)).toBe("start");
    expect(nextAction(false, true, true)).toBe("start");
  });
  it("recentres when on with a fix and the map has been moved away", () => {
    expect(nextAction(true, true, false)).toBe("recenter");
  });
  it("turns off when already centred on the pin", () => {
    expect(nextAction(true, true, true)).toBe("stop");
  });
  it("turns off when still searching, so a stuck search can be cancelled", () => {
    expect(nextAction(true, false, false)).toBe("stop");
  });
});

describe("locateErrorText", () => {
  it("explains each browser error in plain language", () => {
    expect(locateErrorText(1)).toContain("permission");
    expect(locateErrorText(2)).toContain("could not be determined");
    expect(locateErrorText(3)).toContain("timed out");
    expect(locateErrorText(99)).toBe("Location is not available.");
  });
});
