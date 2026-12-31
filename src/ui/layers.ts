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
export function createLayerMenu(button: HTMLButtonElement, panel: HTMLElement, items: LayerItem[], onChange: (id: string, on: boolean) => void) {
  let saved: Record<string, boolean> = {};
  try { saved = readSavedLayers(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY)); localStorage.removeItem(OLD_KEY); } catch { /* storage unavailable: use defaults */ }
  const state = new Map(items.map((i) => [i.id, typeof saved[i.id] === "boolean" ? saved[i.id] : i.on]));
  if (Object.keys(saved).length) { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(state))); } catch { /* not persisted */ } }

  panel.replaceChildren(el("div", "ly-title", "Map layers"));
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

  return { isOn: (id: string) => state.get(id) ?? false };
}
