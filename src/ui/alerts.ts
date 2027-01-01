import type { AlertLevel, WxAlert } from "../data/alerts";
import { outlookText, riskInfo, type PointOutlook } from "../data/outlooks";
import { formatTime, weekdayName } from "../lib/time";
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
  let jumpToFocus = false;          // scroll to the focused alert on the next draw only
  let openIds = new Set<string>();   // alerts the reader has expanded
  let outlooks: PointOutlook[] | "loading" | "failed" = "loading";

  const frame = createSheetFrame(sheetRoot, {
    title: "Alerts", sub: "", ranges: [],
    onRange: () => {}, onOpen: () => renderSheet(), onResize: () => {},
  });
  const list = el("div", "a-list");
  const foot = el("div", "f-foot", "Official watches, warnings, and advisories from the National Weather Service. This app is not a substitute for a weather radio or emergency alerts on your phone.");
  // Order: alerts at the place, then outlooks for the place, then alerts elsewhere, so the long
  // regional list never pushes this place's information off the screen.
  const outlookBox = el("div", "a-outlooks"), elsewhereList = el("div", "a-list");
  frame.content.append(list, outlookBox, elsewhereList, foot);

  const OUTLOOK_TITLE = { C: "Severe storms (Storm Prediction Center)", E: "Excessive rainfall (Weather Prediction Center)", F: "Fire weather (Storm Prediction Center)" };

  /** Forecaster outlooks for the place: lower-urgency than alerts, looking days ahead. */
  function renderOutlooks() {
    outlookBox.replaceChildren(el("h3", undefined, `Outlooks for ${placeName}`));
    if (outlooks === "loading") { outlookBox.append(el("p", "a-none", "Checking…")); return; }
    if (outlooks === "failed") { outlookBox.append(el("p", "a-none", "Could not be checked.")); return; }
    if (!outlooks.length) { outlookBox.append(el("p", "a-none", "This place is outside every severe storm and excessive rainfall outlook area for the days ahead.")); return; }
    const now = new Date();
    let lastType = "";
    for (const o of outlooks) {
      if (o.type !== lastType) { outlookBox.append(el("h4", undefined, OUTLOOK_TITLE[o.type])); lastType = o.type; }
      const row = el("div", "a-outlook");
      const info = riskInfo(o.type, o.level);
      const key = el("span", "a-risk");
      key.style.background = info?.color ?? "#8b96a3";
      // The outlook day runs from about 6 AM to 6 AM Central; name it by the day it starts.
      const when = o.start.getTime() <= now.getTime() ? `Now, until ${formatTime(o.end, now)}` : `${weekdayName(o.start)} (day ${o.day})`;
      row.append(key, el("span", "a-when", when), el("span", "a-what", outlookText(o)));
      outlookBox.append(row);
    }
  }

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
    if (a.id === focusId || openIds.has(a.id)) d.open = true;
    return d;
  }

  function renderSheet() {
    const now = new Date();
    frame.status.textContent = state.failed
      ? `Alert update failed${state.updated ? ` · last checked ${formatTime(state.updated, now)}` : ""}. Alerts may be missing.`
      : state.updated ? `Checked ${formatTime(state.updated, now)}` : "Checking…";
    frame.status.classList.toggle("error", state.failed);
    // A refresh arrives every two minutes: keep whatever the reader has opened, and their scroll position.
    openIds = new Set([...sheetRoot.querySelectorAll<HTMLDetailsElement>("details[open][data-id]")].map((d) => d.dataset.id!));
    const scrollTop = sheetRoot.scrollTop, contentTop = frame.content.scrollTop;
    list.replaceChildren();
    elsewhereList.replaceChildren();
    const hereIds = new Set(state.here.map((a) => a.id));
    const elsewhere = state.region.filter((a) => !hereIds.has(a.id));
    const section = (into: HTMLElement, title: string, alerts: WxAlert[], empty: string) => {
      into.append(el("h3", undefined, title));
      if (!alerts.length) into.append(el("p", "a-none", empty));
      for (const a of alerts) into.append(card(a, now));
    };
    const none = state.failed ? "Could not be checked." : "None in effect.";
    section(list, `At ${placeName}`, state.here, state.updated || state.failed ? none : "Checking…");
    section(elsewhereList, regionName ? `Elsewhere in ${regionName}` : "Elsewhere nearby", elsewhere, state.updated || state.failed ? none : "Checking…");
    renderOutlooks();
    if (focusId && jumpToFocus) {
      // Only when the sheet is opened on a particular alert; later refreshes leave the view alone.
      (list.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusId)}"]`) ?? elsewhereList.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusId)}"]`))?.scrollIntoView({ block: "start" });
      jumpToFocus = false;
    } else {
      sheetRoot.scrollTop = scrollTop;
      frame.content.scrollTop = contentTop;
    }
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
    jumpToFocus = id !== null;
    openIds = new Set();
    sheetRoot.querySelectorAll<HTMLDetailsElement>("details[open][data-id]").forEach((d) => { d.open = false; }); // start fresh each time the sheet opens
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
    setOutlooks(next: PointOutlook[] | "loading" | "failed") {
      outlooks = next;
      if (frame.isOpen()) renderOutlooks();
    },
    update(next: AlertState) {
      state = next;
      renderBanner();
      if (frame.isOpen()) renderSheet();
    },
  };
}
