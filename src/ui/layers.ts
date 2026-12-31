import { el } from "./sheet";

export interface LayerItem { id: string; label: string; note?: string; on: boolean }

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
}

/** The stored choice if it is still one of the options, otherwise the default. */
export function readChoice(raw: string | null, options: { id: string }[], fallback: string): string {
  return raw !== null && options.some((o) => o.id === raw) ? raw : fallback;
}

export function createLayerMenu(button: HTMLButtonElement, panel: HTMLElement, items: LayerItem[], onChange: (id: string, on: boolean) => void, choice?: ChoiceGroup) {
  let saved: Record<string, boolean> = {};
  try { saved = readSavedLayers(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY)); localStorage.removeItem(OLD_KEY); } catch { /* storage unavailable: use defaults */ }
  const state = new Map(items.map((i) => [i.id, typeof saved[i.id] === "boolean" ? saved[i.id] : i.on]));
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
    box.addEventListener("change", () => {
      state.set(item.id, box.checked);
      try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(state))); } catch { /* not persisted */ }
      onChange(item.id, box.checked);
    });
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
