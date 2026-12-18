import { test } from "node:test";
import assert from "node:assert/strict";
import { anytimeTasks, inboxTasks, undatedHome } from "../src/views.ts";
import { viewCounts } from "../src/dashMenu.ts";
import { Task } from "../src/types.ts";

function task(p: Partial<Task>): Task {
  return {
    path: `${p.title ?? "t"}.md`, title: "T", status: "todo", scheduled: null, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    ...p,
  } as Task;
}

const list = [
  task({ title: "Loose thought" }),
  task({ title: "Fix the shelf", contexts: ["home"] }),
  task({ title: "Buy milk", contexts: ["shopping"], priority: "high" }),
  task({ title: "Dated", contexts: ["home"], scheduled: "2026-12-20" }),
  task({ title: "Due only", contexts: ["home"], due: "2026-12-30" }),
  task({ title: "Held", contexts: ["home"], status: "hold" }),
  task({ title: "Wish", contexts: ["home"], status: "someday" }),
  task({ title: "Done", contexts: ["home"], status: "done" }),
];

test("the Inbox is undated tasks with no context; Anytime is undated tasks with one", () => {
  assert.deepEqual(inboxTasks(list).map((t) => t.title), ["Loose thought"]);
  assert.deepEqual(anytimeTasks(list).map((t) => t.title), ["Buy milk", "Fix the shelf"]); // high priority first
});

test("every open undated task is in exactly one of them", () => {
  const undated = list.filter((t) => t.status === "todo" && !t.scheduled && !t.due);
  const both = [...inboxTasks(list), ...anytimeTasks(list)];
  assert.equal(both.length, undated.length);
  assert.equal(new Set(both.map((t) => t.path)).size, both.length);
});

test("a project with no context does not make a task sorted: only a context does", () => {
  assert.equal(inboxTasks([task({ title: "P", project: "Garden", projectPath: "P/Garden.md" })]).length, 1);
});

test("where a task lands when its date is taken off", () => {
  assert.equal(undatedHome({ contexts: [] }), "inbox");
  assert.equal(undatedHome({ contexts: ["home"] }), "anytime");
});

test("the menu counts the two lists apart", () => {
  const c = viewCounts(list, "2026-12-18");
  assert.equal(c.inbox, 1);
  assert.equal(c.anytime, 2);
  assert.equal(c.logbook, null);
});
