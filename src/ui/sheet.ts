/** Small DOM helper: text is always set via textContent, never parsed as HTML. */
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/**
 * Common frame for a full-screen sheet: title, close button, one row of range
 * filters above the content they scope, and a status line.
 */
export function createSheetFrame(root: HTMLElement, opts: {
  title: string; sub: string; ranges: string[];
  onRange: (index: number) => void; onOpen: () => void; onResize: () => void;
}) {
  root.replaceChildren();
  const head = el("div", "f-head");
  const titleBox = el("div");
  const sub = el("div", "f-sub", opts.sub);
  titleBox.append(el("div", "f-title", opts.title), sub);
  const close = el("button", "f-close", "✕");
  close.type = "button";
  close.setAttribute("aria-label", `Close ${opts.title.toLowerCase()}`);
  head.append(titleBox, close);

  const filters = el("div", "f-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Time range");
  const buttons = opts.ranges.map((label, i) => {
    const b = el("button", "f-range", label);
    b.type = "button";
    b.addEventListener("click", () => { setRange(i); opts.onRange(i); });
    filters.append(b);
    return b;
  });
  const setRange = (index: number) => buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
  setRange(0);
  filters.hidden = !buttons.length;

  const status = el("div", "f-status");
  const content = el("div", "f-content");
  root.append(head, filters, status, content);

  const isOpen = () => !root.hidden;
  function open() {
    root.hidden = false;
    document.body.classList.add("sheet-open");
    opts.onOpen();
  }
  function hide() {
    root.hidden = true;
    if (!document.querySelector(".sheet:not([hidden])")) document.body.classList.remove("sheet-open");
  }
  close.addEventListener("click", hide);
  window.addEventListener("resize", () => { if (isOpen()) opts.onResize(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) hide(); });

  return { status, content, open, hide, isOpen, setSub: (text: string) => { sub.textContent = text; } };
}
