import { el } from "./sheet";

/** `requires` lists other layers this one cannot show anything without. */
export interface LayerItem { id: string; label: string; note?: string; on: boolean; requires?: string[] }

type Requirements = Record<string, string[] | undefined>;

/**
 * The layers to switch when the user turns one on or off, in the order to apply them.
 * Turning a layer on first turns on whatever it requires; turning one off first turns off
 * whatever depends on it, so a checked box never sits there doing nothing.
 */
export function toggleWithDependencies(state: Record<string, boolean>, requires: Requirements, id: string, on: boolean): { id: string; on: boolean }[] {
  const changes: { id: string; on: boolean }[] = [];
  const seen = new Set<string>();
  const visit = (target: string) => {
    if (seen.has(target)) return; // guards against a circular requirement
    seen.add(target);
    const related = on ? requires[target] ?? [] : Object.keys(requires).filter((k) => requires[k]?.includes(target));
    for (const r of related) visit(r);
    if (target === id || state[target] !== on) changes.push({ id: target, on });
  };
  visit(id);
  return changes;
}

/** Saved choices made consistent: a layer whose requirement is off is turned off too. */
export function reconcileLayers(state: Record<string, boolean>, requires: Requirements): Record<string, boolean> {
  const out = { ...state };
  for (let pass = 0; pass < Object.keys(out).length; pass++) {
    let changed = false;
    for (const id of Object.keys(out)) {
      if (out[id] && (requires[id] ?? []).some((r) => !out[r])) { out[id] = false; changed = true; }
    }
    if (!changed) break;
  }
  return out;
}

const KEY = "weather.layers.v2";
const OLD_KEY = "weather.layers.v1";

/**
 * Stored layer choices. Choices saved by the previous version are carried over, except alert
 * areas, which are now off unless turned on again.
 */
export function readSavedLayers(current: string | null, previous: string | null): Record<string, boolean> {
  const parse = (raw: string | null): Record<string, boolean> | null => {
    try { const j = JSON.parse(raw ?? "null"); return j && typeof j === "object" && !Array.isArray(j) ? j : null; } catch { return null; }
  };
  const now = parse(current);
  if (now) return now;
  const old = parse(previous);
  return old ? { ...old, warnings: false } : {};
}

/** Small menu of map layer toggles. Choices persist on this device. */
export interface ChoiceGroup {
  title: string;
  storageKey: string;
  options: { id: string; label: string; note?: string }[];
  initial: string;
  onChoose: (id: string) => void;
  /** Layers that choosing any option turns on, because the choice shows nothing without them. */
  requires?: string[];
}

/** The stored choice if it is still one of the options, otherwise the default. */
export function readChoice(raw: string | null, options: { id: string }[], fallback: string): string {
  return raw !== null && options.some((o) => o.id === raw) ? raw : fallback;
}

export function createLayerMenu(button: HTMLButtonElement, panel: HTMLElement, items: LayerItem[], onChange: (id: string, on: boolean) => void, choice?: ChoiceGroup) {
  let saved: Record<string, boolean> = {};
  try { saved = readSavedLayers(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY)); localStorage.removeItem(OLD_KEY); } catch { /* storage unavailable: use defaults */ }
  const requires: Requirements = Object.fromEntries(items.map((i) => [i.id, i.requires]));
  const state = new Map(Object.entries(reconcileLayers(Object.fromEntries(items.map((i) => [i.id, typeof saved[i.id] === "boolean" ? saved[i.id] : i.on])), requires)));
  const boxes = new Map<string, HTMLInputElement>();
  /** Switch a layer and everything its dependencies call for, keeping the checkboxes and saved choices in step. */
  const setLayer = (id: string, on: boolean) => {
    for (const c of toggleWithDependencies(Object.fromEntries(state), requires, id, on)) {
      state.set(c.id, c.on);
      const box = boxes.get(c.id);
      if (box) box.checked = c.on;
      onChange(c.id, c.on);
    }
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(state))); } catch { /* not persisted */ }
  };
  if (Object.keys(saved).length) { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(state))); } catch { /* not persisted */ } }

  panel.replaceChildren();
  let chosen = choice?.initial ?? "";
  if (choice) {
    try { chosen = readChoice(localStorage.getItem(choice.storageKey), choice.options, choice.initial); } catch { /* storage unavailable */ }
    panel.append(el("div", "ly-title", choice.title));
    for (const o of choice.options) {
      const row = el("label", "ly-row");
      const radio = el("input");
      radio.type = "radio";
      radio.name = choice.storageKey;
      radio.checked = o.id === chosen;
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        chosen = o.id;
        try { localStorage.setItem(choice.storageKey, o.id); } catch { /* not persisted */ }
        for (const r of choice.requires ?? []) if (!state.get(r)) setLayer(r, true);
        choice.onChoose(o.id);
      });
      const text = el("span", "ly-text");
      text.append(el("span", undefined, o.label));
      if (o.note) text.append(el("span", "ly-note", o.note));
      row.append(radio, text);
      panel.append(row);
    }
  }
  panel.append(el("div", "ly-title", "Map layers"));
  for (const item of items) {
    const row = el("label", "ly-row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = state.get(item.id)!;
    boxes.set(item.id, box);
    box.addEventListener("change", () => setLayer(item.id, box.checked));
    const text = el("span", "ly-text");
    text.append(el("span", undefined, item.label));
    if (item.note) text.append(el("span", "ly-note", item.note));
    row.append(box, text);
    panel.append(row);
  }

  const setOpen = (open: boolean) => { panel.hidden = !open; button.setAttribute("aria-expanded", String(open)); };
  button.addEventListener("click", (e) => { e.stopPropagation(); setOpen(panel.hidden !== false); });
  panel.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => setOpen(false));
  setOpen(false);

  return { isOn: (id: string) => state.get(id) ?? false, choice: () => chosen };
}
