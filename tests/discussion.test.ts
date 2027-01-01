import { describe, expect, it } from "vitest";
import { parseDiscussion, sectionTitle } from "../src/data/discussion";
import afd from "./fixtures/nws_afd_meg.json";

describe("forecast discussion (saved Memphis discussion, 31 Dec 2026)", () => {
  const d = parseDiscussion(afd.productText, new Date(afd.issuanceTime));
  it("names the office and keeps the issue time", () => {
    expect(d.office).toBe("Memphis TN");
    expect(d.issued.toISOString()).toBe("2027-01-01T00:16:00.000Z");
  });
  it("splits the text into its titled sections, in order", () => {
    expect(d.sections.map((s) => s.title)).toEqual(["Key messages", "Discussion", "Aviation", "Fire weather", "Watches, warnings, and advisories"]);
  });
  it("marks the forecast reasoning as primary and the specialist sections as secondary", () => {
    expect(d.sections.map((s) => s.primary)).toEqual([true, true, false, false, false]);
  });
  it("reads key messages as bullets, rejoining lines that were wrapped", () => {
    const k = d.sections[0];
    expect(k.note).toBe("Issued at 615 PM CST Thu Dec 31 2026");
    expect(k.blocks).toHaveLength(3);
    expect(k.blocks.every((b) => b.kind === "bullet")).toBe(true);
    expect(k.blocks[0].text).toBe("Mild conditions are expected on New Year's Day with highs climbing into the 50s alongside a few light showers.");
  });
  it("rejoins hard-wrapped paragraphs into flowing text", () => {
    const disc = d.sections[1];
    expect(disc.blocks[0]).toEqual({ kind: "line", text: "(This afternoon through next Wednesday)" });
    const first = disc.blocks.find((b) => b.kind === "text")!;
    expect(first.text.startsWith("A pleasant day has presented itself this New Year's Eve with mostly clear skies")).toBe(true);
    expect(first.text).not.toContain("\n");
    expect(first.text.endsWith("temperatures in the 50s and 60s.")).toBe(true);
  });
  it("drops forecaster initials and section separators", () => {
    for (const s of d.sections) for (const b of s.blocks) { expect(b.text).not.toBe("CMB"); expect(b.text).not.toContain("&&"); }
  });
  it("keeps table-like lines separate", () => {
    const w = d.sections[4];
    expect(w.blocks.map((b) => b.text)).toEqual(["AR...None.", "MO...None.", "MS...None.", "TN...None."]);
    expect(w.blocks.every((b) => b.kind === "line")).toBe(true);
  });
  it("stops at the end-of-product marker", () => {
    expect(JSON.stringify(d)).not.toContain("PUBLIC FORECAST");
  });
});

describe("parseDiscussion rules", () => {
  const issued = new Date("2027-01-01T00:00:00Z");
  it("tidies section titles", () => {
    expect(sectionTitle("SHORT TERM")).toBe("Short term");
    expect(sectionTitle("HGX WATCHES/WARNINGS/ADVISORIES")).toBe("Watches, warnings, and advisories");
    expect(sectionTitle("PRELIMINARY POINT TEMPS/POPS")).toBe("Preliminary point temps/pops");
  });
  it("treats synopsis, near, short, and long term as primary", () => {
    const d = parseDiscussion(".SYNOPSIS...\nA.\n\n&&\n\n.SHORT TERM...\nB.\n\n.LONG TERM...\nC.\n\n.MARINE...\nD.\n\n.HYDROLOGY...\nE.\n", issued);
    expect(d.sections.map((s) => [s.title, s.primary])).toEqual([["Synopsis", true], ["Short term", true], ["Long term", true], ["Marine", false], ["Hydrology", false]]);
  });
  it("keeps text that follows a header on the same line", () => {
    const d = parseDiscussion(".SYNOPSIS...High pressure builds in.\nMore text here.\n", issued);
    expect(d.sections[0].blocks).toEqual([{ kind: "text", text: "High pressure builds in. More text here." }]);
  });
  it("skips empty sections", () => {
    expect(parseDiscussion(".UPDATE...\n\n&&\n\n.DISCUSSION...\nText.\n", issued).sections.map((s) => s.title)).toEqual(["Discussion"]);
  });
  it("presents free-form text with no section headers as a single section", () => {
    const text = "000\nFXUS64 KXXX 010000\nAFDXXX\n\nArea Forecast Discussion\nNational Weather Service Somewhere\n600 PM CST\n\nQuiet weather continues\nthrough the weekend.\n\n$$\n";
    const d = parseDiscussion(text, issued);
    expect(d.office).toBe("Somewhere");
    expect(d.sections).toEqual([{ title: "Discussion", note: "", blocks: [{ kind: "text", text: "Quiet weather continues through the weekend." }], primary: true }]);
  });
  it("returns no sections for empty text, without failing", () => {
    expect(parseDiscussion("", issued).sections).toEqual([]);
  });
});
