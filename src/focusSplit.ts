// Where the focus time went: split by project or by context, for the Time report's Focus tab (a donut,
// ranked bars, and the by-day / by-week columns stacked by the same parts). Pure, no Obsidian imports.
//
// A session counts on the day it started, as everywhere else. A task with two contexts gives each half
// of its time, so the parts always add up to the total the hero number shows.

import { weekOf } from "./projectStats";
import type { TimeSession } from "./timeTrack";

export type FocusBy = "project" | "context";

/** The fields of a task this reads. */
export interface FocusTask {
  projectPath: string | null;
  contexts: string[];
  timeLog?: readonly TimeSession[];
}

/** The part a key stands for when a task has no project or no context. */
export const NONE = "";

/** How many parts keep their own name and colour; the rest fold into "Other". */
export const MAX_PARTS = 5;

/** The keys a task's time goes to, with the share each gets. */
function shares(t: FocusTask, by: FocusBy): [string, number][] {
  if (by === "project") return [[t.projectPath ?? NONE, 1]];
  const ctx = [...new Set(t.contexts.map((c) => c.replace(/^@/, "").trim()).filter(Boolean))];
  if (!ctx.length) return [[NONE, 1]];
  return ctx.map((c) => [c, 1 / ctx.length]);
}

/** Minutes per key over [from, to] (null bounds = all time). */
export function focusTotals(tasks: readonly FocusTask[], by: FocusBy, from: string | null, to: string | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tasks) {
    const log = t.timeLog ?? [];
    if (!log.length) continue;
    const parts = shares(t, by);
    for (const s of log) {
      if ((from && s.day < from) || (to && s.day > to)) continue;
      for (const [k, w] of parts) out.set(k, (out.get(k) ?? 0) + s.minutes * w);
    }
  }
  return out;
}

export interface FocusPart {
  key: string;
  minutes: number;
  /** 0–4: the colour it wears; null for "Other". */
  slot: number | null;
}

export interface FocusSplit {
  total: number;
  /** Largest first; "Other" (key null) last when anything folded into it. */
  parts: (FocusPart & { other?: number })[];
}

/**
 * The period's parts, largest first: the top five by name, the rest as one "Other" part. Colours go
 * to the five by their rank over all time, so the project you spend most time on keeps the first
 * colour from week to week, rather than whichever was biggest this week.
 */
export function focusSplit(period: Map<string, number>, allTime: Map<string, number>): FocusSplit {
  const ranked = [...period].filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = ranked.reduce((n, [, m]) => n + m, 0);
  // A single leftover keeps its own name (in Other's grey): folding one part into "Other" hides it for nothing.
  const named = ranked.length === MAX_PARTS + 1 ? ranked : ranked.slice(0, MAX_PARTS);
  const rest = ranked.slice(named.length);
  const colourOrder = named.slice(0, MAX_PARTS).map(([k]) => k).sort((a, b) => (allTime.get(b) ?? 0) - (allTime.get(a) ?? 0) || a.localeCompare(b));
  const parts: FocusSplit["parts"] = named.map(([key, minutes]) => ({ key, minutes, slot: colourOrder.includes(key) ? colourOrder.indexOf(key) : null }));
  if (rest.length) parts.push({ key: OTHER, minutes: rest.reduce((n, [, m]) => n + m, 0), slot: null, other: rest.length });
  return { total, parts };
}

/** The key of the folded part. Not a project path or a context name. */
export const OTHER = "\u0000other";

/** Bucket keys for the columns: each day of the range, or each week's Monday. */
export function buckets(from: string, to: string, by: "day" | "week"): string[] {
  const out: string[] = [];
  const step = (iso: string, n: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  let d = by === "week" ? weekOf(from) : from;
  const last = by === "week" ? weekOf(to) : to;
  while (d <= last && out.length < 400) {
    out.push(d);
    d = step(d, by === "week" ? 7 : 1);
  }
  return out;
}

/**
 * Minutes per bucket and part, for stacked columns: `keys` are the split's named parts; anything else
 * goes to OTHER, so a column's height is the bucket's whole focus time.
 */
export function stackedFocus(
  tasks: readonly FocusTask[],
  by: FocusBy,
  from: string,
  to: string,
  bucket: "day" | "week",
  keys: readonly string[]
): { bucket: string; minutes: Record<string, number>; total: number }[] {
  const rows = buckets(from, to, bucket).map((b) => ({ bucket: b, minutes: noMinutes(), total: 0 }));
  const index = new Map(rows.map((r, i) => [r.bucket, i]));
  for (const t of tasks) {
    const log = t.timeLog ?? [];
    if (!log.length) continue;
    const parts = shares(t, by);
    for (const s of log) {
      if (s.day < from || s.day > to) continue;
      const i = index.get(bucket === "week" ? weekOf(s.day) : s.day);
      if (i === undefined) continue;
      const row = rows[i];
      for (const [k, w] of parts) {
        const key = keys.includes(k) ? k : OTHER;
        row.minutes[key] = (row.minutes[key] ?? 0) + s.minutes * w;
        row.total += s.minutes * w;
      }
    }
  }
  return rows;
}

const noMinutes = (): Record<string, number> => ({});

/** Whole percentages that add up to 100 (largest remainders), so the list never shows 99% or 101%. */
export function percents(values: readonly number[]): number[] {
  const total = values.reduce((n, v) => n + v, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((n, v) => n + v, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out;
}

// ── Donut geometry ───────────────────────────────────────────────────────────

/** Each value's arc as [start, end] in degrees clockwise from 12 o'clock, with `gap` degrees between arcs. */
export function arcs(values: readonly number[], gap: number): [number, number][] {
  const total = values.reduce((n, v) => n + v, 0);
  if (!total) return [];
  const live = values.filter((v) => v > 0).length;
  // One part fills the ring; no gap to draw.
  const g = live > 1 ? gap : 0;
  let at = 0;
  return values.map((v) => {
    const sweep = (v / total) * 360;
    const start = at + (v > 0 ? g / 2 : 0);
    const end = Math.max(start, at + sweep - (v > 0 ? g / 2 : 0));
    at += sweep;
    return [start, end];
  });
}

const pt = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${round(cx + r * Math.cos(a))} ${round(cy + r * Math.sin(a))}`;
};
const round = (n: number) => Math.round(n * 100) / 100;

/** An SVG path for a ring segment between radii r0 < r1, from `a0` to `a1` degrees. A full turn is two halves. */
export function ringPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  if (a1 - a0 >= 359.99) return ringPath(cx, cy, r0, r1, 0, 180) + " " + ringPath(cx, cy, r0, r1, 180, 360);
  const large = a1 - a0 > 180 ? 1 : 0;
  return [
    `M ${pt(cx, cy, r1, a0)}`,
    `A ${r1} ${r1} 0 ${large} 1 ${pt(cx, cy, r1, a1)}`,
    `L ${pt(cx, cy, r0, a1)}`,
    `A ${r0} ${r0} 0 ${large} 0 ${pt(cx, cy, r0, a0)}`,
    "Z",
  ].join(" ");
}
