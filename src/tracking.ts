// Tracked time on anything the Planner keeps — a task, an event or a project — and what was planned
// for it, so actual time can be set against the plan. The notes carry the same properties as a task's
// always did (`time_log`, `time_spent`, `timer_started`; see timeTrack.ts). Pure, no Obsidian imports.
//
// Planned: a task's estimate; an event's booked length (per occurrence: a repeating event's sessions
// count against the occurrence on their day); a project's `time_budget`, with its tasks' estimates
// added up beside it. Actual: a task's or event's own log; a project's own log plus its tasks' logs.

import { minutesInRange, TimeSession } from "./timeTrack";
import { eventMinutes } from "./timeTracking";
import type { CalendarItem, EventItem, Task } from "./types";
import type { ProjectInfo } from "./projects";

export type TrackKind = "task" | "event" | "project";

export interface Trackable {
  path: string;
  kind: TrackKind;
  title: string;
  log: readonly TimeSession[];
  /** Epoch ms the clock started, while it runs. */
  running: number | null;
  /** A task's project (its note's path). */
  projectPath: string | null;
  /** Task: estimate. Event: booked minutes per occurrence. Project: its time budget. Null for none. */
  planned: number | null;
  /** An event's category; a task's or project's is null. */
  category: string | null;
  /** A repeating event: planned counts once per day it has sessions on. */
  repeats?: boolean;
}

/** Actual minutes on one item in [from, to] (its own log only). */
export function ownMinutes(item: Pick<Trackable, "log">, from: string, to: string): number {
  return minutesInRange(item.log, from, to);
}

/** A project's actual minutes: its own log and its task notes' logs. */
export function projectMinutes(project: Trackable, items: readonly Trackable[], from: string, to: string): number {
  return ownMinutes(project, from, to) + items.filter((t) => t.kind === "task" && t.projectPath === project.path).reduce((n, t) => n + ownMinutes(t, from, to), 0);
}

/** A project's tasks' estimates added up (open and done alike). */
export function projectEstimates(project: Pick<Trackable, "path">, items: readonly Trackable[]): number {
  return items.filter((t) => t.kind === "task" && t.projectPath === project.path).reduce((n, t) => n + (t.planned ?? 0), 0);
}

/** Planned minutes for an item over the days it was worked in [from, to]: a repeating event's per day. */
export function plannedFor(item: Trackable, from: string, to: string): number | null {
  if (item.planned == null) return null;
  if (item.kind !== "event" || !item.repeats) return item.planned;
  const days = new Set(item.log.filter((s) => s.day >= from && s.day <= to).map((s) => s.day));
  return item.planned * Math.max(1, days.size);
}

export interface PlanRow {
  path: string;
  kind: TrackKind;
  title: string;
  planned: number | null;
  /** Compared with the plan: all time for a task, a one-off event or a project (the plan covers the
   * whole of it); the period's for a repeating event (its plan is per occurrence). */
  actual: number;
  /** Logged inside the period. */
  period: number;
}

const ALL_FROM = "0000-01-01";
const ALL_TO = "9999-12-31";

export interface PlanVsActual {
  /** Per kind: planned and actual minutes over the items that have both; logged in the period with no plan. */
  byKind: Record<TrackKind, { planned: number; actual: number; unplanned: number; count: number }>;
  /** Per project worked on in the period: budget (else its tasks' estimates) against all time logged on it. */
  projects: (PlanRow & { estimates: number; budget: number | null })[];
  /** Per event category: booked against logged. */
  categories: { category: string; planned: number; actual: number }[];
  /** Tasks and events furthest over their plan, most first (at most 8). */
  over: (PlanRow & { ratio: number })[];
}

/** Everything worked on in [from, to], planned against actual. */
export function planVsActual(items: readonly Trackable[], from: string, to: string): PlanVsActual {
  const byKind = {
    task: { planned: 0, actual: 0, unplanned: 0, count: 0 },
    event: { planned: 0, actual: 0, unplanned: 0, count: 0 },
    project: { planned: 0, actual: 0, unplanned: 0, count: 0 },
  };
  const rows: (PlanRow & { ratio: number })[] = [];
  const cats = new Map<string, { planned: number; actual: number }>();
  for (const it of items) {
    if (it.kind === "project") continue;
    const period = ownMinutes(it, from, to);
    if (!period) continue;
    const perOccurrence = it.kind === "event" && !!it.repeats;
    const actual = perOccurrence ? period : ownMinutes(it, ALL_FROM, ALL_TO);
    const planned = plannedFor(it, from, to);
    const k = byKind[it.kind];
    if (planned) {
      k.planned += planned;
      k.actual += actual;
      k.count++;
      rows.push({ path: it.path, kind: it.kind, title: it.title, planned, actual, period, ratio: actual / planned });
    } else k.unplanned += period;
    if (it.kind === "event" && it.category) {
      const c = cats.get(it.category) ?? { planned: 0, actual: 0 };
      c.planned += planned ?? 0;
      c.actual += actual;
      cats.set(it.category, c);
    }
  }
  const projects = items
    .filter((p) => p.kind === "project")
    .map((p) => {
      const estimates = projectEstimates(p, items);
      return {
        path: p.path,
        kind: p.kind,
        title: p.title,
        budget: p.planned,
        planned: p.planned ?? (estimates || null),
        estimates,
        actual: projectMinutes(p, items, ALL_FROM, ALL_TO),
        period: projectMinutes(p, items, from, to),
      };
    })
    .filter((p) => p.period > 0);
  for (const p of projects) {
    const k = byKind.project;
    if (p.planned) {
      k.planned += p.planned;
      k.actual += p.actual;
      k.count++;
    } else k.unplanned += p.period;
  }
  projects.sort((a, b) => b.period - a.period || a.title.localeCompare(b.title));
  return {
    byKind,
    projects,
    categories: [...cats.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.actual - a.actual),
    over: rows.filter((r) => r.ratio > 1).sort((a, b) => b.ratio - a.ratio || b.actual - a.actual).slice(0, 8),
  };
}

/** A project's planned-against-actual, all time: budget, its tasks' estimates, and what's logged. */
export function projectTime(project: Trackable, items: readonly Trackable[]): { budget: number | null; estimates: number; actual: number; own: number; tasks: { path: string; title: string; planned: number | null; actual: number }[] } {
  const tasks = items
    .filter((t) => t.kind === "task" && t.projectPath === project.path)
    .map((t) => ({ path: t.path, title: t.title, planned: t.planned, actual: ownMinutes(t, ALL_FROM, ALL_TO) }));
  return {
    budget: project.planned,
    estimates: tasks.reduce((n, t) => n + (t.planned ?? 0), 0),
    own: ownMinutes(project, ALL_FROM, ALL_TO),
    actual: projectMinutes(project, items, ALL_FROM, ALL_TO),
    tasks,
  };
}

/** A project's logged time, running total by week (Monday keys), for its burn chart. */
export function cumulativeByWeek(project: Trackable, items: readonly Trackable[], weeks: readonly string[], weekOf: (iso: string) => string): number[] {
  const per = new Map<string, number>();
  const logs = [project, ...items.filter((t) => t.kind === "task" && t.projectPath === project.path)].flatMap((t) => [...t.log]);
  for (const s of logs) per.set(weekOf(s.day), (per.get(weekOf(s.day)) ?? 0) + s.minutes);
  const first = weeks[0];
  let run = logs.filter((s) => first && weekOf(s.day) < first).reduce((n, s) => n + s.minutes, 0);
  return weeks.map((w) => (run += per.get(w) ?? 0));
}

/** The ⏱ layer's sessions as event-shaped records, so the Time tab counts them under the focus category. */
export function sessionsAsEvents(sessions: readonly SessionItem[], category: string): EventItem[] {
  return sessionsToItems(sessions, category).map((it) => ({
    path: it.path,
    title: it.title,
    date: it.date,
    endDate: null,
    allDay: false,
    startTime: it.start,
    endTime: it.end,
    category,
    originalCategory: category,
    archived: false,
    completed: true,
    recurrence: null,
    exdates: [],
    remind: null,
    remindStart: null,
    trip: null,
    tripPath: null,
    location: null,
  }));
}

export interface SessionItem {
  path: string;
  kind: TrackKind;
  title: string;
  session: TimeSession;
}

/**
 * Sessions to draw on the calendar in [from, to] — every item's, except those already filed as a
 * Focus event note before 1.78 (`filed` holds "path|line" keys), so none shows twice.
 */
export function sessionsInRange(items: readonly Trackable[], from: string, to: string, filed: ReadonlySet<string> = new Set()): SessionItem[] {
  const out: SessionItem[] = [];
  for (const it of items) {
    for (const s of it.log) {
      if (s.day < from || s.day > to || filed.has(`${it.path}|${s.raw}`)) continue;
      out.push({ path: it.path, kind: it.kind, title: it.title, session: s });
    }
  }
  return out.sort((a, b) => a.session.start - b.session.start);
}

// ── From the Planner's own records ───────────────────────────────────────────

export function fromTask(t: Task): Trackable {
  return { path: t.path, kind: "task", title: t.title, log: t.timeLog ?? [], running: t.timerStarted ?? null, projectPath: t.projectPath, planned: t.estimate, category: null };
}

/** An event's plan is its booked length; an all-day event has none. */
export function fromEvent(e: EventItem): Trackable {
  const booked = eventMinutes(e);
  return {
    path: e.path,
    kind: "event",
    title: e.title,
    log: e.timeLog ?? [],
    running: e.timerStarted ?? null,
    projectPath: null,
    planned: booked > 0 ? booked : null,
    category: e.originalCategory,
    repeats: !!e.recurrence,
  };
}

export function fromProject(p: ProjectInfo): Trackable {
  return { path: p.path, kind: "project", title: p.name, log: p.timeLog, running: p.timerStarted, projectPath: null, planned: p.timeBudget, category: null };
}

/** The one running clock: the latest started, should two devices each have one. */
export function runningClock(items: readonly Trackable[]): { path: string; start: number } | null {
  const top = items.filter((t) => t.running != null).sort((a, b) => b.running! - a.running!)[0];
  return top ? { path: top.path, start: top.running! } : null;
}

/** Planned against actual, in words and as a share for a bar: "1h 10m of 45m planned — 25m over". */
export function planLine(planned: number | null, actual: number, fmt: (min: number) => string, noun = "planned"): { share: number | null; text: string } {
  if (!planned) return { share: null, text: actual ? `${fmt(actual)} logged · nothing ${noun}` : `Nothing ${noun}` };
  const share = actual / planned;
  if (share > 1) return { share, text: `${fmt(actual)} of ${fmt(planned)} ${noun} — ${fmt(actual - planned)} over` };
  return { share, text: `${fmt(actual)} of ${fmt(planned)} ${noun} (${Math.round(share * 100)}%)` };
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const hmOf = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** The ⏱ layer's blocks: one per session, on the day it started, in the focus category's colour. */
export function sessionsToItems(sessions: readonly SessionItem[], category: string): CalendarItem[] {
  return sessions.map(({ path, title, session: s }) => {
    const start = hmOf(s.start);
    const sameDay = new Date(s.end).getDate() === new Date(s.start).getDate();
    let end = sameDay ? hmOf(s.end) : "23:59";
    if (end <= start) end = start.slice(0, 3) + pad2(Math.min(59, Number(start.slice(3)) + 1));
    return { kind: "session", path, title: `⏱ ${title}`, date: s.day, allDay: false, start, end, done: true, category, recurring: false };
  });
}

export interface LastTimed {
  path: string;
  title: string;
  kind: TrackKind;
  /** Epoch ms its last session ended. */
  endedAt: number;
}

/** A week: further back than this, "continue" would be a guess. */
export const CONTINUE_WITHIN_MS = 7 * 86400000;

/**
 * What the clock was last on: the item whose latest session ended most recently, if that was within a
 * week and the clock isn't running now. `usable` leaves out what can't be carried on (a finished task).
 */
export function lastTimed(items: readonly Trackable[], now: number, usable: (item: Trackable) => boolean = () => true): LastTimed | null {
  if (items.some((i) => i.running != null)) return null;
  let best: LastTimed | null = null;
  for (const item of items) {
    if (!usable(item)) continue;
    for (const s of item.log) {
      if (s.end > now || now - s.end > CONTINUE_WITHIN_MS) continue;
      if (!best || s.end > best.endedAt) best = { path: item.path, title: item.title, kind: item.kind, endedAt: s.end };
    }
  }
  return best;
}

/** "5m ago" · "2h ago" · "yesterday" · "3 days ago" — how long since `ms`. */
export function agoText(now: number, ms: number): string {
  const min = Math.max(0, Math.round((now - ms) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
