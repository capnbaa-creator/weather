import { describe, expect, it } from "vitest";
import { keyIndex } from "../src/lib/keys";

describe("which map key is in view", () => {
  const offsets = [0, 340, 680];
  it("is the first key before any swipe", () => { expect(keyIndex(0, offsets)).toBe(0); });
  it("follows the swipe to the nearest key", () => {
    expect(keyIndex(150, offsets)).toBe(0);
    expect(keyIndex(200, offsets)).toBe(1);
    expect(keyIndex(340, offsets)).toBe(1);
    expect(keyIndex(600, offsets)).toBe(2);
    expect(keyIndex(9999, offsets)).toBe(2);
  });
  it("handles a single key or none", () => {
    expect(keyIndex(50, [0])).toBe(0);
    expect(keyIndex(0, [])).toBe(0);
  });
});
