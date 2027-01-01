// The Area Forecast Discussion: the local NWS office's written reasoning behind its forecast.

const BASE = "https://api.weather.gov";

export interface DiscussionBlock { kind: "text" | "bullet" | "line"; text: string }
export interface DiscussionSection {
  title: string;
  note: string;                 // e.g. "Issued at 615 PM CST Thu Dec 31 2026", or ""
  blocks: DiscussionBlock[];
  primary: boolean;             // the forecast reasoning itself, as opposed to aviation, marine, and similar
}
export interface ForecastDiscussion { office: string; issued: Date; sections: DiscussionSection[] }

const PRIMARY = /^(KEY MESSAGES|WHAT HAS CHANGED|SYNOPSIS|UPDATE|DISCUSSION|NEAR TERM|SHORT TERM|LONG TERM|MESOSCALE)/;

/** "KEY MESSAGES" -> "Key messages"; "MEG WATCHES/WARNINGS/ADVISORIES" -> "Watches, warnings, and advisories". */
export function sectionTitle(raw: string): string {
  const t = raw.trim();
  if (/WATCHES\/WARNINGS\/ADVISORIES$/.test(t)) return "Watches, warnings, and advisories";
  return t.charAt(0) + t.slice(1).toLowerCase();
}

/** Turn one section's hard-wrapped text into paragraphs, bullets, and stand-alone lines. */
function parseBlocks(body: string): { note: string; blocks: DiscussionBlock[] } {
  const blocks: DiscussionBlock[] = [];
  let note = "";
  for (const chunk of body.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() && l.trim() !== "&&");
    let para: string[] = [];
    const flush = () => { if (para.length) { blocks.push({ kind: "text", text: para.join(" ") }); para = []; } };
    for (const line of lines) {
      const t = line.trim();
      // The issue line opens a section, possibly after a parenthetical line naming the period covered.
      if (/^Issued at /i.test(t) && !note && !para.length && blocks.every((b) => b.kind === "line")) { note = t; continue; }
      if (/^[-*] /.test(t)) { flush(); blocks.push({ kind: "bullet", text: t.slice(2) }); continue; }
      // A wrapped bullet continues on indented lines.
      if (/^\s{2,}\S/.test(line) && !para.length && blocks.length && blocks[blocks.length - 1].kind === "bullet") { blocks[blocks.length - 1].text += ` ${t}`; continue; }
      // Table-like lines ("AR...None.") and parenthetical period lines stand alone.
      if (/^[A-Z]{2,3}\.\.\./.test(t) || /^\(.*\)$/.test(t)) { flush(); blocks.push({ kind: "line", text: t }); continue; }
      para.push(t);
    }
    flush();
  }
  // Drop a trailing forecaster signature such as "CMB" or "JAB/CB".
  while (blocks.length && blocks[blocks.length - 1].kind === "text" && /^[A-Z/ ]{2,12}$/.test(blocks[blocks.length - 1].text)) blocks.pop();
  return { note, blocks };
}

/** Parse the text of an Area Forecast Discussion into titled sections. */
export function parseDiscussion(text: string, issued: Date): ForecastDiscussion {
  const body = text.replace(/\r/g, "").split(/^\$\$\s*$/m)[0];
  const office = /^National Weather Service (.+)$/m.exec(body)?.[1].trim() ?? "";
  const header = /^\.([A-Z][A-Z0-9 /'&-]*?)\.\.\.[ \t]*(.*)$/gm;
  const marks: { title: string; start: number; bodyStart: number; first: string }[] = [];
  for (let m = header.exec(body); m; m = header.exec(body)) marks.push({ title: m[1], start: m.index, bodyStart: m.index + m[0].length, first: m[2] });

  const sections: DiscussionSection[] = [];
  if (!marks.length) {
    // An office that writes free-form text: present it whole rather than lose it.
    const { note, blocks } = parseBlocks(body.split("\n").slice(7).join("\n"));
    if (blocks.length) sections.push({ title: "Discussion", note, blocks, primary: true });
  }
  marks.forEach((mk, i) => {
    const rest = body.slice(mk.bodyStart, i + 1 < marks.length ? marks[i + 1].start : body.length).replace(/^\n/, "");
    const raw = (mk.first ? `${mk.first}\n` : "") + rest;
    const { note, blocks } = parseBlocks(raw);
    if (blocks.length) sections.push({ title: sectionTitle(mk.title), note, blocks, primary: PRIMARY.test(mk.title) });
  });
  return { office, issued, sections };
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { Accept: "application/ld+json" } });
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  return res.json();
}

/** The latest discussion from a forecast office, given its three-letter identifier (for example "MEG"). */
export async function fetchDiscussion(office: string): Promise<ForecastDiscussion> {
  if (!/^[A-Z]{3}$/.test(office)) throw new Error("Unknown forecast office");
  const list = await getJson(`${BASE}/products/types/AFD/locations/${office}`);
  const id = list?.["@graph"]?.[0]?.id;
  if (typeof id !== "string") throw new Error("No discussion available");
  const product = await getJson(`${BASE}/products/${encodeURIComponent(id)}`);
  const issued = new Date(product?.issuanceTime);
  if (typeof product?.productText !== "string" || isNaN(issued.getTime())) throw new Error("Bad discussion");
  return parseDiscussion(product.productText, issued);
}
