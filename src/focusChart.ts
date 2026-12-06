// The Focus tab's split of focus time: a donut with the total in the middle, beside ranked bars that
// name each part with its time and share (the bars are the donut's legend, so nothing rests on colour
// alone), and columns by day or week stacked by the same parts. Pointing at, focusing or tapping a part
// in either lights it in both.

import { arcs, FocusSplit, OTHER, percents, ringPath } from "./focusSplit";
import { minutesText } from "./timeTrack";

/** A part's colour: one of five validated series colours (styles.css), or Other's grey. */
export const partColor = (slot: number | null) => (slot === null ? "var(--brewin-series-other)" : `var(--brewin-series-${slot + 1})`);

const time = (m: number) => minutesText(Math.round(m)) || "0m";

export function renderFocusSplit(parent: HTMLElement, split: FocusSplit, label: (key: string, other?: number) => string): void {
  const wrap = parent.createDiv({ cls: "brewin-focus-split" });
  const pct = percents(split.parts.map((p) => p.minutes));

  const S = 120;
  const svg = wrap.createSvg("svg", { cls: "brewin-focus-donut", attr: { viewBox: `0 0 ${S} ${S}`, role: "img" } });
  svg.createSvg("title").textContent =
    `${time(split.total)} of focus time: ` + split.parts.map((p, i) => `${label(p.key, p.other)} ${pct[i]}%`).join(", ");
  const slices: SVGPathElement[] = [];
  arcs(split.parts.map((p) => p.minutes), 2.5).forEach(([a0, a1], i) => {
    const p = split.parts[i];
    const path = svg.createSvg("path", { cls: "brewin-focus-slice", attr: { d: ringPath(S / 2, S / 2, 40, 58, a0, a1), "aria-hidden": "true" } });
    path.style.fill = partColor(p.slot);
    path.createSvg("title").textContent = `${label(p.key, p.other)}: ${time(p.minutes)} · ${pct[i]}%`;
    slices.push(path);
  });
  svg.createSvg("text", { cls: "brewin-focus-donut-num", attr: { x: S / 2, y: S / 2 - 1, "text-anchor": "middle" } }).textContent = time(split.total);
  svg.createSvg("text", { cls: "brewin-focus-donut-cap", attr: { x: S / 2, y: S / 2 + 13, "text-anchor": "middle" } }).textContent = "focused";

  const list = wrap.createDiv({ cls: "brewin-focus-list" });
  const max = Math.max(...split.parts.map((p) => p.minutes), 1);
  const rows: HTMLElement[] = [];
  let pinned = -1;
  const light = (i: number) => {
    wrap.toggleClass("is-hot", i >= 0);
    rows.forEach((r, j) => r.toggleClass("is-hot", j === i));
    slices.forEach((s, j) => s.toggleClass("is-hot", j === i));
  };
  split.parts.forEach((p, i) => {
    const name = label(p.key, p.other);
    const row = list.createDiv({ cls: "brewin-focus-row", attr: { tabindex: "0", "aria-label": `${name}: ${time(p.minutes)}, ${pct[i]}%` } });
    if (p.key === OTHER) row.addClass("is-other");
    const head = row.createDiv({ cls: "brewin-tb-head" });
    head.createSpan({ cls: "brewin-tb-swatch" }).style.background = partColor(p.slot);
    head.createSpan({ cls: "brewin-tb-cat", text: name });
    head.createSpan({ cls: "brewin-tb-val", text: time(p.minutes) });
    head.createSpan({ cls: "brewin-tb-pct", text: `${pct[i]}%` });
    const fill = row.createDiv({ cls: "brewin-tb-track" }).createDiv({ cls: "brewin-tb-fill" });
    fill.style.width = `${Math.max(2, (p.minutes / max) * 100)}%`;
    fill.style.background = partColor(p.slot);
    rows.push(row);
    row.addEventListener("mouseenter", () => light(i));
    row.addEventListener("mouseleave", () => light(pinned));
    row.addEventListener("focus", () => light(i));
    row.addEventListener("blur", () => light(pinned));
    row.addEventListener("click", () => light((pinned = pinned === i ? -1 : i)));
    const slice = slices[i];
    slice.addEventListener("mouseenter", () => light(i));
    slice.addEventListener("mouseleave", () => light(pinned));
    slice.addEventListener("click", () => light((pinned = pinned === i ? -1 : i)));
  });
}

/** Columns, one per day or week, each stacked by the split's parts in its order (largest at the bottom). */
export function renderStackedColumns(
  parent: HTMLElement,
  rows: { bucket: string; minutes: Record<string, number>; total: number }[],
  split: FocusSplit,
  bucketLabel: (bucket: string, i: number, all: string[]) => string,
  bucketName: (bucket: string) => string,
  label: (key: string, other?: number) => string
): void {
  const max = Math.max(...rows.map((r) => r.total), 1);
  const strip = parent.createDiv({ cls: "brewin-trend brewin-focus-cols" });
  if (rows.length > 14) strip.addClass("is-dense");
  const all = rows.map((r) => r.bucket);
  rows.forEach((r, i) => {
    const col = strip.createDiv({ cls: "brewin-trend-col" });
    const parts = split.parts.filter((p) => (r.minutes[p.key] ?? 0) > 0);
    col.setAttr(
      "aria-label",
      `${bucketName(r.bucket)}: ${r.total ? time(r.total) : "none"}` + (parts.length > 1 ? " (" + parts.map((p) => `${label(p.key, p.other)} ${time(r.minutes[p.key])}`).join(", ") + ")" : parts.length ? ` · ${label(parts[0].key, parts[0].other)}` : "")
    );
    col.setAttr("title", col.getAttr("aria-label") ?? "");
    const stack = col.createDiv({ cls: "brewin-focus-stack" });
    stack.style.height = `${r.total ? Math.max(4, (r.total / max) * 100) : 2}%`;
    if (!r.total) stack.addClass("empty");
    for (const p of parts) {
      const seg = stack.createDiv({ cls: "brewin-focus-seg" });
      seg.style.flexGrow = String(r.minutes[p.key]);
      seg.style.background = partColor(p.slot);
    }
    col.createDiv({ cls: "brewin-trend-label", text: bucketLabel(r.bucket, i, all) });
  });
}
