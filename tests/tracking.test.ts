import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTimeLog } from "../src/timeTrack.ts";
import { agoText, lastTimed, planVsActual, plannedFor, projectEstimates, projectMinutes, sessionsInRange, Trackable } from "../src/tracking.ts";

const item = (p: Partial<Trackable> & { path: string; kind: Trackable["kind"] }, log: string[] = []): Trackable => ({
  title: p.path, running: null, projectPath: null, planned: null, category: null, ...p, log: parseTimeLog(log),
});

const P = item({ path: "P.md", kind: "project", planned: 120 }, ["2026-12-08T09:00/09:30"]);
const T1 = item({ path: "t1.md", kind: "task", projectPath: "P.md", planned: 30 }, ["2026-12-08T10:00/11:00"]);
const T2 = item({ path: "t2.md", kind: "task", projectPath: "P.md", planned: 60 }, ["2026-12-09T10:00/10:20"]);
const E = item({ path: "e.md", kind: "event", planned: 60, category: "Work", repeats: true }, ["2026-12-07T14:00/15:10", "2026-12-08T14:00/14:50"]);
const LOOSE = item({ path: "x.md", kind: "task" }, ["2026-12-09T08:00/08:15"]);
const ALL = [P, T1, T2, E, LOOSE];

test("a project's actual time is its own log plus its tasks'; its estimates are its tasks' added up", () => {
  assert.equal(projectMinutes(P, ALL, "2026-12-07", "2026-12-13"), 30 + 60 + 20);
  assert.equal(projectEstimates(P, ALL), 90);
});

test("a repeating event is planned once per day it was worked", () => {
  assert.equal(plannedFor(E, "2026-12-07", "2026-12-13"), 120);
  assert.equal(plannedFor(E, "2026-12-08", "2026-12-08"), 60);
});

test("planVsActual: per kind, per project, per category, and the overruns", () => {
  const r = planVsActual(ALL, "2026-12-07", "2026-12-13");
  assert.deepEqual(r.byKind.task, { planned: 90, actual: 80, unplanned: 15, count: 2 });
  assert.deepEqual(r.byKind.event, { planned: 120, actual: 120, unplanned: 0, count: 1 });
  assert.deepEqual(r.projects.map((p) => [p.title, p.planned, p.estimates, p.actual]), [["P.md", 120, 90, 110]]);
  assert.deepEqual(r.categories, [{ category: "Work", planned: 120, actual: 120 }]);
  assert.deepEqual(r.over.map((o) => o.path), ["t1.md"]);
});

test("sessionsInRange skips sessions already filed as Focus notes", () => {
  const all = sessionsInRange(ALL, "2026-12-08", "2026-12-08");
  assert.equal(all.length, 3);
  const filed = new Set(["t1.md|2026-12-08T10:00/11:00"]);
  assert.deepEqual(sessionsInRange(ALL, "2026-12-08", "2026-12-08", filed).map((s) => s.path), ["P.md", "e.md"]);
});

test("planLine says how far in or over", async () => {
  const { planLine } = await import("../src/tracking.ts");
  const m = (n: number) => `${n}m`;
  assert.deepEqual(planLine(60, 30, m), { share: 0.5, text: "30m of 60m planned (50%)" });
  assert.equal(planLine(60, 90, m).text, "90m of 60m planned — 30m over");
  assert.deepEqual(planLine(null, 20, m), { share: null, text: "20m logged · nothing planned" });
});

test("projectTime and cumulativeByWeek", async () => {
  const { projectTime, cumulativeByWeek } = await import("../src/tracking.ts");
  const pt = projectTime(P, ALL);
  assert.deepEqual([pt.budget, pt.estimates, pt.own, pt.actual], [120, 90, 30, 110]);
  const weekOf = (iso: string) => (iso < "2026-12-07" ? "2026-11-30" : "2026-12-07");
  assert.deepEqual(cumulativeByWeek(P, ALL, ["2026-11-30", "2026-12-07"], weekOf), [0, 110]);
});

test("a task is compared on its whole log, a repeating event on the period's", () => {
  const T3 = item({ path: "t3.md", kind: "task", planned: 60 }, ["2026-11-01T10:00/11:00", "2026-12-08T10:00/10:30"]);
  const r = planVsActual([T3, E], "2026-12-08", "2026-12-08");
  assert.deepEqual(r.byKind.task, { planned: 60, actual: 90, unplanned: 0, count: 1 });
  assert.deepEqual(r.byKind.event, { planned: 60, actual: 50, unplanned: 0, count: 1 });
});

// ── Continue the last timer ────────────────────────────────────────────────────

const at = (iso: string) => new Date(iso).getTime();
const NOW = at("2026-12-18T12:00:00");

test("the last thing timed is the item whose latest session ended most recently", () => {
  const a = item({ path: "a.md", kind: "task" }, ["2026-12-18T09:00/09:30", "2026-12-17T09:00/10:00"]);
  const b = item({ path: "b.md", kind: "event" }, ["2026-12-18T10:00/10:45"]);
  const c = item({ path: "c.md", kind: "project" }, ["2026-12-16T10:00/11:00"]);
  assert.equal(lastTimed([a, b, c], NOW)?.path, "b.md");
});

test("nothing to continue while the clock is running, or when nothing was timed within a week", () => {
  const a = item({ path: "a.md", kind: "task" }, ["2026-12-18T09:00/09:30"]);
  const run = item({ path: "r.md", kind: "task", running: NOW - 60000 });
  assert.equal(lastTimed([a, run], NOW), null);
  const old = item({ path: "o.md", kind: "task" }, ["2026-12-01T09:00/09:30"]);
  assert.equal(lastTimed([old], NOW), null);
  assert.equal(lastTimed([], NOW), null);
});

test("an item that can't be carried on is passed over for the one before it", () => {
  const done = item({ path: "done.md", kind: "task" }, ["2026-12-18T11:00/11:30"]);
  const open = item({ path: "open.md", kind: "task" }, ["2026-12-18T09:00/09:30"]);
  assert.equal(lastTimed([done, open], NOW, (i) => i.path !== "done.md")?.path, "open.md");
});

test("how long ago, in a few words", () => {
  const ago = (min: number) => agoText(NOW, NOW - min * 60000);
  assert.equal(ago(0), "just now");
  assert.equal(ago(25), "25m ago");
  assert.equal(ago(125), "2h ago");
  assert.equal(ago(24 * 60 + 30), "yesterday");
  assert.equal(ago(3 * 24 * 60), "3 days ago");
});

