// The Projects view's charts, drawn as small SVGs in the theme's own colours: a burn-up with the
// deadline and the forecast, a bar chart of things done per week, focus time per project stacked by
// week, and a sparkline for a project's card. Each says what it shows in words too (a <title> and a
// line of text), so nothing rests on colour alone.

import type { Milestone } from "./milestones";
import { weekOf } from "./projectStats";
import type { BurnUp, Forecast } from "./projectStats";

const W = 320;

/** The colour a series takes, by its place in the list: the theme's meaning colours, in turn. */
export const SERIES = ["--color-blue", "--color-green", "--color-orange", "--color-purple", "--color-cyan", "--color-pink", "--color-yellow", "--color-red"];
export const seriesColor = (i: number) => `var(${SERIES[i % SERIES.length]})`;

/** An SVG element's accessible name (and its hover tip). */
function titled(el: SVGElement, text: string): void {
  el.createSvg("title").textContent = text;
}

function label(svg: SVGElement, cls: string | string[], text: string, attr: Record<string, string | number>): void {
  svg.createSvg("text", { cls, attr }).textContent = text;
}

const shortWeek = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function svgIn(parent: HTMLElement, h: number, title: string, cls: string): SVGSVGElement {
  const svg = parent.createSvg("svg", { cls: ["brewin-chart", cls], attr: { viewBox: `0 0 ${W} ${h}`, role: "img" } });
  titled(svg, title);
  return svg;
}

/**
 * Burn-up: what was done by the end of each week, against all the work there is now (a level line,
 * since earlier scope isn't recorded), the deadline's week, this week, the milestones (◆, dotted),
 * and — dashed — the forecast at the recent pace from now to the finish.
 */
export function burnUpChart(parent: HTMLElement, b: BurnUp, f: Forecast | null, milestones: Milestone[] = []): void {
  const H = 150;
  const pad = { l: 26, r: 8, t: 10, b: 20 };
  const n = Math.max(2, b.weeks.length);
  const top = Math.max(1, b.total, ...b.weeks.map((w) => (Number.isNaN(w.done) ? 0 : w.done)));
  const x = (i: number) => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / top) * (H - pad.t - pad.b);
  const doneNow = b.weeks[b.now]?.done ?? 0;
  const title = `Burn-up: ${Number.isNaN(doneNow) ? 0 : doneNow} of ${b.total} done${f?.finish ? `; at this pace, finished about ${shortWeek(f.finish)}` : ""}`;
  const svg = svgIn(parent, H, title, "brewin-chart-burnup");

  // The axis, and the level of all the work there is.
  svg.createSvg("line", { cls: "brewin-chart-axis", attr: { x1: pad.l, y1: y(0), x2: W - pad.r, y2: y(0) } });
  svg.createSvg("line", { cls: "brewin-chart-total", attr: { x1: pad.l, y1: y(b.total), x2: W - pad.r, y2: y(b.total) } });
  label(svg, "brewin-chart-label", String(b.total), { x: pad.l - 4, y: y(b.total) + 3, "text-anchor": "end" });
  label(svg, "brewin-chart-label", "0", { x: pad.l - 4, y: y(0) + 3, "text-anchor": "end" });

  // This week, and the deadline's.
  svg.createSvg("line", { cls: "brewin-chart-now", attr: { x1: x(b.now), y1: pad.t, x2: x(b.now), y2: y(0) } });
  if (b.dueWeek) {
    const at = b.weeks.findIndex((w) => w.week === b.dueWeek);
    if (at >= 0) {
      svg.createSvg("line", { cls: "brewin-chart-due", attr: { x1: x(at), y1: pad.t, x2: x(at), y2: y(0) } });
      label(svg, ["brewin-chart-label", "brewin-chart-due-label"], "🏁", { x: x(at), y: pad.t + 2, "text-anchor": "middle" });
    }
  }

  // Milestones: a dotted line and a diamond in the week each falls in, when it is inside the chart.
  for (const m of milestones) {
    const at = b.weeks.findIndex((w) => w.week === weekOf(m.date));
    if (at < 0) continue;
    svg.createSvg("line", { cls: "brewin-chart-milestone", attr: { x1: x(at), y1: pad.t, x2: x(at), y2: y(0) } });
    const mark = svg.createSvg("text", { cls: ["brewin-chart-label", "brewin-chart-milestone-label"], attr: { x: x(at), y: pad.t + 2, "text-anchor": "middle" } });
    mark.textContent = "◆";
    titled(mark, `${m.label} · ${m.date}`);
  }

  // Done so far.
  const pts = b.weeks
    .map((w, i) => (Number.isNaN(w.done) ? null : `${x(i).toFixed(1)},${y(w.done).toFixed(1)}`))
    .filter((p): p is string => !!p);
  if (pts.length > 1) svg.createSvg("polyline", { cls: "brewin-chart-done", attr: { points: pts.join(" ") } });
  if (pts.length) {
    const [cx, cy] = pts[pts.length - 1].split(",");
    svg.createSvg("circle", { cls: "brewin-chart-dot", attr: { cx, cy, r: 3 } });
  }

  // The forecast: from now to the finish, clipped at the chart's right edge.
  if (f?.finish && f.remaining > 0 && !Number.isNaN(doneNow)) {
    const weeksOut = Math.round((Date.parse(f.finish + "T00:00:00Z") - Date.parse(b.weeks[b.now].week + "T00:00:00Z")) / (7 * 86400000));
    const end = b.now + Math.max(1, weeksOut);
    const last = n - 1;
    const endX = Math.min(end, last);
    const endY = end <= last ? b.total : doneNow + ((b.total - doneNow) * (last - b.now)) / (end - b.now);
    if (endX > b.now) svg.createSvg("line", { cls: "brewin-chart-forecast", attr: { x1: x(b.now), y1: y(doneNow), x2: x(endX), y2: y(endY) } });
  }

  // First and last week, along the bottom.
  label(svg, "brewin-chart-label", shortWeek(b.weeks[0].week), { x: pad.l, y: H - 5, "text-anchor": "start" });
  label(svg, "brewin-chart-label", shortWeek(b.weeks[b.weeks.length - 1].week), { x: W - pad.r, y: H - 5, "text-anchor": "end" });
}

/** Bars, one per week, with the count over each that has one. */
export function weekBars(parent: HTMLElement, rows: { week: string; count: number }[], title: string): void {
  const H = 110;
  const pad = { l: 6, r: 6, t: 14, b: 18 };
  const max = Math.max(1, ...rows.map((r) => r.count));
  const slot = (W - pad.l - pad.r) / Math.max(1, rows.length);
  const svg = svgIn(parent, H, title, "brewin-chart-bars");
  svg.createSvg("line", { cls: "brewin-chart-axis", attr: { x1: pad.l, y1: H - pad.b, x2: W - pad.r, y2: H - pad.b } });
  rows.forEach((r, i) => {
    const h = (r.count / max) * (H - pad.t - pad.b);
    const bx = pad.l + i * slot + slot * 0.18;
    const bw = slot * 0.64;
    const bar = svg.createSvg("rect", { cls: i === rows.length - 1 ? ["brewin-chart-bar", "is-now"] : ["brewin-chart-bar"], attr: { x: bx, y: H - pad.b - h, width: bw, height: Math.max(h, r.count ? 1 : 0), rx: 2 } });
    titled(bar, `Week of ${shortWeek(r.week)}: ${r.count}`);
    if (r.count) label(svg, "brewin-chart-label", String(r.count), { x: bx + bw / 2, y: H - pad.b - h - 3, "text-anchor": "middle" });
  });
  if (rows.length) {
    label(svg, "brewin-chart-label", shortWeek(rows[0].week), { x: pad.l, y: H - 4, "text-anchor": "start" });
    label(svg, "brewin-chart-label", "this week", { x: W - pad.r, y: H - 4, "text-anchor": "end" });
  }
}

/** Focus minutes per week, stacked by project, in the order (and colours) of `series`. */
export function stackedWeeks(parent: HTMLElement, rows: { week: string; minutes: Record<string, number> }[], series: { key: string; name: string }[], title: string): void {
  const H = 120;
  const pad = { l: 6, r: 6, t: 14, b: 18 };
  const totals = rows.map((r) => series.reduce((n, s) => n + (r.minutes[s.key] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const slot = (W - pad.l - pad.r) / Math.max(1, rows.length);
  const svg = svgIn(parent, H, title, "brewin-chart-stacked");
  svg.createSvg("line", { cls: "brewin-chart-axis", attr: { x1: pad.l, y1: H - pad.b, x2: W - pad.r, y2: H - pad.b } });
  rows.forEach((r, i) => {
    const bx = pad.l + i * slot + slot * 0.18;
    const bw = slot * 0.64;
    let base = H - pad.b;
    series.forEach((s, si) => {
      const m = r.minutes[s.key] ?? 0;
      if (!m) return;
      const h = (m / max) * (H - pad.t - pad.b);
      base -= h;
      const rect = svg.createSvg("rect", { cls: "brewin-chart-seg", attr: { x: bx, y: base, width: bw, height: h } });
      rect.style.setProperty("fill", seriesColor(si));
      titled(rect, `${s.name}, week of ${shortWeek(r.week)}: ${Math.round(m)} min`);
    });
    if (totals[i]) label(svg, "brewin-chart-label", hours(totals[i]), { x: bx + bw / 2, y: base - 3, "text-anchor": "middle" });
  });
  if (rows.length) {
    label(svg, "brewin-chart-label", shortWeek(rows[0].week), { x: pad.l, y: H - 4, "text-anchor": "start" });
    label(svg, "brewin-chart-label", "this week", { x: W - pad.r, y: H - 4, "text-anchor": "end" });
  }
}

/** A tiny line of done-by-week for a project's card. */
export function sparkline(parent: HTMLElement, values: number[], title: string): void {
  const vals = values.filter((v) => !Number.isNaN(v));
  if (vals.length < 2) return;
  const H = 24;
  const sw = 90;
  const max = Math.max(1, ...vals);
  const svg = parent.createSvg("svg", { cls: ["brewin-chart", "brewin-chart-spark"], attr: { viewBox: `0 0 ${sw} ${H}`, role: "img", preserveAspectRatio: "none" } });
  titled(svg, title);
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * (sw - 4) + 2).toFixed(1)},${(H - 2 - (v / max) * (H - 4)).toFixed(1)}`);
  svg.createSvg("polyline", { cls: "brewin-chart-done", attr: { points: pts.join(" ") } });
}

/** "2h 15m", "45m". */
export function hours(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

/**
 * Time logged on a project, running total by week, against its plan: a solid level line for the
 * budget, a dashed one for its tasks' estimates added up. `hours` labels the axis.
 */
export function timeBurnChart(parent: HTMLElement, weeks: readonly string[], cumulative: readonly number[], budget: number | null, estimates: number, hours: (min: number) => string): void {
  const H = 140;
  const pad = { l: 34, r: 8, t: 10, b: 20 };
  const n = Math.max(2, weeks.length);
  const top = Math.max(60, budget ?? 0, estimates, ...cumulative);
  const x = (i: number) => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / top) * (H - pad.t - pad.b);
  const now = cumulative[cumulative.length - 1] ?? 0;
  const plan = budget ?? (estimates || null);
  const title = `Time logged: ${hours(now)}${plan ? ` of ${hours(plan)} ${budget ? "budgeted" : "estimated"}` : ""}`;
  const svg = svgIn(parent, H, title, "brewin-chart-time");
  svg.createSvg("line", { cls: "brewin-chart-axis", attr: { x1: pad.l, y1: y(0), x2: W - pad.r, y2: y(0) } });
  label(svg, "brewin-chart-label", "0", { x: pad.l - 4, y: y(0) + 3, "text-anchor": "end" });
  if (budget) {
    svg.createSvg("line", { cls: "brewin-chart-total", attr: { x1: pad.l, y1: y(budget), x2: W - pad.r, y2: y(budget) } });
    label(svg, "brewin-chart-label", hours(budget), { x: pad.l - 4, y: y(budget) + 3, "text-anchor": "end" });
  }
  if (estimates && estimates !== budget) {
    svg.createSvg("line", { cls: "brewin-chart-estimate", attr: { x1: pad.l, y1: y(estimates), x2: W - pad.r, y2: y(estimates) } });
    label(svg, "brewin-chart-label", hours(estimates), { x: pad.l - 4, y: y(estimates) + 3, "text-anchor": "end" });
  }
  const pts = cumulative.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  if (pts.length > 1) svg.createSvg("polyline", { cls: plan && now > plan ? ["brewin-chart-done", "is-over"] : ["brewin-chart-done"], attr: { points: pts.join(" ") } });
  if (pts.length) {
    const [cx, cy] = pts[pts.length - 1].split(",");
    svg.createSvg("circle", { cls: "brewin-chart-dot", attr: { cx, cy, r: 3 } });
  }
  if (weeks.length) {
    label(svg, "brewin-chart-label", shortWeek(weeks[0]), { x: pad.l, y: H - 5, "text-anchor": "start" });
    label(svg, "brewin-chart-label", shortWeek(weeks[weeks.length - 1]), { x: W - pad.r, y: H - 5, "text-anchor": "end" });
  }
}
