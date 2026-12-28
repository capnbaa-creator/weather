import { HOME, parseSearch, resultLabel, searchUrl, type Favorite, type Place, type SearchResult } from "../lib/places";
import { createSheetFrame, el } from "./sheet";

export interface PlacesActions {
  currentLocation: () => void;                       // back to the phone's position
  home: () => void;
  pick: (place: Omit<Place, "id">) => void;          // a search result or a favorite
  removeFavorite: (favorite: Favorite) => void;
}

/** Sheet for jumping to a place: current location, home, a favorite, or a searched city. */
export function createPlacesSheet(root: HTMLElement, actions: PlacesActions) {
  let activeId = "";
  let favorites: Favorite[] = [];
  let activeFavorite: Favorite | null = null;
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
  search.append(el("h3", undefined, "Go to a place"), input, found);
  const foot = el("div", "f-foot", "You can also move the map so the crosshair is over a spot and tap the crosshair button. To keep a place, tap the star beside its name on the map; only starred places are saved, and only on this device. The app opens on your current location each time. Radar, alerts, fronts, and station reports cover the United States. The coordinates of the place shown are sent to Open-Meteo and the National Weather Service to fetch its forecast and alerts.");
  frame.content.append(list, search, foot);

  const go = (fn: () => void) => () => { fn(); frame.hide(); };

  function row(label: string, note: string, active: boolean, onPick: () => void, onRemove?: () => void): HTMLElement {
    const r = el("div", active ? "p-row active" : "p-row");
    const b = el("button", "p-pick");
    b.type = "button";
    b.setAttribute("aria-pressed", String(active));
    b.append(el("span", "p-name", label));
    if (note) b.append(el("span", "p-note", note));
    b.addEventListener("click", go(onPick));
    r.append(b);
    if (onRemove) {
      const x = el("button", "p-remove", "✕");
      x.type = "button";
      x.setAttribute("aria-label", `Remove ${label} from favorites`);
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
      b.addEventListener("click", go(() => actions.pick({ name: resultLabel(r), lat: r.lat, lon: r.lon, tz: r.tz })));
      found.append(b);
    }
  }

  function render() {
    list.replaceChildren(
      row("Current location", "Follows your phone as you move", activeId === "gps", actions.currentLocation),
      row(HOME.name, "Home", activeId !== "gps" && !activeFavorite && activeId === "home", actions.home),
      el("h3", undefined, "Favorites"),
    );
    if (!favorites.length) list.append(el("p", "p-msg", "None yet. Tap the star beside a place name on the map to save it."));
    for (const f of favorites)
      list.append(row(f.name, "", activeId !== "gps" && activeFavorite === f, () => actions.pick({ name: f.name, lat: f.lat, lon: f.lon, tz: f.tz }), () => actions.removeFavorite(f)));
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
      searchNote = "Search is unavailable right now. You can still move the map and tap the crosshair button.";
    }
    renderResults();
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { searchSeq++; results = null; searchNote = ""; renderResults(); return; }
    timer = window.setTimeout(() => runSearch(q), 350);
  });

  return {
    open() { input.value = ""; results = null; searchNote = ""; frame.open(); },
    update(shownId: string, shownName: string, favs: Favorite[], shownFavorite: Favorite | null) {
      activeId = shownId;
      favorites = favs;
      activeFavorite = shownFavorite;
      frame.setSub(`Showing ${shownName}`);
      if (frame.isOpen()) render();
    },
  };
}
