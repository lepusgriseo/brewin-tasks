// The Logbook: finished one-off tasks by the day they were finished, newest first. The Done folder holds
// them all (the store reads it like the rest), so the book goes back as far as the notes do. A repeating
// task never counts as finished (ticking it moves it on), so what its ticks did is in the day notes and
// Habits instead. Pure, no Obsidian imports.

import { Task } from "./types";

export interface LogbookDay {
  date: string;
  tasks: Task[];
}

export interface Logbook {
  /** Days that have something finished on them, newest first. */
  days: LogbookDay[];
  /** Finished before notes recorded when: they have no day to sit under. */
  undated: Task[];
  total: number;
}

export function logbook(tasks: readonly Task[]): Logbook {
  const byDay = new Map<string, Task[]>();
  const undated: Task[] = [];
  for (const t of tasks) {
    if (t.status !== "done" || t.recurrence) continue;
    if (!t.completed) undated.push(t);
    else byDay.set(t.completed, [...(byDay.get(t.completed) ?? []), t]);
  }
  const byTitle = (a: Task, b: Task) => a.title.localeCompare(b.title);
  const days = [...byDay]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({ date, tasks: list.sort(byTitle) }));
  return { days, undated: undated.sort(byTitle), total: days.reduce((n, d) => n + d.tasks.length, 0) + undated.length };
}
