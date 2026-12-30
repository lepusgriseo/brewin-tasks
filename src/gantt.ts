// The maths of a project's Gantt chart: the range it covers, where each row sits, and what a
// dragged bar's new dates are. Pure, no Obsidian imports.

import { dayDelta, shiftISO } from "./dates";
import { Milestone } from "./milestones";

export type GanttZoom = "day" | "week" | "month";
export const DAY_PX: Record<GanttZoom, number> = { day: 34, week: 18, month: 5 };

export interface GanttItem {
  key: string;
  label: string;
  scheduled: string | null;
  endDate: string | null;
  due: string | null;
}

export interface GanttGroup<T> {
  /** The checkpoint these lead up to; null for work after the last one (or with none at all). */
  milestone: Milestone | null;
  items: T[];
}

const first = (i: GanttItem) => i.scheduled ?? i.due ?? "9999";
const last = (i: GanttItem) => (i.scheduled ? (i.endDate && i.endDate > i.scheduled ? i.endDate : i.scheduled) : (i.due ?? "9999"));

/** Dated rows under the first milestone each finishes by, soonest first; the undated apart. */
export function ganttGroups<T extends GanttItem>(items: readonly T[], milestones: readonly Milestone[]): { groups: GanttGroup<T>[]; undated: T[] } {
  const undated = items.filter((i) => !i.scheduled && !i.due);
  const dated = items.filter((i) => i.scheduled || i.due).sort((a, b) => first(a).localeCompare(first(b)) || a.label.localeCompare(b.label));
  const marks = [...milestones].sort((a, b) => a.date.localeCompare(b.date));
  const groups: GanttGroup<T>[] = marks.map((milestone) => ({ milestone, items: [] }));
  const rest: GanttGroup<T> = { milestone: null, items: [] };
  for (const item of dated) (groups.find((g) => last(item) <= g.milestone!.date) ?? rest).items.push(item);
  if (rest.items.length) groups.push(rest);
  return { groups, undated };
}

export interface GanttRange {
  from: string;
  days: number;
  today: number;
  dayPx: number;
  ticks: { at: number; label: string }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * From a week before today (or the earliest date) to a while after the latest, held to six months
 * back and eighteen on so one stray date can't stretch the chart for ever.
 */
export function ganttRange(items: readonly GanttItem[], milestones: readonly Milestone[], today: string, zoom: GanttZoom): GanttRange {
  const shift = (iso: string, n: number) => shiftISO(iso, n) ?? iso;
  const dates = [...items.flatMap((i) => [i.scheduled, i.endDate, i.due]), ...milestones.map((m) => m.date)].filter((d): d is string => !!d);
  const ahead = zoom === "day" ? 21 : zoom === "week" ? 56 : 180;
  let from = [shift(today, -7), ...dates].reduce((a, b) => (b < a ? b : a));
  let to = [shift(today, ahead), ...dates.map((d) => shift(d, 7))].reduce((a, b) => (b > a ? b : a));
  if (from < shift(today, -183)) from = shift(today, -183);
  if (to > shift(today, 548)) to = shift(today, 548);
  const days = dayDelta(from, to) + 1;

  const ticks: GanttRange["ticks"] = [];
  for (let at = 0; at < days; at++) {
    const d = shift(from, at);
    const [, m, n] = d.split("-").map(Number);
    if (zoom === "day") ticks.push({ at, label: n === 1 ? MONTHS[m - 1] : String(n) });
    else if (zoom === "week") {
      if (new Date(`${d}T00:00:00Z`).getUTCDay() === 1) ticks.push({ at, label: `${n} ${MONTHS[m - 1]}` });
    } else if (n === 1) ticks.push({ at, label: m === 1 ? d.slice(0, 4) : MONTHS[m - 1] });
  }
  return { from, days, today: dayDelta(from, today), dayPx: DAY_PX[zoom], ticks };
}

/** Where a date falls in the range, held inside it. */
export function ganttAt(range: GanttRange, iso: string): number {
  return Math.min(range.days - 1, Math.max(0, dayDelta(range.from, iso)));
}

/** A bar moved (`move`) or its end pulled (`resize`) by whole days. A one-day bar has no end date. */
export function ganttDrag(bar: { scheduled: string; endDate: string | null }, how: "move" | "resize", days: number): { scheduled: string; endDate: string | null } {
  const shift = (iso: string) => shiftISO(iso, days) ?? iso;
  const end = bar.endDate && bar.endDate > bar.scheduled ? bar.endDate : bar.scheduled;
  const scheduled = how === "move" ? shift(bar.scheduled) : bar.scheduled;
  const to = shift(end);
  return { scheduled, endDate: to > scheduled ? to : null };
}

/** A link is red when the task that waits is booked to start before the one it waits for has ended. */
export function ganttClash(before: { scheduled: string | null; endDate: string | null }, after: { scheduled: string | null }): boolean {
  if (!before.scheduled || !after.scheduled) return false;
  const end = before.endDate && before.endDate > before.scheduled ? before.endDate : before.scheduled;
  return after.scheduled < end;
}

/** An elbowed line from the end of one bar to the start of another, around the back when it has to. */
export function ganttPath(x1: number, y1: number, x2: number, y2: number): string {
  const out = x1 + 7;
  const into = x2 - 7;
  if (into >= out) return `M${x1} ${y1}H${out}V${y2}H${x2}`;
  const mid = y2 > y1 ? y2 - Math.min(16, (y2 - y1) / 2) : y2 + Math.min(16, (y1 - y2) / 2);
  return `M${x1} ${y1}H${out}V${mid}H${into}V${y2}H${x2}`;
}
