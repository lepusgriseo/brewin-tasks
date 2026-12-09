import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMilestones, nextMilestone, readMilestones, withMilestones } from "../src/milestones.ts";
import { readSteps } from "../src/projectStats.ts";

const NOTE = `---
status: active
---
# Shed

## Done looks like
A dry shed.

## Tasks
- [ ] Felt the roof

## Log
### 2026-12-01
- Project created
`;

test("readMilestones: dated lines under ## Milestones, soonest first; others ignored", () => {
  const text = NOTE.replace("## Tasks", "## Milestones\nWhat must be true by when.\n- 2027-02-01 Roof on\n- 2027-01-10 — Base laid\n- no date here\n\n## Tasks");
  assert.deepEqual(readMilestones(text), [
    { date: "2027-01-10", label: "Base laid" },
    { date: "2027-02-01", label: "Roof on" },
  ]);
  assert.deepEqual(readMilestones(NOTE), []);
});

test("milestones are not steps", () => {
  const text = withMilestones(NOTE, [{ date: "2027-01-10", label: "Base laid" }]);
  assert.equal(readSteps(text).open, 1);
});

test("withMilestones: a new section goes before ## Tasks; rewriting keeps the prose", () => {
  const once = withMilestones(NOTE, [{ date: "2027-01-10", label: "Base laid" }]);
  assert.match(once, /A dry shed\.\n\n## Milestones\n- 2027-01-10 Base laid\n\n## Tasks/);
  const withProse = once.replace("## Milestones\n", "## Milestones\nWhat must be true by when.\n");
  const twice = withMilestones(withProse, [
    { date: "2027-02-01", label: "Roof on" },
    { date: "2027-01-10", label: "Base laid" },
  ]);
  assert.match(twice, /## Milestones\nWhat must be true by when\.\n- 2027-02-01 Roof on\n- 2027-01-10 Base laid\n\n## Tasks/);
  // Clearing them keeps the heading and the prose; the rest of the note is untouched.
  const cleared = withMilestones(twice, []);
  assert.match(cleared, /## Milestones\nWhat must be true by when\.\n\n## Tasks/);
  assert.equal(cleared.replace(/## Milestones\n.*\n\n/, ""), NOTE);
});

test("withMilestones: no section and none to write leaves the note byte-identical", () => {
  assert.equal(withMilestones(NOTE, []), NOTE);
});

test("withMilestones: a note with no Tasks heading gets it before the log, or at the end", () => {
  const noTasks = NOTE.replace("## Tasks\n- [ ] Felt the roof\n\n", "");
  assert.match(withMilestones(noTasks, [{ date: "2027-01-10", label: "x" }]), /## Milestones\n- 2027-01-10 x\n\n## Log/);
  assert.match(withMilestones("# Bare", [{ date: "2027-01-10", label: "x" }]), /^# Bare\n\n## Milestones\n- 2027-01-10 x\n$/);
});

test("cleanMilestones drops undated rows and names unnamed ones", () => {
  assert.deepEqual(cleanMilestones([{ date: "", label: "x" }, { date: "2027-03-01", label: "  " }, { date: "2027-01-01", label: " Go  live " }]), [
    { date: "2027-01-01", label: "Go live" },
    { date: "2027-03-01", label: "Milestone" },
  ]);
});

test("nextMilestone: the first still to come", () => {
  const list = [{ date: "2026-12-01", label: "a" }, { date: "2026-12-20", label: "b" }];
  assert.equal(nextMilestone(list, "2026-12-09")?.label, "b");
  assert.equal(nextMilestone(list, "2026-12-21"), null);
});
