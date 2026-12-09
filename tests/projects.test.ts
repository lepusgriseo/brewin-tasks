import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPatch,
  deadline,
  deadlineLabel,
  isStalled,
  nextSteps,
  projectFromFrontmatter,
  ProjectInfo,
  plainText,
  promoteCandidates,
  statusPatch,
  stepText,
  tagStep,
  tickStep,
  withLogEntry,
  withNewStep,
  withProjectFields,
} from "../src/projects.ts";

const TODAY = "2026-10-21";

const project = (p: Partial<ProjectInfo> = {}): ProjectInfo => ({
  path: "03_Projects/EmuDeck.md",
  name: "EmuDeck",
  status: "active",
  waitingOn: "",
  due: null,
  started: null,
  completed: null,
  area: "",
  goal: "",
  ...p,
});

// ── Reading a project note ───────────────────────────────────────────────────

test("reads the fields Project HQ uses, empty ones as empty — and ignores an old next: property", () => {
  const p = projectFromFrontmatter("03_Projects/Inventory List.md", "Inventory List", {
    status: "Active",
    next: "Count the cables",
    waiting_on: "",
    due: "2026-10-04",
    started: "2026-05-11",
    completed: false, // as one real note has it
  });
  assert.deepEqual(p, {
    path: "03_Projects/Inventory List.md",
    name: "Inventory List",
    status: "active",
    waitingOn: "",
    due: "2026-10-04",
    started: "2026-05-11",
    completed: null,
    area: "",
    goal: "",
    reviewEvery: null,
    reviewed: null,
    timeBudget: null,
    timeLog: [],
    timerStarted: null,
  });
  assert.equal(projectFromFrontmatter("p.md", "P", { status: "paused" }).status, null);
  assert.equal(projectFromFrontmatter("p.md", "P", { status: "parked" }).status, "parked");
  assert.equal(projectFromFrontmatter("p.md", "P", undefined).status, null);
});

test("stalled is Life HQ's rule: an active project with no open #next step", () => {
  assert.equal(isStalled(project(), []), true);
  assert.equal(isStalled(project(), [{ isNext: false }]), true);
  assert.equal(isStalled(project(), [{ isNext: true }]), false);
  assert.equal(isStalled(project({ status: "waiting" }), []), false);
  assert.equal(isStalled(project({ status: "someday" }), []), false);
});

test("the deadline reads in days, and stops counting once the project is done", () => {
  const d = deadline(project({ due: "2026-10-04" }), TODAY)!;
  assert.deepEqual(d, { iso: "2026-10-04", days: -17, overdue: true });
  assert.equal(deadlineLabel(d), "17 days overdue");
  assert.equal(deadlineLabel({ days: -1 }), "1 day overdue");
  assert.equal(deadlineLabel({ days: 0 }), "due today");
  assert.equal(deadlineLabel({ days: 1 }), "due tomorrow");
  assert.equal(deadlineLabel({ days: 101 }), "in 101 days");
  assert.equal(deadline(project({ due: "2026-10-04", status: "done" }), TODAY), null);
  assert.equal(deadline(project(), TODAY), null);
});

// ── Steps ────────────────────────────────────────────────────────────────────

test("a step reads without its inline fields, #next tag or HTML comment", () => {
  assert.equal(
    stepText("Send the quote request to the roofer, in writing [due:: 2026-08-07] <!-- adjust once the survey is back -->"),
    "Send the quote request to the roofer, in writing"
  );
  assert.equal(stepText("Install Containerlab on the Pi #next"), "Install Containerlab on the Pi");
  assert.equal(stepText("#next Read the guide [scheduled:: 2026-10-22]"), "Read the guide");
});

test("on screen, links show their names and markdown marks drop away", () => {
  assert.equal(plainText("Read [[Pronunciation Guide]] once, out loud"), "Read Pronunciation Guide once, out loud");
  assert.equal(plainText("Note it in [[05_Resources/Spanish/Spanish HQ|the hub]]"), "Note it in the hub");
  assert.equal(plainText("**Book the exam** first, `any-handle` is fine, *really*"), "Book the exam first, any-handle is fine, really");
  assert.equal(plainText("snake_case_name stays"), "snake_case_name stays");
});

const step = (text: string, isNext = false, line = 0) => ({ text, isNext, line });

test("the next actions are the #next steps, in the note's order", () => {
  const s1 = step("one", true, 5);
  const s2 = step("two", false, 2);
  const s3 = step("three", true, 3);
  assert.deepEqual(nextSteps([s1, s2, s3]), [s3, s1]);
  assert.deepEqual(nextSteps([s2]), []);
});

test("steps are offered #next first, then the rest in note order, without the one being ticked", () => {
  const s1 = step("one", false, 1);
  const s2 = step("two", true, 2);
  const s3 = step("three", false, 3);
  const s4 = step("four", true, 4);
  assert.deepEqual(promoteCandidates([s1, s2, s3, s4]), [s2, s4, s1, s3]);
  assert.deepEqual(promoteCandidates([s1, s2, s3, s4], s2), [s4, s1, s3]);
});

// ── Writing the note ─────────────────────────────────────────────────────────

const NOTE = [
  "---",
  'up: "[[03_Projects]]"',
  "tags:",
  "  - project",
  "status: active",
  'waiting_on: ""',
  'area: "Gaming"',
  'goal: ""',
  "due:",
  "started:",
  "completed:",
  "modified: 2026-07-06",
  "---",
  "## Goal",
  "",
  "## Tasks",
  "- [ ] Download MediEvil (PS1) #next",
  "- [ ] Set up the controller",
  "",
  "## Log",
].join("\n");

test("a field change is a one-line change, quoted the way the template quotes it", () => {
  const out = withProjectFields(NOTE, { waiting_on: 'the "Back" button', modified: TODAY });
  const before = NOTE.split("\n");
  const after = out.split("\n");
  assert.equal(after.length, before.length);
  const changed = after.map((l, i) => (l === before[i] ? null : l)).filter(Boolean);
  assert.deepEqual(changed, ['waiting_on: "the \\"Back\\" button"', `modified: ${TODAY}`]);
});

test("dates are written bare, and a cleared one as an empty key", () => {
  assert.match(withProjectFields(NOTE, { due: "2027-01-30" }), /^due: 2027-01-30$/m);
  const cleared = withProjectFields(withProjectFields(NOTE, { due: "2027-01-30" }), { due: null });
  assert.equal(cleared, NOTE);
  assert.match(withProjectFields(NOTE, { status: "waiting", waiting_on: "parts" }), /^status: waiting\nwaiting_on: "parts"$/m);
});

test("a missing field is added beside the one it's read with", () => {
  const bare = NOTE.replace(/^waiting_on: .*\n/m, "").replace(/^modified: .*\n/m, "");
  const out = withProjectFields(bare, { waiting_on: "the dock", modified: TODAY });
  assert.match(out, /^status: active\nwaiting_on: "the dock"$/m);
  assert.match(out, /^completed:\nmodified: 2026-10-21\n---$/m);
});

test("a value written over several lines is replaced whole", () => {
  const folded = NOTE.replace('waiting_on: ""', "waiting_on: >\n  the parts\n  (PS1)");
  const out = withProjectFields(folded, { waiting_on: "nothing" });
  assert.match(out, /^waiting_on: "nothing"\narea: "Gaming"$/m);
  assert.doesNotMatch(out, /PS1\)\n/);
});

test("a note without frontmatter gets some", () => {
  assert.equal(withProjectFields("# Plan\n", { status: "active" }), "---\nstatus: active\n---\n# Plan\n");
  assert.equal(withProjectFields("---\n---\n# Plan\n", { status: "someday" }), "---\nstatus: someday\n---\n# Plan\n");
});

test("ticking and tagging find their line even after the note has moved", () => {
  const lines = NOTE.split("\n");
  const raw = "- [ ] Set up the controller";
  const at = lines.indexOf(raw);
  lines.splice(0, 0, "an extra line"); // the note changed since the step was read
  assert.equal(tickStep(lines, at, raw), true);
  assert.equal(lines[at + 1], "- [x] Set up the controller");
  assert.equal(tickStep(lines, at, raw), false); // gone: nothing else is ticked in its place

  const tagged = "- [ ] Download MediEvil (PS1) #next";
  assert.equal(tagStep(lines, lines.indexOf(tagged), tagged), false); // already the next action
  const untagged = "- [ ] Set up the pad [due:: 2026-11-02]";
  lines.push(untagged);
  assert.equal(tagStep(lines, 0, untagged), true);
  assert.equal(lines[lines.length - 1], "- [ ] Set up the pad [due:: 2026-11-02] #next");
});

test("a typed next action becomes a #next step, first under Tasks", () => {
  assert.match(withNewStep(NOTE, "  Map the  Back button "), /## Tasks\n- \[ \] Map the Back button #next\n- \[ \] Download MediEvil/);
  assert.equal(withNewStep("## Goal\nShip\n\n## Log\n- Created", "Plan"), "## Goal\nShip\n\n## Tasks\n- [ ] Plan #next\n\n## Log\n- Created");
  assert.equal(withNewStep("# Plan\n", "Plan"), "# Plan\n\n## Tasks\n- [ ] Plan #next\n");
});

test("a log entry goes under today, after the last entry and before the time-tracking callout", () => {
  const note = "## Log\n### 2026-07-07\n- Started project\n\n> [!info]- ⏱️ Time Tracking\n> ```dataviewjs\n> ```\n";
  const once = withLogEntry(note, TODAY, "Done: Count the cables");
  assert.equal(
    once,
    "## Log\n### 2026-07-07\n- Started project\n\n### 2026-10-21\n- Done: Count the cables\n\n> [!info]- ⏱️ Time Tracking\n> ```dataviewjs\n> ```\n"
  );
  const twice = withLogEntry(once, TODAY, "Done: Label the drawers");
  assert.match(twice, /### 2026-10-21\n- Done: Count the cables\n- Done: Label the drawers\n\n> \[!info\]/);
});

test("a log that is empty, or missing, still takes the entry", () => {
  assert.equal(withLogEntry("## Tasks\n- [ ] a\n\n## Log", TODAY, "Done: a"), "## Tasks\n- [ ] a\n\n## Log\n### 2026-10-21\n- Done: a");
  assert.equal(withLogEntry("## Goal\nShip it\n", TODAY, "Done: a"), "## Goal\nShip it\n\n## Log\n### 2026-10-21\n- Done: a\n");
  // The log ends at the next section.
  assert.equal(
    withLogEntry("## Log\n### 2026-07-24\n- Created\n\n## Notes\n- not a log entry", TODAY, "Done: a"),
    "## Log\n### 2026-07-24\n- Created\n\n### 2026-10-21\n- Done: a\n\n## Notes\n- not a log entry"
  );
});

// ── Status changes ───────────────────────────────────────────────────────────

test("a status change keeps waiting_on and completed in step with it", () => {
  assert.deepEqual(statusPatch(project(), "waiting", TODAY, " the landlord "), { status: "waiting", waiting_on: "the landlord" });
  assert.deepEqual(statusPatch(project({ status: "waiting", waitingOn: "parts" }), "active", TODAY), { status: "active", waiting_on: "" });
  assert.deepEqual(statusPatch(project(), "done", TODAY), { status: "done", completed: TODAY });
  assert.deepEqual(statusPatch(project({ status: "done", completed: "2026-09-01" }), "active", TODAY), { status: "active", completed: null });
  assert.deepEqual(statusPatch(project(), "someday", TODAY), { status: "someday" });
});

test("the project reads as written straight after a write", () => {
  const p = applyPatch(project({ due: "2026-10-04" }), { due: null, status: "waiting", waiting_on: " parts " });
  assert.equal(p.due, null);
  assert.equal(p.status, "waiting");
  assert.equal(p.waitingOn, "parts");
  assert.equal(applyPatch(p, {}).waitingOn, "parts");
});

// ── 1.73: the project window, the cap, the log, templates ────────────────────

import { capRoom, newProjectNote, readLog, statusLogLine, templateFromProject } from "../src/projects.ts";
import { reviewState } from "../src/projects.ts";

test("attributes are written, replaced and taken out line by line; core fields keep their places", () => {
  const note = "---\ntags:\n  - project\nstatus: active\nwaiting_on: \"\"\narea: Personal\ngoal: \"\"\ndue:\nstarted: 2026-11-01\ncompleted:\nbudget: 20\nmodified: 2026-11-01\n---\n# P\n";
  const out = withProjectFields(note, { area: "Work: client", goal: "[[Move house]]" }, { budget: 250, client: "Acme", review_on: "2026-12-12", by: "[[Robin Hale]]", flag: true });
  assert.match(out, /^area: "Work: client"$/m);
  assert.match(out, /^goal: "\[\[Move house\]\]"$/m);
  assert.match(out, /^budget: 250$/m);
  assert.match(out, /^client: Acme\nreview_on: 2026-12-12\nby: "\[\[Robin Hale\]\]"\nflag: true\nmodified: 2026-11-01$/m);
  const cleared = withProjectFields(out, {}, { budget: null, client: "" });
  assert.doesNotMatch(cleared, /budget:|client:/);
  assert.match(cleared, /^started: 2026-11-01$/m);
  // A started date the note lacks goes in beside the deadline.
  assert.match(withProjectFields("---\nstatus: active\ndue: 2026-12-01\n---\n", { started: "2026-11-02" }), /due: 2026-12-01\nstarted: 2026-11-02/);
});

test("the cap: room while fewer than the cap are active, the project itself not counted; 0 is no cap", () => {
  const ps = [project({ path: "a" }), project({ path: "b" }), project({ path: "c" }), project({ path: "d", status: "parked" })];
  assert.equal(capRoom(ps, 3, "d").room, false);
  assert.deepEqual(capRoom(ps, 3, "d").active.map((p) => p.path), ["a", "b", "c"]);
  assert.equal(capRoom(ps, 3, "a").room, true);
  assert.equal(capRoom(ps, 4, "d").room, true);
  assert.equal(capRoom(ps, 0, "d").room, true);
});

test("a status change reads as a log line", () => {
  assert.equal(statusLogLine("active", "waiting", " the landlord "), "Status: Active → Waiting (on the landlord)");
  assert.equal(statusLogLine(null, "parked"), "Status: No status → Parked");
});

test("the log reads newest day first, each day in its own order; checkboxes under it aren't entries", () => {
  const text = "# P\n## Tasks\n- [ ] a\n## Log\n- an old undated line\n### 2026-11-02\n- Started\n- Booked\n\n### 2026-11-20\n- Done: a\n- [x] not an entry\n## After\n- nope\n";
  assert.deepEqual(readLog(text), [
    { date: "2026-11-20", text: "Done: a" },
    { date: "2026-11-02", text: "Started" },
    { date: "2026-11-02", text: "Booked" },
    { date: "", text: "an old undated line" },
  ]);
  assert.deepEqual(readLog("# no log"), []);
});

test("a new project's note: the vault's frontmatter, then Done looks like, Tasks with the #next step, and a log", () => {
  const text = newProjectNote(
    { name: "Garden shed", status: "active", waitingOn: "ignored", area: "Home", goal: "[[Settle in]]", due: "2027-03-01", started: "2026-12-05", doneLooksLike: "Shed up, tools in.", firstStep: "Measure  the plot", attrs: { budget: 900, client: "" } },
    { today: "2026-12-05", hub: "03_Projects" }
  );
  assert.match(text, /^---\nup: "\[\[03_Projects\]\]"\ntags:\n  - project\nstatus: active\nwaiting_on: ""\narea: Home\ngoal: "\[\[Settle in\]\]"\ndue: 2027-03-01\nstarted: 2026-12-05\ncompleted:\nbudget: 900\nmodified: 2026-12-05\n---\n# Garden shed\n/);
  assert.match(text, /## Done looks like\nShed up, tools in\.\n/);
  assert.match(text, /## Tasks\n- \[ \] Measure the plot #next\n\n## Task notes\n```brewin-project-tasks\n```\n\n## Log/);
  assert.match(text, /## Log\n### 2026-12-05\n- Project created\n$/);
  assert.doesNotMatch(text, /client:/);
});

test("a project becomes a template: steps reopened, dates turned into offsets from the deadline, the log left out", () => {
  const note = "---\nstatus: done\narea: Home\n---\n# Move\n## Tasks\n- [x] Book the van [scheduled:: 2026-11-15] [completion:: 2026-11-14]\n- [ ] Pack books #next 📅 2026-11-28\n- [ ] Label boxes\n## Log\n### 2026-11-14\n- Done: Book the van\n";
  const t = templateFromProject(note, { area: "Home", goal: "", due: "2026-12-01", started: "2026-11-01" });
  assert.equal(t.steps, 3);
  assert.equal(t.offsets, 2);
  assert.match(t.text, /^---\nplanner_template: project\nfrom: deadline\narea: Home\ngoal: ""\n---\n/);
  assert.match(t.text, /- \[ \] Book the van \[offset:: -16d\]/);
  assert.match(t.text, /- \[ \] Pack books \[offset:: -3d\]/);
  assert.match(t.text, /- \[ \] Label boxes\n/);
  assert.doesNotMatch(t.text, /#next|completion|Log|2026-11|# Move/);
  // No deadline: counted from the start.
  assert.match(templateFromProject(note, { area: "", goal: "", due: null, started: "2026-11-01" }).text, /from: start[\s\S]*Book the van \[offset:: \+14d\]/);
});

test("a markdown link in a step reads as its label", () => {
  assert.equal(plainText("Read the [Research Log](obsidian://open?vault=Atlas&file=Log) first"), "Read the Research Log first");
  assert.equal(plainText("See [docs](https://example.com \"title\") and [[Note|this]]"), "See docs and this");
  assert.equal(plainText("![img](a.png) stays"), "![img](a.png) stays");
});

import { withTaskList } from "../src/projects.ts";

test("the task-notes list goes in before the log, once; a note without a log gets it at the end", () => {
  const note = "# P\n## Tasks\n- [ ] a\n\n## Log\n### 2026-12-01\n- x\n";
  const once = withTaskList(note);
  assert.match(once, /- \[ \] a\n\n## Task notes\n```brewin-project-tasks\n```\n\n## Log/);
  assert.equal(withTaskList(once), once);
  assert.match(withTaskList("# P\nSome text.\n\n"), /Some text\.\n\n## Task notes\n```brewin-project-tasks\n```\n$/);
});

import { makeNext, untagStep } from "../src/projects.ts";

test("makeNext: the chosen step becomes the one next action; done steps keep theirs", () => {
  const lines = ["## Tasks", "- [ ] Draft the brief #next", "- [ ] Book the venue 📅 2026-12-10", "  - [ ] Ask about parking #next", "- [x] Old one #next ✅ 2026-11-01", "## Log"];
  assert.equal(makeNext(lines, 2, lines[2]), true);
  assert.deepEqual(lines, ["## Tasks", "- [ ] Draft the brief", "- [ ] Book the venue 📅 2026-12-10 #next", "  - [ ] Ask about parking", "- [x] Old one #next ✅ 2026-11-01", "## Log"]);
  // Choosing it again changes nothing.
  const again = [...lines];
  assert.equal(makeNext(again, 2, again[2]), true);
  assert.deepEqual(again, lines);
});

test("makeNext finds a moved line by its words; refuses a done or missing one", () => {
  const lines = ["- [ ] A", "- [ ] B #next"];
  assert.equal(makeNext(lines, 5, "- [ ] A"), true);
  assert.deepEqual(lines, ["- [ ] A #next", "- [ ] B"]);
  assert.equal(makeNext(["- [x] Done"], 0, "- [x] Done"), false);
  assert.equal(makeNext(["- [ ] A"], 0, "- [ ] Gone"), false);
});

test("untagStep takes #next off one step only", () => {
  const lines = ["- [ ] A #next", "- [ ] B #next"];
  assert.equal(untagStep(lines, 0, lines[0]), true);
  assert.deepEqual(lines, ["- [ ] A", "- [ ] B #next"]);
  assert.equal(untagStep(lines, 0, lines[0]), false);
});

test("review rhythm: review_every and reviewed are read, due from the last review or the start", () => {
  const p = projectFromFrontmatter("P.md", "P", { status: "active", started: "2026-11-01", review_every: "2 weeks", reviewed: "2026-11-25" });
  assert.equal(p.reviewEvery, 2);
  assert.equal(p.reviewed, "2026-11-25");
  assert.deepEqual(reviewState(p, "2026-12-08"), { due: false, next: "2026-12-09", late: 0 });
  assert.deepEqual(reviewState(p, "2026-12-16"), { due: true, next: "2026-12-09", late: 7 });
  // Never reviewed: counted from the start; no start either: due now.
  assert.equal(reviewState({ ...p, reviewed: null }, "2026-11-15").due, true);
  assert.deepEqual(reviewState({ ...p, reviewed: null, started: null }, "2026-11-15"), { due: true, next: null, late: 0 });
  // No rhythm, or done: never due. Nonsense values read as none.
  assert.equal(reviewState({ ...p, reviewEvery: null }, "2027-06-01").due, false);
  assert.equal(reviewState({ ...p, status: "done" }, "2027-06-01").due, false);
  for (const v of [0, 99, "often", ""]) assert.equal(projectFromFrontmatter("P.md", "P", { review_every: v }).reviewEvery, null);
});

test("review rhythm is written as bare values beside the dates", () => {
  const text = "---\nstatus: active\ndue:\nstarted: 2026-11-01\nmodified: 2026-11-01\n---\n# P\n";
  const out = withProjectFields(text, { review_every: 2, reviewed: "2026-12-09" });
  assert.equal(out, "---\nstatus: active\ndue:\nstarted: 2026-11-01\nreview_every: 2\nreviewed: 2026-12-09\nmodified: 2026-11-01\n---\n# P\n");
  assert.equal(withProjectFields(out, { review_every: null }), out.replace("review_every: 2", "review_every:"));
});

import { moveStepLine } from "../src/projects.ts";
test("moveStepLine: a step and its indented lines move before or after another step", () => {
  const t = ["# P", "## Tasks", "- [ ] A", "    - [ ] A1", "- [ ] B", "- [ ] C", "## Log"].join("\n");
  const A = { line: 2, raw: "- [ ] A" }, B = { line: 4, raw: "- [ ] B" }, C = { line: 5, raw: "- [ ] C" };
  assert.equal(moveStepLine(t, A, C, "after"), ["# P", "## Tasks", "- [ ] B", "- [ ] C", "- [ ] A", "    - [ ] A1", "## Log"].join("\n"));
  assert.equal(moveStepLine(t, C, A, "before"), ["# P", "## Tasks", "- [ ] C", "- [ ] A", "    - [ ] A1", "- [ ] B", "## Log"].join("\n"));
  // Dropped after a step that has children: below its children.
  assert.equal(moveStepLine(t, C, A, "after"), ["# P", "## Tasks", "- [ ] A", "    - [ ] A1", "- [ ] C", "- [ ] B", "## Log"].join("\n"));
  // Found by text when the line moved; refused onto itself, onto its own child, or when gone.
  assert.equal(moveStepLine("x\n" + t, B, A, "before"), ["x", "# P", "## Tasks", "- [ ] B", "- [ ] A", "    - [ ] A1", "- [ ] C", "## Log"].join("\n"));
  assert.equal(moveStepLine(t, A, A, "after"), null);
  assert.equal(moveStepLine(t, A, { line: 3, raw: "    - [ ] A1" }, "after"), null);
  assert.equal(moveStepLine(t, { line: 9, raw: "- [ ] Z" }, A, "after"), null);
});

test("time budget: time_budget reads like an estimate, and is written as minutes after the dates", () => {
  assert.equal(projectFromFrontmatter("P.md", "P", { time_budget: "20h" }).timeBudget, 1200);
  assert.equal(projectFromFrontmatter("P.md", "P", { time_budget: 90 }).timeBudget, 90);
  assert.equal(projectFromFrontmatter("P.md", "P", { time_budget: "lots" }).timeBudget, null);
  const p = projectFromFrontmatter("P.md", "P", { time_log: ["2026-12-09T10:00/10:30"], timer_started: "2026-12-09T11:00:00" });
  assert.equal(p.timeLog.length, 1);
  assert.ok(p.timerStarted);
  const text = "---\nstatus: active\ndue:\nstarted: 2026-11-01\nmodified: 2026-11-01\n---\n# P\n";
  const out = withProjectFields(text, { time_budget: 1200 });
  assert.match(out, /\ntime_budget: 1200\n/);
  assert.equal(withProjectFields(out, { time_budget: null }).includes("time_budget: 1200"), false);
});
