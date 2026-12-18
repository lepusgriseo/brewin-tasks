// How full a day is, for the Week board: the hours its timed events and tasks book, against what a
// day holds — the planning window ("Fill free time", 09:00–18:00 until changed). Only what has a
// length counts: a task with neither a time block nor an estimate is reported apart, so the figure is
// never a total that quietly treats unmeasured work as free (as workload() in estimate.ts says).
// No Obsidian imports → unit-testable.

import { minutesOfDay } from "./dates";
import { formatEstimate } from "./estimate";
import { taskSpanDays } from "./task";
import { CalendarItem, Task } from "./types";

/** The part of a day that can be planned: minutes from midnight. */
export interface PlanWindow {
  from: number;
  to: number;
  minutes: number;
}

const DEFAULT_WINDOW: PlanWindow = { from: 9 * 60, to: 18 * 60, minutes: 9 * 60 };

/** The window from its two settings; an unreadable or backwards pair gives 09:00–18:00. */
export function planWindow(start: string | null | undefined, end: string | null | undefined): PlanWindow {
  const from = minutesOfDay(start);
  const to = minutesOfDay(end);
  if (from == null || to == null || to <= from) return DEFAULT_WINDOW;
  return { from, to, minutes: to - from };
}

export interface DayLoad {
  /** Minutes of the window taken by timed events, training and other calendars' events. */
  eventMinutes: number;
  /** Minutes of the window taken by the day's tasks: a timed task's block, else its estimate. */
  taskMinutes: number;
  /** Tasks and note checkboxes with neither a time block nor an estimate. */
  unestimated: number;
  /** What the day holds. */
  capacity: number;
  /** Event and task minutes together. */
  booked: number;
  free: number;
  /** Minutes booked beyond what the day holds; 0 while it fits. */
  over: number;
}

/** Minutes of [s, e) that fall inside the window. */
function within(s: number, e: number, w: PlanWindow): number {
  return Math.max(0, Math.min(e, w.to) - Math.max(s, w.from));
}

/** Minutes of the window the events occupy — the union, so two overlapping meetings count once. */
function eventMinutesIn(items: readonly CalendarItem[], day: string, w: PlanWindow): number {
  const ranges: [number, number][] = [];
  for (const it of items) {
    if (it.date !== day || it.allDay || !it.start || !it.end) continue;
    if (it.kind !== "event" && it.kind !== "training" && it.kind !== "external") continue;
    const s = minutesOfDay(it.start);
    const e = minutesOfDay(it.end);
    if (s == null || e == null || e <= s) continue;
    const a = Math.max(s, w.from);
    const b = Math.min(e, w.to);
    if (b > a) ranges.push([a, b]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const r of ranges) {
    if (cur && r[0] <= cur[1]) cur[1] = Math.max(cur[1], r[1]);
    else {
      if (cur) total += cur[1] - cur[0];
      cur = [r[0], r[1]];
    }
  }
  return cur ? total + cur[1] - cur[0] : total;
}

/**
 * The load of one day. `tasks` are the day's open tasks; `loose` is how many other checkboxes
 * (steps in notes) are on it, none of which has a length.
 */
export function dayLoad(o: { day: string; tasks: readonly Task[]; loose?: number; items: readonly CalendarItem[]; window: PlanWindow }): DayLoad {
  const { window: w } = o;
  const eventMinutes = eventMinutesIn(o.items, o.day, w);
  let taskMinutes = 0;
  let unestimated = o.loose ?? 0;
  for (const t of o.tasks) {
    // A task spread over several days is not one day's work.
    if (taskSpanDays(t) > 1) continue;
    const s = minutesOfDay(t.startTime);
    const e = minutesOfDay(t.endTime);
    if (s != null && e != null && e > s) taskMinutes += within(s, e, w);
    else if (t.estimate != null && t.estimate > 0) taskMinutes += t.estimate;
    else unestimated++;
  }
  const booked = eventMinutes + taskMinutes;
  return {
    eventMinutes,
    taskMinutes,
    unestimated,
    capacity: w.minutes,
    booked,
    free: Math.max(0, w.minutes - booked),
    over: Math.max(0, booked - w.minutes),
  };
}

export interface LoadLabel {
  /** "5h 30m of 9h", "9h free" or "over by 1h". */
  text: string;
  /** What is not counted: "+2 without an estimate". Empty when nothing is left out. */
  note: string;
  /** 0 to 1: how much of the day is booked. */
  fill: number;
  full: boolean;
  /** For a screen reader and a tooltip: the whole story in a sentence. */
  sentence: string;
}

export function loadLabel(l: DayLoad): LoadLabel {
  const full = l.over > 0;
  const text = full ? `over by ${formatEstimate(l.over)}` : l.booked === 0 ? `${formatEstimate(l.capacity)} free` : `${formatEstimate(l.booked)} of ${formatEstimate(l.capacity)}`;
  const note = l.unestimated > 0 ? `+${l.unestimated} without an estimate` : "";
  const sentence =
    (l.booked === 0 ? "Nothing booked" : `${formatEstimate(l.booked)} booked`) +
    ` of ${formatEstimate(l.capacity)}` +
    (full ? `, over by ${formatEstimate(l.over)}` : "") +
    (l.unestimated > 0 ? `; ${l.unestimated} more ${l.unestimated === 1 ? "has" : "have"} no estimate` : "");
  return { text, note, fill: l.capacity > 0 ? Math.min(1, l.booked / l.capacity) : 0, full, sentence };
}

/**
 * What to add to "moved to Mon 21 Dec" when a task is dropped on a day that ends up over its window.
 * Null when it still fits — a drop is never refused, the day is just said to be full.
 */
export function dropWarning(after: DayLoad): string | null {
  return after.over > 0 ? `now over by ${formatEstimate(after.over)}` : null;
}
