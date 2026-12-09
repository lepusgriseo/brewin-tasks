import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeBrief } from "../src/rangeBrief.ts";
import { isLiveReview } from "../src/section.ts";
import { CalendarItem, Task } from "../src/types.ts";
import { weekTaskReview } from "../src/views.ts";
import { parseTimeLog } from "../src/timeTrack.ts";

const TODAY = "2026-10-24";
const MON = "2026-10-19";
const SUN = "2026-10-25";

function task(p: Partial<Task>): Task {
  return {
    path: p.title ?? "t", title: "T", status: "todo", scheduled: null, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    ...p,
  } as Task;
}
function item(p: Partial<CalendarItem>): CalendarItem {
  return {
    kind: "event", path: "e", title: "E", date: TODAY, allDay: false, start: "09:00",
    end: "10:00", done: false, category: "General", recurring: false, ...p,
  } as CalendarItem;
}

const tasks = [
  task({ title: "Pay council tax", scheduled: "2026-10-20" }),
  task({ title: "Book MOT", status: "done", completed: "2026-10-21" }),
  task({ title: "Water plants", recurrence: "FREQ=DAILY", scheduled: MON, completeInstances: [MON, "2026-10-22"] }),
  task({ title: "Last week's", status: "done", completed: "2026-10-12" }),
];

test("rangeBrief: the task verdicts are the weekly review's over the same range", () => {
  for (const [from, to] of [[MON, SUN], ["2026-10-01", "2026-10-31"]]) {
    const b = rangeBrief({ from, to, today: TODAY, items: [], tasks });
    assert.deepEqual(b.tasks, weekTaskReview(tasks, from, to, TODAY));
  }
  const w = rangeBrief({ from: MON, to: SUN, today: TODAY, items: [], tasks });
  assert.deepEqual(w.tasks.doneOneOff.map((t) => t.title), ["Book MOT"]);
  assert.deepEqual(w.tasks.missedOneOff.map((t) => t.title), ["Pay council tax"]);
});

test("rangeBrief: one-off events and birthdays in range, repeating blocks and other kinds left out", () => {
  const b = rangeBrief({
    from: MON,
    to: SUN,
    today: TODAY,
    tasks: [],
    items: [
      item({ title: "Dinner", date: "2026-10-23", start: "19:00" }),
      item({ title: "Gym block", recurring: true }),
      item({ title: "Dentist", date: MON, start: "08:30" }),
      item({ kind: "birthday", title: "Gran (90)", date: "2026-10-22", allDay: true, start: null, category: "Birthdays" }),
      item({ kind: "training", title: "PM Bodyweight — Push" }),
      item({ kind: "task", title: "A task" }),
      item({ title: "Next week", date: "2026-10-26" }),
    ],
  });
  assert.deepEqual(b.events.map((e) => e.title), ["Dentist", "Dinner"]);
  assert.deepEqual(b.birthdays.map((e) => e.title), ["Gran (90)"]);
});

test("isLiveReview: a note that draws the review live is told apart from an old frozen one", () => {
  assert.equal(isLiveReview('# Week\n```dataviewjs\nawait dv.view("00_Systems/Scripts/Review", { part: "data" })\n```\n'), true);
  assert.equal(isLiveReview("# Weekly Review — 2026-W37\n\n### Tasks this week\n\n_Run the command._\n"), false);
});

test("rangeBrief: focus-timer time per task, and focus sessions kept out of the events", () => {
  const worked = task({ title: "Write report", timeLog: parseTimeLog(["2026-10-20T09:00/10:30", "2026-10-27T09:00/09:30"]) });
  const b = rangeBrief({
    from: MON,
    to: SUN,
    today: TODAY,
    tasks: [worked, task({ title: "Idle" })],
    focusCategory: "Focus",
    items: [
      item({ title: "Write report", date: "2026-10-20", category: "Focus" }),
      item({ title: "Dentist", date: MON }),
    ],
  });
  assert.deepEqual(b.tracked, [{ path: "Write report", title: "Write report", minutes: 90, kind: "task" }]);
  assert.deepEqual(b.events.map((e) => e.title), ["Dentist"]);
  // Without a focus category nothing is hidden.
  assert.equal(rangeBrief({ from: MON, to: SUN, today: TODAY, tasks: [], items: [item({ category: "Focus", date: MON })] }).events.length, 1);
});

test("rangeBrief counts the week's top three: starred on a day in it, and how many were done", () => {
  const b = rangeBrief({
    from: MON,
    to: SUN,
    today: TODAY,
    items: [],
    tasks: [
      task({ title: "A", top: "2026-10-20", status: "done", completed: "2026-10-20" }),
      task({ title: "B", top: "2026-10-20" }),
      task({ title: "C", top: "2026-10-23", status: "done", completed: "2026-10-24" }),
      task({ title: "D", top: "2026-10-12", status: "done" }), // a week before: not counted
    ],
  });
  assert.deepEqual(b.top, { starred: 3, done: 2 });
});

test("rangeBrief: events and projects timed themselves come into tracked, with their kind", async () => {
  const { parseTimeLog } = await import("../src/timeTrack.ts");
  const b = rangeBrief({
    from: "2026-12-07",
    to: "2026-12-13",
    today: "2026-12-09",
    items: [],
    tasks: [],
    timed: [
      { path: "e.md", title: "Standup", timeLog: parseTimeLog(["2026-12-08T09:00/09:20"]), kind: "event" },
      { path: "p.md", title: "Planner", timeLog: parseTimeLog(["2026-11-01T09:00/10:00"]), kind: "project" },
    ],
  });
  assert.deepEqual(b.tracked, [{ path: "e.md", title: "Standup", minutes: 20, kind: "event" }]);
});
