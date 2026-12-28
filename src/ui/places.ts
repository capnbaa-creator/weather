import { HOME, parseSearch, resultLabel, searchUrl, type Place, type PlacesState, type SearchResult } from "../lib/places";
import { createSheetFrame, el } from "./sheet";

export interface PlacesActions {
  followMe: () => void;                       // use the phone's position
  choose: (id: string) => void;               // "home" or a saved place id
  add: (place: Omit<Place, "id">) => void;    // save and switch to a new place
  addMapCentre: () => void;
  remove: (id: string) => void;
}

/** Sheet for picking the place whose weather is shown: current location, home, saved places, or a search. */
export function createPlacesSheet(root: HTMLElement, actions: PlacesActions) {
  let state: PlacesState = { saved: [], activeId: "home" };
  let following = false;
  let results: SearchResult[] | null = null;
  let searchNote = "";
  let searchSeq = 0;
  let timer: number | undefined;

  const frame = createSheetFrame(root, { title: "Places", sub: "", ranges: [], onRange: () => {}, onOpen: () => render(), onResize: () => {} });
  const list = el("div", "p-list");
  const search = el("div", "p-search");
  const input = el("input");
  input.type = "search";
  input.placeholder = "City or ZIP code (US)";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Search for a place");
  const found = el("div", "p-results");
  const centre = el("button", "p-action", "Use the centre of the map");
  centre.type = "button";
  search.append(el("h3", undefined, "Add a place"), input, found, centre);
  const foot = el("div", "f-foot", "Radar, alerts, fronts, and station reports cover the United States. Choosing Current location sends your coordinates to Open-Meteo and the National Weather Service to fetch the forecast and alerts. Saved places are stored only on this device.");
  frame.content.append(list, search, foot);

  const pick = (fn: () => void) => () => { fn(); frame.hide(); };

  function row(label: string, note: string, active: boolean, onPick: () => void, onRemove?: () => void): HTMLElement {
    const r = el("div", active ? "p-row active" : "p-row");
    const b = el("button", "p-pick");
    b.type = "button";
    b.setAttribute("aria-pressed", String(active));
    b.append(el("span", "p-name", label));
    if (note) b.append(el("span", "p-note", note));
    b.addEventListener("click", pick(onPick));
    r.append(b);
    if (onRemove) {
      const x = el("button", "p-remove", "✕");
      x.type = "button";
      x.setAttribute("aria-label", `Remove ${label}`);
      x.addEventListener("click", onRemove);
      r.append(x);
    }
    return r;
  }

  function renderResults() {
    found.replaceChildren();
    if (searchNote) found.append(el("p", "p-msg", searchNote));
    for (const r of results ?? []) {
      const b = el("button", "p-result");
      b.type = "button";
      b.append(el("span", "p-name", r.name), el("span", "p-note", r.detail));
      b.addEventListener("click", pick(() => actions.add({ name: resultLabel(r), lat: r.lat, lon: r.lon, tz: r.tz })));
      found.append(b);
    }
  }

  function render() {
    list.replaceChildren();
    list.append(row("Current location", following ? "Following your phone" : "Follows your phone as you move", following, actions.followMe));
    list.append(row(HOME.name, "Home", !following && state.activeId === "home", () => actions.choose("home")));
    for (const p of state.saved)
      list.append(row(p.name, "", !following && state.activeId === p.id, () => actions.choose(p.id), () => actions.remove(p.id)));
    renderResults();
  }

  async function runSearch(query: string) {
    const seq = ++searchSeq;
    searchNote = "Searching…";
    renderResults();
    try {
      const res = await fetch(searchUrl(query));
      if (!res.ok) throw new Error(String(res.status));
      const got = parseSearch(await res.json());
      if (seq !== searchSeq) return; // a newer search replaced this one
      results = got;
      searchNote = got.length ? "" : "No US place found by that name.";
    } catch {
      if (seq !== searchSeq) return;
      results = null;
      searchNote = "Search is unavailable right now. You can still use the centre of the map.";
    }
    renderResults();
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { searchSeq++; results = null; searchNote = ""; renderResults(); return; }
    timer = window.setTimeout(() => runSearch(q), 350);
  });
  centre.addEventListener("click", pick(actions.addMapCentre));

  return {
    open() { input.value = ""; results = null; searchNote = ""; frame.open(); },
    update(next: PlacesState, isFollowing: boolean, activeName: string) {
      state = next;
      following = isFollowing;
      frame.setSub(`Showing ${activeName}`);
      if (frame.isOpen()) render();
    },
  };
}
