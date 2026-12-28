import type { AlertLevel, WxAlert } from "../data/alerts";
import { formatTime } from "../lib/time";
import { createSheetFrame, el } from "./sheet";

// Status colors are reserved for alert levels and always appear with an icon and a label.
export const LEVEL_STYLE: Record<AlertLevel, { label: string; icon: string; color: string; ink: string }> = {
  warning: { label: "WARNING", icon: "⚠", color: "#dc3c3d", ink: "#ffffff" },
  watch: { label: "WATCH", icon: "◉", color: "#f18a59", ink: "#0b0b0b" },
  advisory: { label: "ADVISORY", icon: "▲", color: "#fbb315", ink: "#0b0b0b" },
  statement: { label: "STATEMENT", icon: "ℹ", color: "#8b96a3", ink: "#0b0b0b" },
};

/** "until 8:00 PM CST", or "from Sun 5:00 AM CST until Sun 11:00 AM CST" for one that has not begun. */
export function timingText(a: WxAlert, now: Date): string {
  const until = a.ends ? `until ${formatTime(a.ends, now)}` : "until further notice";
  return a.onset && a.onset.getTime() > now.getTime() ? `from ${formatTime(a.onset, now)} ${until}` : until;
}

export interface AlertState {
  here: WxAlert[];    // in effect at the home point
  region: WxAlert[];  // anywhere in the region (includes `here`)
  failed: boolean;    // the last update failed: absence of alerts is NOT confirmed
  updated: Date | null;
}

/** Banner for alerts at the home point, plus a sheet listing everything in the region. */
export function createAlertsUi(banner: HTMLButtonElement, button: HTMLButtonElement, sheetRoot: HTMLElement) {
  let placeName = "", regionName = "";
  let state: AlertState = { here: [], region: [], failed: false, updated: null };
  let focusId: string | null = null;

  const frame = createSheetFrame(sheetRoot, {
    title: "Alerts", sub: "", ranges: [],
    onRange: () => {}, onOpen: () => renderSheet(), onResize: () => {},
  });
  const list = el("div", "a-list");
  const foot = el("div", "f-foot", "Official watches, warnings, and advisories from the National Weather Service. This app is not a substitute for a weather radio or emergency alerts on your phone.");
  frame.content.append(list, foot);

  const chip = (level: AlertLevel) => {
    const s = LEVEL_STYLE[level];
    const c = el("span", "a-chip", `${s.icon} ${s.label}`);
    c.style.background = s.color;
    c.style.color = s.ink;
    return c;
  };

  function card(a: WxAlert, now: Date): HTMLElement {
    const d = el("details", "a-card");
    d.dataset.id = a.id;
    d.style.borderLeftColor = LEVEL_STYLE[a.level].color;
    const sum = el("summary");
    const top = el("div", "a-top");
    top.append(chip(a.level), el("span", "a-event", a.event));
    sum.append(top, el("div", "a-time", timingText(a, now)));
    if (a.hazards.length) sum.append(el("div", "a-hazards", a.hazards.join(" · ")));
    sum.append(el("div", "a-area", a.area));
    d.append(sum);
    if (a.headline) d.append(el("p", "a-headline", a.headline));
    if (a.description) d.append(el("p", "a-text", a.description));
    if (a.instruction) d.append(el("h4", undefined, "What to do"), el("p", "a-text", a.instruction));
    if (a.sender) d.append(el("p", "a-sender", a.sender));
    if (a.id === focusId) d.open = true;
    return d;
  }

  function renderSheet() {
    const now = new Date();
    frame.status.textContent = state.failed
      ? `Alert update failed${state.updated ? ` · last checked ${formatTime(state.updated, now)}` : ""}. Alerts may be missing.`
      : state.updated ? `Checked ${formatTime(state.updated, now)}` : "Checking…";
    frame.status.classList.toggle("error", state.failed);
    list.replaceChildren();
    const hereIds = new Set(state.here.map((a) => a.id));
    const elsewhere = state.region.filter((a) => !hereIds.has(a.id));
    const section = (title: string, alerts: WxAlert[], empty: string) => {
      list.append(el("h3", undefined, title));
      if (!alerts.length) list.append(el("p", "a-none", empty));
      for (const a of alerts) list.append(card(a, now));
    };
    const none = state.failed ? "Could not be checked." : "None in effect.";
    section(`At ${placeName}`, state.here, state.updated || state.failed ? none : "Checking…");
    section(regionName ? `Elsewhere in ${regionName}` : "Elsewhere nearby", elsewhere, state.updated || state.failed ? none : "Checking…");
    if (focusId) list.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: "start" });
  }

  function renderBanner() {
    const now = new Date();
    banner.replaceChildren();
    const top = state.here[0];
    if (top) {
      const s = LEVEL_STYLE[top.level];
      banner.hidden = false;
      banner.style.background = s.color;
      banner.style.color = s.ink;
      const more = state.here.length > 1 ? ` · +${state.here.length - 1} more` : "";
      banner.append(el("span", "a-icon", s.icon), el("span", "a-banner-text", `${top.event} ${timingText(top, now)}${more}`), el("span", "a-go", "›"));
    } else if (state.failed) {
      // Never let a failed check look like "no alerts".
      banner.hidden = false;
      banner.style.background = "#26303b";
      banner.style.color = "#ffb454";
      banner.append(el("span", "a-icon", "?"), el("span", "a-banner-text", "Alert status unavailable"), el("span", "a-go", "›"));
    } else {
      banner.hidden = true;
    }
    // The banner wraps rather than truncating the end time; shift the controls below it by its real height.
    document.body.style.setProperty("--banner", `${banner.hidden ? 0 : banner.offsetHeight}px`);
    const n = state.region.length;
    button.textContent = state.failed && !n ? "Alerts ?" : n ? `Alerts ${n}` : "Alerts";
    button.classList.toggle("active", n > 0);
  }

  function open(id: string | null = null) {
    focusId = id;
    frame.open();
  }
  banner.addEventListener("click", () => open(state.here[0]?.id ?? null));
  button.addEventListener("click", () => open());

  return {
    open,
    /** Name the place and region the alerts are for (region is a list of state codes). */
    setPlace(place: string, region: string) {
      placeName = place;
      regionName = region;
      frame.setSub(region ? `${place} and ${region}` : place);
      if (frame.isOpen()) renderSheet();
    },
    update(next: AlertState) {
      state = next;
      renderBanner();
      if (frame.isOpen()) renderSheet();
    },
  };
}
