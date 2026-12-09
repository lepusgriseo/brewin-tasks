// How far along a project is, and how it is going: its steps (the checkbox lines in its note) and
// its task notes, done and open; a burn-up of what got done week by week; a forecast at the recent
// pace against the deadline; and the focus time logged on its tasks. Pure, no Obsidian imports.
//
// Weeks start on Monday, as the Time report's do. A step ticked without a date (ticked by hand, or
// before dates were kept) still counts as done; it is placed at the project's first week, since when
// it was done isn't known.

import { shiftISO } from "./dates";
import { parseInlineTask } from "./inlineTask";
import type { TimeSession } from "./timeTrack";

export interface StepCounts {
  open: number;
  /** The completion date of each done step, or null where the line has none. */
  done: (string | null)[];
}

/** The checkbox lines of a project note, open and done. The log's own lines are not steps. */
export function readSteps(text: string): StepCounts {
  const out: StepCounts = { open: 0, done: [] };
  const lines = text.replace(/^---\n[\s\S]*?\n---\n?/, "").split("\n");
  let inLog = false;
  for (const line of lines) {
    if (/^##\s/.test(line)) inLog = /^##\s+Log\s*$/.test(line);
    if (inLog) continue;
    const t = parseInlineTask(line);
    if (!t) continue;
    if (t.mark === " ") out.open++;
    // Cancelled ([-]) is closed but not done: it leaves the count altogether.
    else if (t.mark === "-") continue;
    else out.done.push(t.completed);
  }
  return out;
}

export interface ProjectWork {
  steps: StepCounts;
  /** The project's task notes: whether each is done, and when. */
  tasks: { done: boolean; completed: string | null }[];
}

export interface Progress {
  done: number;
  total: number;
  /** 0–1; 0 for a project with nothing in it. */
  ratio: number;
}

export function progressOf(w: ProjectWork): Progress {
  const done = w.steps.done.length + w.tasks.filter((t) => t.done).length;
  const total = done + w.steps.open + w.tasks.filter((t) => !t.done).length;
  return { done, total, ratio: total ? done / total : 0 };
}

/** Every completion date the project's work carries, oldest first, and how many have none. */
export function doneDates(w: ProjectWork): { dated: string[]; undated: number } {
  const all = [...w.steps.done, ...w.tasks.filter((t) => t.done).map((t) => t.completed)];
  return { dated: all.filter((d): d is string => !!d).sort(), undated: all.filter((d) => !d).length };
}

// ── Weeks ────────────────────────────────────────────────────────────────────

const dayNo = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 86400000);

/** The Monday of the week `iso` falls in. */
export function weekOf(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  return shiftISO(iso, -back) ?? iso;
}

/** Mondays from the week of `from` to the week of `to`, inclusive. */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let w = weekOf(from);
  const last = weekOf(to);
  while (w <= last && out.length < 520) {
    out.push(w);
    w = shiftISO(w, 7) ?? last;
    if (out.length > 1 && w === out[out.length - 1]) break;
  }
  return out;
}

// ── Burn-up ──────────────────────────────────────────────────────────────────

export interface BurnUp {
  /** One point per week: the Monday, and how much was done by the end of it. */
  weeks: { week: string; done: number }[];
  /** All the work there is now. Earlier scope isn't recorded, so this is a level line. */
  total: number;
  /** The week the deadline falls in, when it is inside the chart. */
  dueWeek: string | null;
  /** This week's index. */
  now: number;
}

/**
 * Done-by-week from the project's start (else its first completion, else 12 weeks back) to this
 * week, stretched on to the deadline's week when that is still to come.
 */
export function burnUp(w: ProjectWork, o: { started: string | null; due: string | null; today: string }): BurnUp {
  const { dated, undated } = doneDates(w);
  const total = progressOf(w).total;
  const fallback = shiftISO(o.today, -7 * 11) ?? o.today;
  const first = [o.started, dated[0]].filter((d): d is string => !!d && d <= o.today).sort()[0] ?? fallback;
  // At least four weeks across, so a project begun this week isn't a chart of one point.
  const soonest = shiftISO(first, 21) ?? o.today;
  const end = [o.due && o.due > o.today ? o.due : o.today, soonest].sort()[1];
  const weeks = weeksBetween(first, end);
  const thisWeek = weekOf(o.today);
  let i = 0;
  let done = undated;
  const points = weeks.map((week) => {
    const weekEnd = shiftISO(week, 6) ?? week;
    while (i < dated.length && dated[i] <= weekEnd) {
      done++;
      i++;
    }
    return { week, done: week <= thisWeek ? done : NaN };
  });
  const dueWeek = o.due ? weekOf(o.due) : null;
  return {
    weeks: points,
    total,
    dueWeek: dueWeek && weeks.includes(dueWeek) ? dueWeek : null,
    now: Math.max(0, weeks.indexOf(thisWeek)),
  };
}

// ── Forecast ─────────────────────────────────────────────────────────────────

export type Outlook = "finished" | "on-track" | "at-risk" | "late" | "stalled" | "early" | "open-ended";

export interface Forecast {
  outlook: Outlook;
  /** Things done per week over the last four weeks. */
  pace: number;
  /** When the rest would be done at that pace; null with no pace or nothing left. */
  finish: string | null;
  remaining: number;
}

export const OUTLOOK_LABEL: Record<Outlook, string> = {
  finished: "Everything in it is done",
  "on-track": "On track",
  "at-risk": "At risk",
  late: "Past its deadline",
  stalled: "Nothing done in 4 weeks",
  early: "Too early to tell",
  "open-ended": "No deadline",
};

/**
 * At the last four weeks' pace, when would the rest be done — and is that before the deadline?
 * A project started under two weeks ago with nothing done yet is too early to judge.
 */
export function forecast(w: ProjectWork, o: { today: string; due: string | null; started: string | null }): Forecast {
  const p = progressOf(w);
  const remaining = p.total - p.done;
  const { dated } = doneDates(w);
  const since = shiftISO(o.today, -27) ?? o.today;
  const recent = dated.filter((d) => d >= since && d <= o.today).length;
  const pace = recent / 4;
  const late = !!o.due && o.due < o.today;
  if (p.total > 0 && remaining === 0) return { outlook: "finished", pace, finish: null, remaining };
  if (pace === 0) {
    const young = !!o.started && dayNo(o.today) - dayNo(o.started) < 14;
    const outlook: Outlook = late ? "late" : young || p.total === 0 ? "early" : "stalled";
    return { outlook, pace, finish: null, remaining };
  }
  const finish = shiftISO(o.today, Math.ceil((remaining / pace) * 7));
  if (late) return { outlook: "late", pace, finish, remaining };
  if (!o.due) return { outlook: "open-ended", pace, finish, remaining };
  return { outlook: finish && finish <= o.due ? "on-track" : "at-risk", pace, finish, remaining };
}

/**
 * The reasoning behind an outlook, line by line, for the chip's "why": the recent pace and what it
 * counts, what's left, the finish that pace gives, and the deadline beside it. `day` formats a date.
 */
export function explainForecast(w: ProjectWork, o: { today: string; due: string | null; started: string | null }, f: Forecast, day: (iso: string) => string): string[] {
  const p = progressOf(w);
  const { dated, undated } = doneDates(w);
  const since = shiftISO(o.today, -27) ?? o.today;
  const recent = dated.filter((d) => d >= since && d <= o.today);
  const n = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;
  const out: string[] = [`${p.done} of ${p.total} done, ${n(f.remaining, "step or task", "steps and tasks")} left.`];
  if (f.outlook === "finished") return out;
  out.push(
    recent.length
      ? `${n(recent.length, "thing")} done in the last 4 weeks (since ${day(since)}), so the pace is ${f.pace % 1 ? f.pace.toFixed(2).replace(/0$/, "") : f.pace} a week.`
      : "Nothing done in the last 4 weeks, so there is no pace to forecast from."
  );
  if (!recent.length) {
    const last = dated.filter((d) => d <= o.today).pop();
    out.push(last ? `The last thing done was on ${day(last)}, ${n(dayNo(o.today) - dayNo(last), "day")} ago.` : "Nothing in it has a completion date yet.");
    if (f.outlook === "early") out.push(o.started ? `It started on ${day(o.started)}, under two weeks ago, so it's too early to judge.` : "With nothing in it yet, there is nothing to judge.");
  }
  if (f.finish) out.push(`At that pace ${f.remaining === 1 ? "the last one takes" : `the ${f.remaining} left take`} about ${n(Math.ceil(f.remaining / f.pace), "week")}: done around ${day(f.finish)}.`);
  if (o.due) {
    if (o.due < o.today) out.push(`The deadline, ${day(o.due)}, passed ${n(dayNo(o.today) - dayNo(o.due), "day")} ago.`);
    else if (f.finish) {
      const gap = dayNo(o.due) - dayNo(f.finish);
      out.push(gap >= 0 ? `The deadline is ${day(o.due)}: ${n(gap, "day")} to spare.` : `The deadline is ${day(o.due)}: ${n(-gap, "day")} short.`);
      if (gap < 0 && f.remaining > 0) {
        const weeks = Math.max(1, (dayNo(o.due) - dayNo(o.today)) / 7);
        out.push(`To make it: about ${(f.remaining / weeks).toFixed(1).replace(/\.0$/, "")} a week from now on.`);
      }
    } else out.push(`The deadline is ${day(o.due)}.`);
  } else if (f.outlook !== "early") out.push("There is no deadline to measure against.");
  if (undated) out.push(undated === 1 ? "1 item was ticked without a date: it counts as done, but not toward the pace." : `${undated} items were ticked without a date: they count as done, but not toward the pace.`);
  return out;
}

// ── Across projects ──────────────────────────────────────────────────────────

/** How many things were done in each of the last `weeks` weeks (oldest first). */
export function weeklyCounts(dates: readonly string[], today: string, weeks: number): { week: string; count: number }[] {
  const last = weekOf(today);
  const first = shiftISO(last, -7 * (weeks - 1)) ?? last;
  const out = weeksBetween(first, last).map((week) => ({ week, count: 0 }));
  for (const d of dates) {
    const w = weekOf(d);
    const slot = out.find((x) => x.week === w);
    if (slot) slot.count++;
  }
  return out;
}

/**
 * Focus time logged on each project's tasks, per week, over the last `weeks` weeks: a row per week
 * with minutes by project path.
 */
export function timeByWeek(
  tasks: readonly { projectPath: string | null; timeLog?: readonly TimeSession[] }[],
  today: string,
  weeks: number
): { week: string; minutes: Record<string, number> }[] {
  const out = weeklyCounts([], today, weeks).map((w) => {
    const minutes: Record<string, number> = {};
    return { week: w.week, minutes };
  });
  for (const t of tasks) {
    if (!t.projectPath) continue;
    for (const s of t.timeLog ?? []) {
      const slot = out.find((x) => x.week === weekOf(s.day));
      if (slot) slot.minutes[t.projectPath] = (slot.minutes[t.projectPath] ?? 0) + s.minutes;
    }
  }
  return out;
}

/** How long a finished project ran, in days: from its start to the day it was marked done. */
export function durationDays(started: string | null, completed: string | null): number | null {
  if (!started || !completed || completed < started) return null;
  return dayNo(completed) - dayNo(started) + 1;
}
