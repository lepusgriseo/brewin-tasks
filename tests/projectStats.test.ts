import { test } from "node:test";
import assert from "node:assert/strict";
import { burnUp, durationDays, forecast, progressOf, readSteps, timeByWeek, weekOf, weeklyCounts } from "../src/projectStats.ts";

const TODAY = "2026-12-05"; // a Saturday

test("steps: open and done (with their dates) counted; cancelled left out; the log's lines aren't steps", () => {
  const text = "---\nstatus: active\n---\n# P\n## Tasks\n- [ ] a\n- [x] b [completion:: 2026-11-20]\n- [x] c ✅ 2026-12-01\n- [x] d\n- [-] e\n  - [ ] nested\n## Log\n- [x] not a step\n";
  const s = readSteps(text);
  assert.equal(s.open, 2);
  assert.deepEqual(s.done, ["2026-11-20", "2026-12-01", null]);
});

test("progress takes in steps and task notes", () => {
  const p = progressOf({ steps: { open: 3, done: ["2026-12-01"] }, tasks: [{ done: true, completed: "2026-12-02" }, { done: false, completed: null }] });
  assert.deepEqual(p, { done: 2, total: 6, ratio: 2 / 6 });
  assert.equal(progressOf({ steps: { open: 0, done: [] }, tasks: [] }).ratio, 0);
});

test("weeks start on Monday", () => {
  assert.equal(weekOf("2026-12-05"), "2026-11-30");
  assert.equal(weekOf("2026-11-30"), "2026-11-30");
  assert.equal(weekOf("2026-12-06"), "2026-11-30");
});

test("burn-up: done by week from the start, undated ticks from the first week, run on to the deadline", () => {
  const w = { steps: { open: 4, done: ["2026-11-18", "2026-12-02", null] }, tasks: [] };
  const b = burnUp(w, { started: "2026-11-10", due: "2026-12-20", today: TODAY });
  assert.deepEqual(b.weeks.map((x) => x.week), ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
  assert.deepEqual(b.weeks.slice(0, 4).map((x) => x.done), [1, 2, 2, 3]);
  assert.ok(b.weeks.slice(4).every((x) => Number.isNaN(x.done))); // the future isn't drawn
  assert.equal(b.total, 7);
  assert.equal(b.dueWeek, "2026-12-14");
  assert.equal(b.now, 3);
});

test("forecast at the last four weeks' pace, against the deadline", () => {
  const dates = ["2026-11-10", "2026-11-12", "2026-11-19", "2026-11-26", "2026-12-03"];
  const w = (open: number) => ({ steps: { open, done: dates }, tasks: [] });
  // 5 done in the last 28 days → 1.25 a week; 5 left → 28 days → 2027-01-02.
  const f = forecast(w(5), { today: TODAY, due: "2027-01-10", started: "2026-11-01" });
  assert.deepEqual(f, { outlook: "on-track", pace: 1.25, finish: "2027-01-02", remaining: 5 });
  assert.equal(forecast(w(5), { today: TODAY, due: "2026-12-20", started: null }).outlook, "at-risk");
  assert.equal(forecast(w(5), { today: TODAY, due: "2026-12-01", started: null }).outlook, "late");
  assert.equal(forecast(w(5), { today: TODAY, due: null, started: null }).outlook, "open-ended");
  assert.equal(forecast(w(0), { today: TODAY, due: null, started: null }).outlook, "finished");
  const idle = { steps: { open: 3, done: ["2026-09-01"] }, tasks: [] };
  assert.equal(forecast(idle, { today: TODAY, due: null, started: "2026-09-01" }).outlook, "stalled");
  assert.equal(forecast({ steps: { open: 3, done: [] }, tasks: [] }, { today: TODAY, due: null, started: "2026-12-01" }).outlook, "early");
});

test("weekly counts and time by week cover the last N weeks only", () => {
  const c = weeklyCounts(["2026-12-01", "2026-12-02", "2026-11-25", "2026-01-01"], TODAY, 3);
  assert.deepEqual(c, [{ week: "2026-11-16", count: 0 }, { week: "2026-11-23", count: 1 }, { week: "2026-11-30", count: 2 }]);
  const s = (day: string, minutes: number) => ({ raw: "", start: 0, end: 0, minutes, day });
  const t = timeByWeek([{ projectPath: "a", timeLog: [s("2026-12-01", 30), s("2026-12-02", 15), s("2026-11-24", 60)] }, { projectPath: null, timeLog: [s("2026-12-01", 99)] }], TODAY, 2);
  assert.deepEqual(t, [{ week: "2026-11-23", minutes: { a: 60 } }, { week: "2026-11-30", minutes: { a: 45 } }]);
});

test("how long a finished project ran", () => {
  assert.equal(durationDays("2026-11-01", "2026-11-30"), 30);
  assert.equal(durationDays(null, "2026-11-30"), null);
});

test("burn-up: a project begun this week still spans four weeks", () => {
  const b = burnUp({ steps: { open: 3, done: ["2026-12-04"] }, tasks: [] }, { started: "2026-12-01", due: null, today: "2026-12-05" });
  assert.deepEqual(b.weeks.map((x) => x.week), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.equal(b.now, 0);
});
