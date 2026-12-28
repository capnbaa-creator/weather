import { describe, expect, it } from "vitest";
import { locateErrorText, nextAction, visibleCentreY } from "../src/lib/locate";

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

describe("locateErrorText for a refused request", () => {
  it("points at the site setting when the site itself is not allowed", () => {
    expect(locateErrorText(1, "denied")).toContain("Allow location for this site");
    expect(locateErrorText(1, "prompt")).toContain("Allow location for this site");
  });
  it("points at the device setting when the site is allowed but the request is still refused", () => {
    expect(locateErrorText(1, "granted")).toContain("device is blocking location");
    expect(locateErrorText(1, "granted")).not.toContain("for this site in");
  });
  it("gives the iPhone settings path on iOS, and both places to check when the cause is unknown", () => {
    const both = locateErrorText(1, "unknown", true);
    expect(both).toContain("Privacy & Security > Location Services");
    expect(both).toContain("Safari Websites");
    expect(both).toContain("Website Settings");
    const deviceOnly = locateErrorText(1, "granted", true);
    expect(deviceOnly).toContain("Safari Websites");
    expect(deviceOnly).not.toContain("Website Settings");
  });
  it("does not change the other errors", () => {
    expect(locateErrorText(3, "granted", true)).toContain("timed out");
  });
});

describe("visibleCentreY", () => {
  it("is the middle of the uncovered area, about a third down on a phone with the forecast strip showing", () => {
    expect(visibleCentreY(660, 0, 250)).toBe(205);
    expect(visibleCentreY(660, 0, 250) / 660).toBeCloseTo(0.31, 2);
  });
  it("accounts for an alert banner at the top", () => {
    expect(visibleCentreY(660, 48, 250)).toBe(229);
  });
  it("is the true centre when nothing is covered", () => {
    expect(visibleCentreY(800, 0, 0)).toBe(400);
  });
  it("falls back to the true centre when almost nothing is left uncovered", () => {
    expect(visibleCentreY(400, 50, 300)).toBe(200);
  });
});
