// Shared renderer for the time-by-category breakdown, used by both the calendar panel
// and the Time view so they stay identical.
//
// Every bar is directly labelled with its category name and duration, so identity never
// depends on colour alone — which matters because category colours are user-chosen and
// can legitimately clash (two categories may even share a hue).

import { CategoryTotal, formatDuration, grandTotalMinutes, WeekTotal } from "./timeTracking";

export interface UnallocatedInfo {
  minutes: number;
  /** Trackable minutes in the period — the denominator the shares are measured against. */
  capacity: number;
}

/** Horizontal bars, largest first, each labelled with name · duration · share. */
export function renderTimeBars(
  parent: HTMLElement,
  totals: CategoryTotal[],
  colorOf: (category: string) => string,
  unallocated?: UnallocatedInfo
): void {
  if (!totals.length && !unallocated) {
    parent.createDiv({ cls: "brewin-tb-empty", text: "No timed events in this period." });
    return;
  }
  // Scale against the biggest slice, counting unallocated so the bars stay comparable.
  const max = Math.max(...totals.map((t) => t.minutes), unallocated?.minutes ?? 0, 1);

  for (const t of totals) {
    const color = colorOf(t.category);
    const pct = Math.round(t.share * 100);
    const row = parent.createDiv({ cls: "brewin-tb-row" });
    row.setAttr(
      "aria-label",
      `${t.category}: ${formatDuration(t.minutes)}, ${pct}% of tracked time, ${t.count} event${t.count === 1 ? "" : "s"}`
    );

    const head = row.createDiv({ cls: "brewin-tb-head" });
    head.createSpan({ cls: "brewin-tb-swatch" }).style.background = color;
    head.createSpan({ cls: "brewin-tb-cat", text: t.category });
    head.createSpan({ cls: "brewin-tb-val", text: formatDuration(t.minutes) });
    head.createSpan({ cls: "brewin-tb-pct", text: `${pct}%` });

    // Bars are scaled to the largest category so small ones stay visible.
    const track = row.createDiv({ cls: "brewin-tb-track" });
    const fill = track.createDiv({ cls: "brewin-tb-fill" });
    fill.style.width = `${Math.max(2, (t.minutes / max) * 100)}%`;
    fill.style.background = color;
  }

  // The leftover reads as absence, so it's deliberately recessive — a hatched grey bar
  // rather than another categorical hue competing with the real categories.
  if (unallocated) {
    const pct = unallocated.capacity > 0 ? Math.round((unallocated.minutes / unallocated.capacity) * 100) : 0;
    const row = parent.createDiv({ cls: "brewin-tb-row brewin-tb-unalloc" });
    row.setAttr("aria-label", `Unallocated: ${formatDuration(unallocated.minutes)}, ${pct}% of trackable time`);
    const head = row.createDiv({ cls: "brewin-tb-head" });
    head.createSpan({ cls: "brewin-tb-swatch is-unalloc" });
    head.createSpan({ cls: "brewin-tb-cat", text: "Unallocated" });
    head.createSpan({ cls: "brewin-tb-val", text: formatDuration(unallocated.minutes) });
    head.createSpan({ cls: "brewin-tb-pct", text: `${pct}%` });
    const track = row.createDiv({ cls: "brewin-tb-track" });
    const fill = track.createDiv({ cls: "brewin-tb-fill is-unalloc" });
    fill.style.width = `${Math.max(2, (unallocated.minutes / max) * 100)}%`;
  }

  const total = grandTotalMinutes(totals);
  const foot = parent.createDiv({ cls: "brewin-tb-total" });
  foot.setText(
    unallocated
      ? `${formatDuration(total)} tracked of ${formatDuration(unallocated.capacity)} trackable`
      : `Total tracked: ${formatDuration(total)}`
  );
}

/** A compact per-week strip for the Time view — magnitude over time, labelled on hover. */
export function renderWeekTrend(parent: HTMLElement, weeks: WeekTotal[]): void {
  if (weeks.length < 2) return;
  const max = Math.max(...weeks.map((w) => w.minutes), 1);
  parent.createDiv({ cls: "brewin-tb-subhead", text: "By week" });
  const strip = parent.createDiv({ cls: "brewin-trend" });
  for (const w of weeks) {
    const col = strip.createDiv({ cls: "brewin-trend-col" });
    col.setAttr("aria-label", `Week of ${w.weekStart}: ${formatDuration(w.minutes)}`);
    const bar = col.createDiv({ cls: "brewin-trend-bar" });
    bar.style.height = `${w.minutes === 0 ? 2 : Math.max(4, (w.minutes / max) * 100)}%`;
    if (w.minutes === 0) bar.addClass("empty");
    col.createDiv({ cls: "brewin-trend-label", text: w.weekStart.slice(5) }); // MM-DD
  }
}

/** Labelled horizontal bars for the insight tabs: each row's name, its figure, and a bar against the largest. */
export function renderValueBars(parent: HTMLElement, rows: { label: string; value: number; text: string; aria?: string }[]): void {
  const max = Math.max(...rows.map((r) => r.value), 1);
  for (const r of rows) {
    const row = parent.createDiv({ cls: "brewin-tb-row" });
    row.setAttr("aria-label", r.aria ?? `${r.label}: ${r.text}`);
    const head = row.createDiv({ cls: "brewin-tb-head" });
    head.createSpan({ cls: "brewin-tb-cat", text: r.label });
    head.createSpan({ cls: "brewin-tb-val", text: r.text });
    const fill = row.createDiv({ cls: "brewin-tb-track" }).createDiv({ cls: "brewin-tb-fill is-accent" });
    fill.style.width = `${Math.max(2, (r.value / max) * 100)}%`;
  }
}

/** A strip of columns — one per day or week — labelled underneath, each named for a screen reader. */
export function renderColumns(parent: HTMLElement, cols: { label: string; value: number; aria: string }[]): void {
  const max = Math.max(...cols.map((c) => c.value), 1);
  const strip = parent.createDiv({ cls: "brewin-trend" });
  for (const c of cols) {
    const col = strip.createDiv({ cls: "brewin-trend-col" });
    col.setAttr("aria-label", c.aria);
    const bar = col.createDiv({ cls: "brewin-trend-bar" });
    bar.style.height = `${c.value === 0 ? 2 : Math.max(4, (c.value / max) * 100)}%`;
    if (c.value === 0) bar.addClass("empty");
    col.createDiv({ cls: "brewin-trend-label", text: c.label });
  }
}

/**
 * Planned against actual, one row each: the name and figures, then two bars on one scale — the plan
 * (muted) and what was logged (accent, red past the plan). The words carry it; the bars only show it.
 */
export function renderPlanBars(
  parent: HTMLElement,
  rows: { label: string; planned: number; actual: number; text: string; aria?: string; color?: string; onClick?: () => void }[]
): void {
  const max = Math.max(...rows.map((r) => Math.max(r.planned, r.actual)), 1);
  for (const r of rows) {
    const over = r.planned > 0 && r.actual > r.planned;
    const row = parent.createDiv({ cls: "brewin-tb-row brewin-pva-row" + (over ? " is-over" : "") });
    row.setAttr("aria-label", r.aria ?? `${r.label}: ${r.text}${over ? ", over plan" : ""}`);
    if (r.onClick) {
      row.addClass("is-link");
      row.setAttr("role", "button");
      row.setAttr("tabindex", "0");
      row.addEventListener("click", r.onClick);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          r.onClick?.();
        }
      });
    }
    const head = row.createDiv({ cls: "brewin-tb-head" });
    if (r.color) head.createSpan({ cls: "brewin-tb-swatch" }).setCssStyles({ background: r.color });
    head.createSpan({ cls: "brewin-tb-cat", text: r.label });
    head.createSpan({ cls: "brewin-tb-val", text: r.text });
    const pct = (v: number) => `${v ? Math.max(2, (v / max) * 100) : 0}%`;
    if (r.planned > 0) row.createDiv({ cls: "brewin-pva-track" }).createDiv({ cls: "brewin-pva-fill is-plan" }).setCssStyles({ width: pct(r.planned) });
    row.createDiv({ cls: "brewin-pva-track" }).createDiv({ cls: "brewin-pva-fill is-actual" }).setCssStyles({ width: pct(r.actual) });
  }
}

/**
 * One line for a task's or event's window: "Planned 45m · actual 1h 10m — 25m over", a small bar, and
 * ⏱ to its focus window. `fmt` formats minutes; `onOpen` is left out where there's no focus timer.
 */
export function renderPlanLine(parent: HTMLElement, o: { planned: number | null; actual: number; plannedWord: string; actualWord: string; fmt: (m: number) => string; onOpen?: () => void }): void {
  const line = parent.createDiv({ cls: "brewin-pva-line" });
  const over = !!o.planned && o.actual > o.planned;
  if (over) line.addClass("is-over");
  const words = line.createDiv({ cls: "brewin-pva-words" });
  const bits = [o.planned ? `${o.plannedWord} ${o.fmt(o.planned)}` : `Nothing ${o.plannedWord.toLowerCase()}`, `${o.actualWord} ${o.actual ? o.fmt(o.actual) : "none yet"}`];
  words.createSpan({ text: bits.join(" · ") });
  if (o.planned && o.actual) words.createSpan({ cls: "brewin-pva-diff", text: over ? ` — ${o.fmt(o.actual - o.planned)} over` : ` (${Math.round((o.actual / o.planned) * 100)}%)` });
  if (o.planned) {
    const pct = Math.min(100, Math.round((o.actual / o.planned) * 100));
    line.createDiv({ cls: "brewin-pva-track" }).createDiv({ cls: "brewin-pva-fill is-actual" }).setCssStyles({ width: `${pct}%` });
  }
  if (o.onOpen) {
    const b = line.createEl("button", { cls: "brewin-pva-open", text: "⏱" });
    b.setAttr("aria-label", "Open its focus window — the clock and every session");
    b.addEventListener("click", o.onOpen);
  }
}
