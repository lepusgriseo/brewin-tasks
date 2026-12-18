// "This evening": Today's last part. Timed items from the end of the planning window onwards, and any
// task you said was for this evening (`evening: <day>` on its note, which lapses by itself the next
// day, as the top three's star does), sit under their own heading instead of among the day's work.
// No Obsidian imports → unit-testable.

import { minutesOfDay } from "./dates";
import { AgendaRow } from "./views";
import { Task } from "./types";

/** Marked for `day`'s evening. */
export function isEvening(t: Pick<Task, "evening">, day: string): boolean {
  return t.evening === day;
}

export interface EveningSplit {
  /** Timed rows before the evening starts. */
  day: AgendaRow[];
  /** Timed rows from the evening start onwards. */
  evening: AgendaRow[];
  /** Untimed tasks for the day, less the ones marked for the evening. */
  anytime: Task[];
  /** Untimed tasks marked for the evening. */
  eveningTasks: Task[];
}

/** Today's timed rows and untimed tasks, divided at `fromMinutes` (minutes after midnight). */
export function splitEvening(a: { timed: readonly AgendaRow[]; anytime: readonly Task[] }, day: string, fromMinutes: number): EveningSplit {
  const late = (r: AgendaRow) => (minutesOfDay(r.time) ?? 0) >= fromMinutes;
  return {
    day: a.timed.filter((r) => !late(r)),
    evening: a.timed.filter(late),
    anytime: a.anytime.filter((t) => !isEvening(t, day)),
    eveningTasks: a.anytime.filter((t) => isEvening(t, day)),
  };
}
