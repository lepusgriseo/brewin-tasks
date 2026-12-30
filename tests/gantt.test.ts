import { test } from "node:test";
import assert from "node:assert/strict";
import { ganttAt, ganttClash, ganttDrag, ganttPath, ganttGroups, ganttRange } from "../src/gantt.ts";

const item = (label: string, scheduled: string | null, endDate: string | null = null, due: string | null = null) => ({ key: label, label, scheduled, endDate, due });
const TODAY = "2026-12-30";

test("rows go under the first milestone they finish by; undated ones apart", () => {
  const items = [item("late", "2027-02-20"), item("long", "2027-01-05", "2027-01-20"), item("soon", "2027-01-02"), item("dueOnly", null, null, "2027-01-03"), item("none", null)];
  const g = ganttGroups(items, [{ date: "2027-01-31", label: "B" }, { date: "2027-01-10", label: "A" }]);
  assert.deepEqual(g.groups.map((x) => [x.milestone?.label ?? null, x.items.map((i) => i.label)]), [["A", ["soon", "dueOnly"]], ["B", ["long"]], [null, ["late"]]]);
  assert.deepEqual(g.undated.map((i) => i.label), ["none"]);
});

test("the range covers today and every date, held within limits", () => {
  const r = ganttRange([item("a", "2026-12-01", "2027-03-01")], [], TODAY, "week");
  assert.equal(r.from, "2026-12-01");
  assert.equal(ganttAt(r, "2026-12-01"), 0);
  assert.equal(r.today, 29);
  assert.ok(ganttAt(r, "2027-03-01") < r.days - 1);
  assert.deepEqual(r.ticks[0], { at: 6, label: "7 Dec" });
  assert.equal(ganttRange([item("old", "2020-01-01", null, "2040-01-01")], [], TODAY, "month").from, "2026-06-30");
});

test("moving and resizing a bar by days", () => {
  assert.deepEqual(ganttDrag({ scheduled: "2027-01-09", endDate: "2027-01-11" }, "move", -2), { scheduled: "2027-01-07", endDate: "2027-01-09" });
  assert.deepEqual(ganttDrag({ scheduled: "2027-01-09", endDate: null }, "resize", 3), { scheduled: "2027-01-09", endDate: "2027-01-12" });
  assert.deepEqual(ganttDrag({ scheduled: "2027-01-09", endDate: "2027-01-11" }, "resize", -9), { scheduled: "2027-01-09", endDate: null });
});

test("a link is red only when the waiting task starts before the other ends", () => {
  const before = { scheduled: "2027-01-05", endDate: "2027-01-08" };
  assert.equal(ganttClash(before, { scheduled: "2027-01-07" }), true);
  assert.equal(ganttClash(before, { scheduled: "2027-01-08" }), false);
  assert.equal(ganttClash({ scheduled: "2027-01-05", endDate: null }, { scheduled: "2027-01-04" }), true);
  assert.equal(ganttClash(before, { scheduled: null }), false);
});

test("the line between two bars goes forward, or round the back", () => {
  assert.equal(ganttPath(10, 5, 40, 25), "M10 5H17V25H40");
  assert.equal(ganttPath(50, 5, 20, 45), "M50 5H57V29H13V45H20");
});
