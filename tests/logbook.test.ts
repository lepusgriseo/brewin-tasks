import { test } from "node:test";
import assert from "node:assert/strict";
import { logbook } from "../src/logbook.ts";
import { Task } from "../src/types.ts";

function task(p: Partial<Task>): Task {
  return {
    path: `${p.title ?? "t"}.md`, title: "T", status: "done", scheduled: null, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    ...p,
  } as Task;
}

test("finished tasks by the day they were finished, newest day first, each day by title", () => {
  const book = logbook([
    task({ title: "B", completed: "2026-12-17" }),
    task({ title: "A", completed: "2026-12-17" }),
    task({ title: "C", completed: "2026-12-18" }),
    task({ title: "D", completed: "2026-11-30" }),
  ]);
  assert.deepEqual(book.days.map((d) => [d.date, d.tasks.map((t) => t.title)]), [
    ["2026-12-18", ["C"]],
    ["2026-12-17", ["A", "B"]],
    ["2026-11-30", ["D"]],
  ]);
  assert.equal(book.total, 4);
});

test("open tasks and repeating tasks are not in the book", () => {
  const book = logbook([
    task({ title: "Open", status: "todo" }),
    task({ title: "Held", status: "hold" }),
    task({ title: "Routine", completed: "2026-12-18", recurrence: "FREQ=DAILY" }),
    task({ title: "Real", completed: "2026-12-18" }),
  ]);
  assert.deepEqual(book.days.flatMap((d) => d.tasks.map((t) => t.title)), ["Real"]);
});

test("a finished task with no recorded day is kept apart, not lost", () => {
  const book = logbook([task({ title: "Old" }), task({ title: "Dated", completed: "2026-12-01" })]);
  assert.deepEqual(book.undated.map((t) => t.title), ["Old"]);
  assert.equal(book.total, 2);
});

test("an empty book", () => {
  assert.deepEqual(logbook([]), { days: [], undated: [], total: 0 });
});
