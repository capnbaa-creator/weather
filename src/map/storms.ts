import L from "leaflet";
import { cellLevel, motionText, trackCone, type CellLevel, type StormCell, type StormReport } from "../data/storms";
import { ageMinutes, formatTime } from "../lib/time";

// Shape and letter carry the meaning as well as color.
const CELL_STYLE: Record<CellLevel, { color: string; glyph: string; label: string }> = {
  tornado: { color: "#ff4d4d", glyph: "▼", label: "Rotation signature (possible tornado)" },
  rotation: { color: "#ff9d42", glyph: "◆", label: "Rotating storm" },
  hail: { color: "#e24d8b", glyph: "●", label: "Large hail likely" },
  strong: { color: "#ffd166", glyph: "●", label: "Strong cell" },
  weak: { color: "#9fb4c9", glyph: "", label: "Cell" },
};

const REPORT_STYLE: Record<string, { letter: string; color: string }> = {
  T: { letter: "T", color: "#ff4d4d" }, H: { letter: "H", color: "#e24d8b" }, G: { letter: "W", color: "#ffd166" }, D: { letter: "W", color: "#ffd166" },
  N: { letter: "W", color: "#c3ccd6" }, F: { letter: "F", color: "#4da3ff" }, E: { letter: "F", color: "#4da3ff" }, R: { letter: "R", color: "#4da3ff" },
  S: { letter: "S", color: "#ffffff" }, "5": { letter: "I", color: "#b9e3ff" },
};

// Keep popups clear of the controls laid over the map: place bar at the top left, buttons down the right.
const POPUP: L.PopupOptions = { className: "dark-popup", maxWidth: 250, autoPanPaddingTopLeft: [8, 150], autoPanPaddingBottomRight: [118, 16] };

const row = (key: string, value: string) => {
  const r = document.createElement("div");
  r.className = "s-row";
  const k = document.createElement("span"), v = document.createElement("span");
  k.className = "s-key"; k.textContent = key; v.textContent = value;
  r.append(k, v);
  return r;
};
const block = (cls: string, text: string) => { const e = document.createElement("div"); e.className = cls; e.textContent = text; return e; };

function cellPopup(c: StormCell): HTMLElement {
  const level = cellLevel(c), box = document.createElement("div");
  box.className = "s-pop";
  box.append(block("s-title", CELL_STYLE[level].label), block("s-sub", `Radar K${c.radar} · ${formatTime(c.time, new Date())} · ${ageMinutes(c.time, new Date())} min ago`));
  box.append(row("Moving", motionText(c)));
  if (c.maxDbz !== null) box.append(row("Peak reflectivity", `${Math.round(c.maxDbz)} dBZ`));
  if ((c.poh ?? 0) > 0 || (c.posh ?? 0) > 0) box.append(row("Hail", `${c.poh ?? 0}% any, ${c.posh ?? 0}% severe` + ((c.hailIn ?? 0) > 0 ? `, up to ${c.hailIn} in` : "")));
  if (c.vil !== null) box.append(row("VIL", `${c.vil} kg/m²`));
  if (c.mesoRank !== null) box.append(row("Rotation rank", String(c.mesoRank)));
  if (c.tvs) box.append(row("Vortex signature", "flagged"));
  box.append(block("s-note", "Automated radar detection. The shaded band is the projected path over the next 60 minutes at the current speed and heading; bars mark 15, 30, and 45 minutes. Its width follows the typical error of this kind of projection, so some storms will leave it."));
  return box;
}

function reportPopup(r: StormReport): HTMLElement {
  const box = document.createElement("div");
  box.className = "s-pop";
  box.append(block("s-title", r.label.charAt(0) + r.label.slice(1).toLowerCase() + (r.magnitude ? `: ${r.magnitude}` : "")), block("s-sub", `${formatTime(r.time, new Date())} · ${r.place}`));
  if (r.remark) box.append(block("s-text", r.remark));
  if (r.source) box.append(block("s-note", `Reported by: ${r.source}`));
  return box;
}

/** Storm cells with projected tracks. Weak cells are small dots without tracks, to limit clutter. */
export function createCellLayer(map: L.Map) {
  const group = L.layerGroup();
  let on = false;
  function update(cells: StormCell[]) {
    group.clearLayers();
    // Weakest first, so the most serious are drawn on top.
    const order: CellLevel[] = ["weak", "strong", "hail", "rotation", "tornado"];
    for (const c of [...cells].sort((a, b) => order.indexOf(cellLevel(a)) - order.indexOf(cellLevel(b)))) {
      const level = cellLevel(c), style = CELL_STYLE[level];
      if (level !== "weak") {
        const cone = trackCone(c);
        if (cone) {
          // A trapezoid from the cell to its 60-minute position, widening with time.
          const first = cone[0], last = cone[cone.length - 1];
          L.polygon([first.left, last.left, last.right, first.right], { color: style.color, weight: 1.5, opacity: 0.9, fillColor: style.color, fillOpacity: 0.14, interactive: false }).addTo(group);
          // Cross-bars at 15, 30, and 45 minutes.
          for (const edge of cone.slice(1, -1))
            L.polyline([edge.left, edge.right], { color: style.color, weight: 1, opacity: 0.8, interactive: false }).addTo(group);
        }
      }
      const icon = L.divIcon({
        className: `cell-marker ${level}`, html: level === "weak" ? "" : `<span style="color:${style.color}">${style.glyph}</span>`,
        iconSize: level === "weak" ? [16, 16] : [26, 26], iconAnchor: level === "weak" ? [8, 8] : [13, 13],
      });
      L.marker([c.lat, c.lon], { icon, title: style.label, keyboard: false, zIndexOffset: level === "weak" ? -200 : 300 })
        .bindPopup(() => cellPopup(c), POPUP)
        .addTo(group);
    }
  }
  return { update, setVisible(v: boolean) { on = v; if (v) group.addTo(map); else group.remove(); }, isOn: () => on };
}

/** Recent local storm reports, each a lettered marker. */
export function createReportLayer(map: L.Map) {
  const group = L.layerGroup();
  let on = false;
  function update(reports: StormReport[]) {
    group.clearLayers();
    for (const r of reports) {
      const s = REPORT_STYLE[r.type] ?? { letter: "•", color: "#c3ccd6" };
      const span = document.createElement("span");
      span.textContent = s.letter;
      span.style.color = s.color;
      const icon = L.divIcon({ className: "report-marker", html: span.outerHTML, iconSize: [20, 20], iconAnchor: [10, 10] });
      L.marker([r.lat, r.lon], { icon, title: r.label, keyboard: false })
        .bindPopup(() => reportPopup(r), POPUP)
        .addTo(group);
    }
  }
  return { update, setVisible(v: boolean) { on = v; if (v) group.addTo(map); else group.remove(); }, isOn: () => on };
}
