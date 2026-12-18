import { test } from "node:test";
import assert from "node:assert/strict";
import { isEvening, splitEvening } from "../src/evening.ts";
import { AgendaRow } from "../src/views.ts";
import { Task } from "../src/types.ts";

const DAY = "2026-12-18";
function task(p: Partial<Task>): Task {
  return {
    path: `${p.title ?? "t"}.md`, title: "T", status: "todo", scheduled: DAY, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    ...p,
  } as Task;
}
const row = (time: string, title: string): AgendaRow => ({ time, endTime: null, kind: "event", title, done: false, path: title });

test("a task is for this evening only on the day it was marked", () => {
  assert.equal(isEvening({ evening: DAY }, DAY), true);
  assert.equal(isEvening({ evening: "2026-12-17" }, DAY), false);
  assert.equal(isEvening({ evening: null }, DAY), false);
  assert.equal(isEvening({}, DAY), false);
});

test("timed rows divide at the evening start; the start itself is evening", () => {
  const s = splitEvening({ timed: [row("07:00", "a"), row("17:59", "b"), row("18:00", "c"), row("22:00", "d")], anytime: [] }, DAY, 18 * 60);
  assert.deepEqual(s.day.map((r) => r.title), ["a", "b"]);
  assert.deepEqual(s.evening.map((r) => r.title), ["c", "d"]);
});

test("untimed tasks marked for this evening leave the Anytime list and join the evening", () => {
  const s = splitEvening(
    { timed: [], anytime: [task({ title: "x" }), task({ title: "y", evening: DAY }), task({ title: "z", evening: "2026-12-17" })] },
    DAY,
    18 * 60
  );
  assert.deepEqual(s.anytime.map((t) => t.title), ["x", "z"]);
  assert.deepEqual(s.eveningTasks.map((t) => t.title), ["y"]);
});

test("with a different evening start the split moves with it", () => {
  const s = splitEvening({ timed: [row("17:00", "a"), row("19:00", "b")], anytime: [] }, DAY, 20 * 60);
  assert.equal(s.evening.length, 0);
  assert.equal(s.day.length, 2);
});
