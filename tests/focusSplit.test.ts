import { test } from "node:test";
import assert from "node:assert/strict";
import { arcs, buckets, focusSplit, focusTotals, NONE, OTHER, percents, ringPath, stackedFocus } from "../src/focusSplit.ts";

const s = (day: string, minutes: number) => ({ raw: "", start: 0, end: 0, minutes, day });
const t = (projectPath: string | null, contexts: string[], log: ReturnType<typeof s>[]) => ({ projectPath, contexts, timeLog: log });

const tasks = [
  t("P/Alpha.md", ["desk"], [s("2026-12-01", 60), s("2026-12-03", 30)]),
  t("P/Beta.md", ["desk", "@phone"], [s("2026-12-02", 40)]),
  t(null, [], [s("2026-12-02", 20), s("2026-11-20", 500)]),
  t("P/Gamma.md", ["home"], []),
];

test("focusTotals: by project, no project, and the range", () => {
  const m = focusTotals(tasks, "project", "2026-11-30", "2026-12-06");
  assert.deepEqual([...m].sort(), [[NONE, 20], ["P/Alpha.md", 90], ["P/Beta.md", 40]].sort());
  assert.equal(focusTotals(tasks, "project", null, null).get(NONE), 520);
});

test("focusTotals: by context, two contexts share a task's time, @ dropped", () => {
  const m = focusTotals(tasks, "context", "2026-11-30", "2026-12-06");
  assert.equal(m.get("desk"), 110);
  assert.equal(m.get("phone"), 20);
  assert.equal(m.get(NONE), 20);
  assert.equal([...m.values()].reduce((a, b) => a + b, 0), 150);
});

test("focusSplit: largest first, top five named, the rest folded into Other", () => {
  const period = new Map([["a", 10], ["b", 50], ["c", 30], ["d", 5], ["e", 20], ["f", 4], ["g", 3], ["z", 0]]);
  const sp = focusSplit(period, period);
  assert.equal(sp.total, 122);
  assert.deepEqual(sp.parts.map((p) => p.key), ["b", "c", "e", "a", "d", OTHER]);
  assert.equal(sp.parts[5].minutes, 7);
  assert.equal(sp.parts[5].other, 2);
  assert.equal(sp.parts[5].slot, null);
});

test("focusSplit: colours follow all-time rank, not this period's", () => {
  const period = new Map([["new", 100], ["old", 10]]);
  const all = new Map([["old", 1000], ["new", 100]]);
  const sp = focusSplit(period, all);
  assert.deepEqual(sp.parts.map((p) => [p.key, p.slot]), [["new", 1], ["old", 0]]);
});

test("focusSplit: a single leftover keeps its name, in grey", () => {
  const period = new Map([["a", 60], ["b", 50], ["c", 40], ["d", 30], ["e", 20], ["f", 10]]);
  const sp = focusSplit(period, period);
  assert.deepEqual(sp.parts.map((p) => [p.key, p.slot]), [["a", 0], ["b", 1], ["c", 2], ["d", 3], ["e", 4], ["f", null]]);
});

test("focusSplit: nothing logged", () => {
  assert.deepEqual(focusSplit(new Map(), new Map()), { total: 0, parts: [] });
});

test("buckets: days, and weeks from the Monday", () => {
  assert.deepEqual(buckets("2026-12-01", "2026-12-03", "day"), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.deepEqual(buckets("2026-12-03", "2026-12-15", "week"), ["2026-11-30", "2026-12-07", "2026-12-14"]);
});

test("stackedFocus: per day, named keys kept, the rest to Other, totals whole", () => {
  const rows = stackedFocus(tasks, "project", "2026-12-01", "2026-12-03", "day", ["P/Alpha.md"]);
  assert.deepEqual(rows.map((r) => r.total), [60, 60, 30]);
  assert.deepEqual(rows[1].minutes, { [OTHER]: 60 });
  const weeks = stackedFocus(tasks, "context", "2026-11-16", "2026-12-06", "week", ["desk"]);
  assert.deepEqual(weeks.map((w) => w.total), [500, 0, 150]);
});

test("percents add up to 100", () => {
  assert.deepEqual(percents([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(percents([90, 40, 20]), [60, 27, 13]);
  assert.deepEqual(percents([0, 0]), [0, 0]);
});

test("arcs: gaps between parts, none for a single part", () => {
  assert.deepEqual(arcs([1], 2), [[0, 360]]);
  const a = arcs([1, 1, 2], 2);
  assert.deepEqual(a, [[1, 89], [91, 179], [181, 359]]);
  assert.deepEqual(arcs([0, 0], 2), []);
});

test("ringPath: a full ring is drawn as two halves", () => {
  assert.equal((ringPath(50, 50, 30, 45, 0, 360).match(/M /g) ?? []).length, 2);
  assert.match(ringPath(50, 50, 30, 45, 0, 90), /^M 50 5 A 45 45 0 0 1 95 50 L 80 50 A 30 30 0 0 0 50 20 Z$/);
});
