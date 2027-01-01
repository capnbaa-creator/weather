import { describe, expect, it } from "vitest";
import { reconcileLayers, toggleWithDependencies } from "../src/ui/layers";

const REQ = { ptype: ["radar"], radar: undefined, satellite: undefined };

describe("layer dependencies", () => {
  it("turns on the required layer first when a dependent layer is turned on", () => {
    expect(toggleWithDependencies({ radar: false, ptype: false, satellite: false }, REQ, "ptype", true))
      .toEqual([{ id: "radar", on: true }, { id: "ptype", on: true }]);
  });
  it("leaves the required layer alone when it is already on", () => {
    expect(toggleWithDependencies({ radar: true, ptype: false }, REQ, "ptype", true)).toEqual([{ id: "ptype", on: true }]);
  });
  it("turns off dependents first when a required layer is turned off", () => {
    expect(toggleWithDependencies({ radar: true, ptype: true, satellite: true }, REQ, "radar", false))
      .toEqual([{ id: "ptype", on: false }, { id: "radar", on: false }]);
  });
  it("does not touch dependents that are already off, or unrelated layers", () => {
    expect(toggleWithDependencies({ radar: true, ptype: false, satellite: true }, REQ, "radar", false)).toEqual([{ id: "radar", on: false }]);
    expect(toggleWithDependencies({ radar: false, ptype: false, satellite: false }, REQ, "satellite", true)).toEqual([{ id: "satellite", on: true }]);
    expect(toggleWithDependencies({ radar: true, ptype: true }, REQ, "ptype", false)).toEqual([{ id: "ptype", on: false }]);
  });
  it("follows chains of requirements in both directions", () => {
    const chain = { c: ["b"], b: ["a"], a: undefined };
    expect(toggleWithDependencies({ a: false, b: false, c: false }, chain, "c", true).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(toggleWithDependencies({ a: true, b: true, c: true }, chain, "a", false).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
  it("does not loop forever on a circular requirement", () => {
    const loop = { a: ["b"], b: ["a"] };
    expect(toggleWithDependencies({ a: false, b: false }, loop, "a", true).map((x) => x.id).sort()).toEqual(["a", "b"]);
  });
});

describe("saved layer choices", () => {
  it("turns off a layer saved as on whose requirement is off", () => {
    expect(reconcileLayers({ radar: false, ptype: true, satellite: true }, REQ)).toEqual({ radar: false, ptype: false, satellite: true });
  });
  it("leaves consistent choices unchanged", () => {
    const ok = { radar: true, ptype: true, satellite: false };
    expect(reconcileLayers(ok, REQ)).toEqual(ok);
    expect(reconcileLayers({ radar: false, ptype: false }, REQ)).toEqual({ radar: false, ptype: false });
  });
  it("follows chains", () => {
    expect(reconcileLayers({ a: false, b: true, c: true }, { c: ["b"], b: ["a"], a: undefined })).toEqual({ a: false, b: false, c: false });
  });
});
