import { test } from "node:test";
import assert from "node:assert/strict";
import { dayLoad, dropWarning, loadLabel, planWindow } from "../src/dayLoad.ts";
import { CalendarItem, Task } from "../src/types.ts";

const DAY = "2026-12-21";
const W = planWindow("09:00", "18:00");

function task(p: Partial<Task>): Task {
  return {
    path: p.title ?? "t", title: "T", status: "todo", scheduled: DAY, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    project: null, projectPath: null, estimate: null,
    ...p,
  } as Task;
}
function ev(start: string, end: string, p: Partial<CalendarItem> = {}): CalendarItem {
  return { kind: "event", path: "e", title: "E", date: DAY, allDay: false, start, end, done: false, category: "General", recurring: false, ...p };
}

test("the window is read from its two settings, and a bad pair gives 09:00–18:00", () => {
  assert.deepEqual(planWindow("08:30", "17:00"), { from: 510, to: 1020, minutes: 510 });
  assert.equal(planWindow("18:00", "09:00").minutes, 540);
  assert.equal(planWindow("", "x").minutes, 540);
  assert.equal(planWindow(null, undefined).from, 540);
});

test("an empty day is all free", () => {
  const l = dayLoad({ day: DAY, tasks: [], items: [], window: W });
  assert.deepEqual([l.booked, l.free, l.over, l.unestimated], [0, 540, 0, 0]);
  assert.equal(loadLabel(l).text, "9h free");
});

test("events count only the part inside the window, and overlaps count once", () => {
  const items = [ev("07:00", "10:00"), ev("09:30", "11:00"), ev("17:00", "21:00"), ev("19:00", "20:00")];
  const l = dayLoad({ day: DAY, tasks: [], items, window: W });
  // 09:00–11:00 once (the first starts before the window, the second overlaps it), then 17:00–18:00; 19:00 is outside.
  assert.equal(l.eventMinutes, 120 + 60);
});

test("all-day events, other days and other kinds are left out", () => {
  const items = [ev("09:00", "17:00", { allDay: true }), ev("09:00", "17:00", { date: "2026-12-22" }), ev("09:00", "17:00", { kind: "birthday" }), ev("09:00", "17:00", { end: null })];
  assert.equal(dayLoad({ day: DAY, tasks: [], items, window: W }).booked, 0);
});

test("a task counts its time block, else its estimate, else is reported apart", () => {
  const tasks = [
    task({ title: "a", startTime: "10:00", endTime: "11:30", estimate: 15 }),
    task({ title: "b", estimate: 45 }),
    task({ title: "c" }),
    task({ title: "d" }),
  ];
  const l = dayLoad({ day: DAY, tasks, loose: 1, items: [], window: W });
  assert.deepEqual([l.taskMinutes, l.unestimated, l.booked], [90 + 45, 3, 135]);
  assert.equal(loadLabel(l).note, "+3 without an estimate");
});

test("a task spread over several days is not one day's work", () => {
  const l = dayLoad({ day: DAY, tasks: [task({ endDate: "2026-12-23", estimate: 300 })], items: [], window: W });
  assert.deepEqual([l.booked, l.unestimated], [0, 0]);
});

test("a day over its window says by how much, and is full", () => {
  const l = dayLoad({ day: DAY, tasks: [task({ estimate: 400 }), task({ title: "b", estimate: 200 })], items: [ev("09:00", "10:00")], window: W });
  assert.equal(l.booked, 660);
  assert.equal(l.over, 120);
  const label = loadLabel(l);
  assert.equal(label.text, "over by 2h");
  assert.equal(label.full, true);
  assert.equal(label.fill, 1);
});

test("a part-booked day reads 'x of y'", () => {
  const label = loadLabel(dayLoad({ day: DAY, tasks: [task({ estimate: 90 })], items: [], window: W }));
  assert.equal(label.text, "1h 30m of 9h");
  assert.ok(Math.abs(label.fill - 1 / 6) < 1e-9);
  assert.match(label.sentence, /1h 30m booked of 9h/);
});

test("dropping on a day warns only when it ends up over", () => {
  const fits = dayLoad({ day: DAY, tasks: [task({ estimate: 60 })], items: [], window: W });
  assert.equal(dropWarning(fits), null);
  const over = dayLoad({ day: DAY, tasks: [task({ estimate: 600 })], items: [], window: W });
  assert.equal(dropWarning(over), "now over by 1h");
});
