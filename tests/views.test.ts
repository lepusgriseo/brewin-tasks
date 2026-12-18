import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attentionTasks,
  groupByProject,
  inboxTasks,
  monthPanelSections,
  movedNote,
  todayHeadline,
  todayAgenda,
  unscheduledTasks,
  weekAgenda,
} from "../src/views.ts";
import { CalendarItem, Task } from "../src/types.ts";

const TODAY = "2026-07-27";

function task(p: Partial<Task>): Task {
  return {
    path: p.title ?? "t", title: "T", status: "todo", scheduled: null, endDate: null, startTime: null,
    endTime: null, due: null, priority: "normal", contexts: [], recurrence: null,
    recurrenceAnchor: "scheduled", completeInstances: [], times: [], completeSlots: {},
    onCompletion: "keep", created: null, completed: null, parent: null, parentPath: null,
    ...p,
  } as Task;
}
function event(p: Partial<CalendarItem>): CalendarItem {
  return {
    kind: "event", path: "e", title: "E", date: TODAY, allDay: false, start: "09:00",
    end: "10:00", done: false, category: "General", recurring: false, ...p,
  } as CalendarItem;
}

// ── Today ────────────────────────────────────────────────────────────────────

test("Today splits timed from anytime and counts what's left", () => {
  const a = todayAgenda(
    [
      task({ title: "Call plumber", scheduled: TODAY, priority: "high" }),
      task({ title: "Standup", scheduled: TODAY, startTime: "09:30", endTime: "09:45" }),
      task({ title: "Order cat food", scheduled: TODAY }),
    ],
    [],
    TODAY
  );
  assert.deepEqual(a.timed.map((r) => r.title), ["Standup"]);
  assert.deepEqual(a.anytime.map((t) => t.title), ["Call plumber", "Order cat food"]); // high first
  assert.equal(a.openCount, 3);
});

test("events are woven into the timeline in clock order but stay uncheckable", () => {
  const a = todayAgenda(
    [task({ title: "Standup", scheduled: TODAY, startTime: "09:30" })],
    [event({ title: "Work", start: "09:00", end: "17:00" }), event({ title: "Spanish", start: "08:15" })],
    TODAY
  );
  assert.deepEqual(a.timed.map((r) => `${r.time} ${r.title}`), [
    "08:15 Spanish",
    "09:00 Work",
    "09:30 Standup",
  ]);
  assert.equal(a.timed.find((r) => r.title === "Work")!.kind, "event");
  assert.equal(a.timed.find((r) => r.title === "Work")!.task, undefined); // nothing to tick
});

test("a multi-slot task contributes one timeline row per slot", () => {
  const litter = task({
    title: "Cat litter tray", scheduled: TODAY,
    times: [
      { time: "08:00", label: "Morning" },
      { time: "13:00", label: "Afternoon" },
      { time: "20:00", label: "Evening" },
    ],
    completeSlots: { [TODAY]: ["08:00"] },
  });
  const a = todayAgenda([litter], [], TODAY);
  assert.deepEqual(a.timed.map((r) => [r.time, r.done]), [
    ["08:00", true],
    ["13:00", false],
    ["20:00", false],
  ]);
  assert.equal(a.timed[0].slotTime, "08:00");
  assert.equal(a.doneCount, 1); // ticked slots count toward today's tally
  assert.equal(a.openCount, 2);
});

test("overdue is pinned separately and never also listed as today's work", () => {
  const late = task({ title: "Tax return", scheduled: TODAY, due: "2026-07-20" });
  const a = todayAgenda([late], [], TODAY);
  assert.deepEqual(a.overdue.map((t) => t.title), ["Tax return"]);
  assert.equal(a.anytime.length, 0); // appears once, at the top
  assert.equal(a.timed.length, 0);
});

test("a task scheduled before today is carried over rather than vanishing", () => {
  const a = todayAgenda([task({ title: "Rolled over", scheduled: "2026-07-25" })], [], TODAY);
  // It used to join "Anytime" with its old date; now it waits in its own group to be triaged.
  assert.deepEqual(a.carried.map((t) => t.title), ["Rolled over"]);
  assert.equal(a.anytime.length, 0);
  assert.equal(a.openCount, 0, "not part of today's plan until accepted back in");
});

test("a carried timed task never lands on today's timeline at its old time", () => {
  // The real case: "Update inventory list", planned for 27 Sep at 12:35, appeared at 12:35 today.
  const a = todayAgenda([task({ title: "Update inventory list", scheduled: "2026-07-20", startTime: "12:35", endTime: "13:35" })], [], TODAY);
  assert.equal(a.timed.length, 0);
  assert.deepEqual(a.carried.map((t) => t.title), ["Update inventory list"]);
});

test("someday tasks never appear in Today", () => {
  const a = todayAgenda([task({ title: "Flipper Zero", status: "someday", scheduled: TODAY })], [], TODAY);
  assert.deepEqual([a.anytime.length, a.carried.length, a.openCount], [0, 0, 0]);
});

test("done-today counts; held and future tasks are excluded", () => {
  const a = todayAgenda(
    [
      task({ title: "Finished", status: "done", completed: TODAY }),
      task({ title: "Old", status: "done", completed: "2026-07-01" }),
      task({ title: "Parked", status: "hold", scheduled: TODAY }),
      task({ title: "Later", scheduled: "2026-08-01" }),
    ],
    [],
    TODAY
  );
  assert.equal(a.doneCount, 1);
  assert.equal(a.openCount, 0);
  assert.equal(a.anytime.length, 0);
});

test("all-day events go to their own strip, not the timeline", () => {
  const a = todayAgenda([], [event({ title: "Office Day", allDay: true, start: null, end: null })], TODAY);
  assert.deepEqual(a.allDayEvents.map((e) => e.title), ["Office Day"]);
  assert.equal(a.timed.length, 0);
});

// ── Week ─────────────────────────────────────────────────────────────────────

test("Week returns 7 consecutive days and keeps empty ones", () => {
  const w = weekAgenda([task({ title: "A", scheduled: "2026-07-29" })], TODAY, 7);
  assert.equal(w.length, 7);
  assert.deepEqual(w.map((g) => g.date)[0], TODAY);
  assert.deepEqual(w.map((g) => g.date)[6], "2026-08-02");
  assert.equal(w.find((g) => g.date === "2026-07-29")!.tasks.length, 1);
  assert.equal(w.find((g) => g.date === "2026-07-28")!.tasks.length, 0); // empty day kept
});

test("Week folds a missed deadline onto the first day, but leaves carried plans to triage", () => {
  const w = weekAgenda(
    [task({ title: "Missed deadline", due: "2026-01-01" }), task({ title: "Old plan", scheduled: "2026-01-01" })],
    TODAY,
    7
  );
  // An overdue deadline must stay in view; a plan for a passed day waits in Today's carried group.
  assert.deepEqual(w[0].tasks.map((t) => t.title), ["Missed deadline"]);
  assert.equal(w.reduce((n, g) => n + g.tasks.length, 0), 1);
});

test("Week ignores tasks beyond the window and closed ones", () => {
  const w = weekAgenda(
    [task({ title: "Far", scheduled: "2026-09-01" }), task({ title: "Done", scheduled: TODAY, status: "done" })],
    TODAY,
    7
  );
  assert.equal(w.reduce((n, g) => n + g.tasks.length, 0), 0);
});

// ── Inbox / Attention / Projects ─────────────────────────────────────────────

test("Inbox is only what has no date at all", () => {
  const list = inboxTasks([
    task({ title: "Undated", priority: "high" }),
    task({ title: "Also undated" }),
    task({ title: "Scheduled", scheduled: TODAY }),
    task({ title: "Due only", due: "2026-08-01" }),
    task({ title: "Held" , status: "hold" }),
  ]);
  assert.deepEqual(list.map((t) => t.title), ["Undated", "Also undated"]);
});

test("unscheduledTasks includes a due-only task, unlike Inbox", () => {
  const list = unscheduledTasks([
    task({ title: "Undated", priority: "high" }),
    task({ title: "Due only", due: "2026-08-01" }),
    task({ title: "Scheduled", scheduled: TODAY }),
    task({ title: "Held", status: "hold" }),
    task({ title: "Done", status: "done" }),
  ]);
  assert.deepEqual(list.map((t) => t.title), ["Undated", "Due only"]);
});

test("Attention separates a broken promise from a plan that slipped", () => {
  const g = attentionTasks(
    [
      task({ title: "Overdue", due: "2026-07-01" }),
      task({ title: "Slipped", scheduled: "2026-07-20" }),
      task({ title: "Parked", status: "hold" }),
      task({ title: "Fine", scheduled: TODAY }),
    ],
    TODAY
  );
  assert.deepEqual(g.overdue.map((t) => t.title), ["Overdue"]);
  assert.deepEqual(g.slipped.map((t) => t.title), ["Slipped"]);
  assert.deepEqual(g.onhold.map((t) => t.title), ["Parked"]);
});

test("a span still running today is not late", () => {
  const g = attentionTasks(
    [
      task({ title: "Running", scheduled: "2026-07-25", endDate: "2026-07-29" }),
      task({ title: "Ended", scheduled: "2026-07-20", endDate: "2026-07-22" }),
    ],
    TODAY
  );
  assert.deepEqual(g.slipped.map((t) => t.title), ["Ended"]);
});

test("Today's headline only says all clear when nothing is late either", () => {
  assert.equal(todayHeadline({ left: 0, late: 0, done: 2 }), "all clear · 2 done");
  assert.equal(todayHeadline({ left: 0, late: 7, done: 0 }), "7 late · 0 done");
  assert.equal(todayHeadline({ left: 3, late: 0, done: 1 }), "3 left · 1 done");
  assert.equal(todayHeadline({ left: 3, late: 7, done: 2 }), "3 left · 7 late · 2 done");
});

test("moving late tasks says when a deadline keeps them late or is passed", () => {
  const passed = { due: "2026-07-20" };
  const soon = { due: "2026-07-28" };
  const free = { due: null };
  assert.equal(movedNote([free], "2026-08-03", TODAY), "");
  assert.equal(movedNote([passed], TODAY, TODAY), " — past its due date, so still late");
  assert.equal(movedNote([passed, passed, free], TODAY, TODAY), " — 2 past their due date, so still late");
  assert.equal(movedNote([soon], "2026-08-03", TODAY), " — after its deadline");
  assert.equal(movedNote([soon, free], "2026-08-03", TODAY), " — 1 now after its deadline");
  assert.equal(movedNote([soon], "2026-07-28", TODAY), "");
  assert.equal(movedNote([soon], null, TODAY), "");
});

test("Projects groups by note, biggest backlog first", () => {
  const groups = groupByProject([
    { projectPath: "a.md", projectName: "Alpha", line: 3, text: "one", scheduled: null, due: null },
    { projectPath: "b.md", projectName: "Beta", line: 1, text: "x", scheduled: "2026-08-01", due: null },
    { projectPath: "a.md", projectName: "Alpha", line: 9, text: "two", scheduled: "2026-07-28", due: null },
  ]);
  assert.deepEqual(groups.map((g) => [g.project, g.tasks.length]), [["Alpha", 2], ["Beta", 1]]);
  assert.deepEqual(groups[0].tasks.map((t) => t.text), ["two", "one"]); // dated first
});

// ── Multi-day tasks + repeat endings ─────────────────────────────────────────

import { readRepeatEnd, showStartHere, spanOf, spanLabel } from "../src/views.ts";
import { taskCoversDay, taskDayIndex, taskLastDay, taskSpanDays } from "../src/task.ts";
import { setCount, setUntil, stripEnd, parseRRule, nextAfter } from "../src/rrule.ts";
import { tasksToItems } from "../src/calendarItem.ts";

const decorate = task({ title: "Decorate spare room", scheduled: "2026-08-01", endDate: "2026-08-05" });

test("a span is inclusive of both ends", () => {
  assert.equal(taskSpanDays(decorate), 5); // 1st–5th is five days, not four
  assert.equal(taskLastDay(decorate), "2026-08-05");
  assert.equal(taskCoversDay(decorate, "2026-08-03"), true);
  assert.equal(taskCoversDay(decorate, "2026-07-31"), false);
  assert.equal(taskCoversDay(decorate, "2026-08-06"), false);
  assert.equal(taskDayIndex(decorate, "2026-08-03"), 3);
  assert.equal(spanLabel(decorate, "2026-08-03"), "3/5");
});

test("a backwards end date is ignored rather than making a zero-day task", () => {
  const wrong = task({ scheduled: "2026-08-05", endDate: "2026-08-01" });
  assert.equal(taskSpanDays(wrong), 1);
  assert.equal(taskLastDay(wrong), "2026-08-05");
});

test("an ordinary single-day task has no span label", () => {
  assert.equal(taskSpanDays(task({ scheduled: "2026-08-01" })), 1);
  assert.equal(spanLabel(task({ scheduled: "2026-08-01" }), "2026-08-01"), "");
});

test("a multi-day task appears on every day it covers, numbered", () => {
  const items = tasksToItems([decorate], "2026-08-01", "2026-08-31");
  assert.equal(items.length, 5);
  assert.deepEqual(items.map((i) => i.date), [
    "2026-08-01", "2026-08-02", "2026-08-03", "2026-08-04", "2026-08-05",
  ]);
  assert.equal(items[2].title, "Decorate spare room (3/5)");
  assert.ok(items.every((i) => i.allDay));
});

test("a span straddling the window edge is clipped, not dropped", () => {
  // The window starts mid-span: the earlier days are outside, the rest still show.
  const items = tasksToItems([decorate], "2026-08-03", "2026-08-31");
  assert.deepEqual(items.map((i) => i.date), ["2026-08-03", "2026-08-04", "2026-08-05"]);
  assert.equal(items[0].title, "Decorate spare room (3/5)"); // still numbered from the real start
});

test("skipMultiDay drops the (idx/span) chips entirely — the calendar grid renders these as one bar instead", () => {
  const items = tasksToItems([decorate], "2026-08-01", "2026-08-31", 15, { skipMultiDay: true });
  assert.equal(items.length, 0);
  // An ordinary single-day task is unaffected — the option only touches the multi-day branch.
  const plain = tasksToItems([task({ title: "Call plumber", scheduled: "2026-08-01" })], "2026-08-01", "2026-08-31", 15, { skipMultiDay: true });
  assert.equal(plain.length, 1);
});

test("Week places a span on each of its days inside the window", () => {
  const w = weekAgenda([decorate], "2026-08-01", 7);
  const withTask = w.filter((g) => g.tasks.length).map((g) => g.date);
  assert.deepEqual(withTask, ["2026-08-01", "2026-08-02", "2026-08-03", "2026-08-04", "2026-08-05"]);
});

test("Today includes a span that started earlier and still runs", () => {
  const a = todayAgenda([decorate], [], "2026-08-03");
  assert.deepEqual(a.anytime.map((t) => t.title), ["Decorate spare room"]);
});

test("spanOf handles the degenerate cases", () => {
  assert.equal(spanOf("2026-08-01", "2026-08-05"), 5);
  assert.equal(spanOf("2026-08-01", null), 1);
  assert.equal(spanOf("2026-08-01", "2026-08-01"), 1);
  assert.equal(spanOf(null, "2026-08-05"), 0);
});

// ── Repeat endings ───────────────────────────────────────────────────────────

test("readRepeatEnd recognises never / until / count", () => {
  assert.deepEqual(readRepeatEnd("FREQ=DAILY"), { kind: "never", until: null, count: null });
  assert.deepEqual(readRepeatEnd("FREQ=DAILY;UNTIL=20260930"), { kind: "on", until: "2026-09-30", count: null });
  assert.deepEqual(readRepeatEnd("FREQ=WEEKLY;COUNT=8"), { kind: "after", until: null, count: 8 });
  assert.deepEqual(readRepeatEnd(null), { kind: "never", until: null, count: null });
});

test("setUntil / setCount replace each other rather than stacking", () => {
  const withUntil = setUntil("FREQ=DAILY;COUNT=5", "2026-09-30");
  assert.ok(withUntil.includes("UNTIL=20260930"));
  assert.ok(!withUntil.includes("COUNT"));
  const withCount = setCount(withUntil, 3);
  assert.ok(withCount.includes("COUNT=3"));
  assert.ok(!withCount.includes("UNTIL"));
  assert.equal(stripEnd(withCount), "FREQ=DAILY");
});

test("a repeat that has ended stops producing occurrences", () => {
  const rule = parseRRule("FREQ=DAILY;UNTIL=20260930")!;
  const start = new Date(Date.UTC(2026, 8, 28));
  assert.notEqual(nextAfter(rule, start, new Date(Date.UTC(2026, 8, 28))), null); // 29th exists
  // Nothing after the UNTIL date — the series is over, so the task completes for good.
  assert.equal(nextAfter(rule, start, new Date(Date.UTC(2026, 8, 30))), null);
});

// ── Recurring tasks across a range ───────────────────────────────────────────

import { expandRecurringTasks } from "../src/views.ts";

const MON = "2026-08-03";
const SUN = "2026-08-09";

test("recurring tasks are expanded across the week, not stuck on one date", () => {
  // The bug this fixes: the litter tray, scheduled 31 Jul and repeating daily, was absent
  // from the week of 3 Aug entirely — so next week's page silently omitted it.
  const litter = task({
    title: "Cat litter tray",
    scheduled: "2026-07-31",
    recurrence: "FREQ=DAILY",
    times: [
      { time: "08:00", label: "Morning" },
      { time: "20:00", label: "Evening" },
    ],
  });
  const rows = expandRecurringTasks([litter], MON, SUN, 15);
  assert.equal(rows.length, 14); // 7 days × 2 slots
  for (let d = 3; d <= 9; d++) assert.equal(rows.filter((r) => r.date === `2026-08-0${d}`).length, 2);
});

test("a weekly recurring task lands on its own weekday only", () => {
  const review = task({ title: "Weekly review", scheduled: "2026-08-02", recurrence: "FREQ=WEEKLY" });
  const rows = expandRecurringTasks([review], MON, SUN, 15);
  assert.deepEqual(rows.map((r) => r.date), ["2026-08-09"]); // the Sunday inside the window
});

test("expandRecurringTasks skips a date in the task's exdates — it's been detached onto its own note", () => {
  const daily = task({ title: "Litter tray", scheduled: MON, recurrence: "FREQ=DAILY", exdates: ["2026-08-05"] });
  const rows = expandRecurringTasks([daily], MON, SUN, 15);
  assert.ok(!rows.some((r) => r.date === "2026-08-05"));
  assert.ok(rows.some((r) => r.date === MON));
});

test("expansion skips done and held recurring tasks", () => {
  const held = task({ title: "Paused", scheduled: MON, recurrence: "FREQ=DAILY", status: "hold" });
  const done = task({ title: "Finished", scheduled: MON, recurrence: "FREQ=DAILY", status: "done" });
  assert.deepEqual(expandRecurringTasks([held, done], MON, SUN, 15), []);
});

test("a future occurrence of a recurring task reads as open, not done", () => {
  const t = task({
    title: "Bins", scheduled: MON, recurrence: "FREQ=DAILY",
    completeInstances: [MON], // only Monday was actually ticked
  });
  const rows = expandRecurringTasks([t], MON, SUN, 15);
  assert.equal(rows.find((r) => r.date === MON)!.done, true);
  assert.equal(rows.find((r) => r.date === "2026-08-05")!.done, false);
});

// ── monthPanelSections ───────────────────────────────────────────────────────

const SEP_TODAY = "2026-09-09"; // an ISO-W37 day

test("monthPanelSections: a section per ISO week + an 'Anytime this month' catch-all", () => {
  const secs = monthPanelSections("2026-09", [], SEP_TODAY);
  assert.deepEqual(secs.map((s) => s.label), [
    "Week 36", "Week 37", "Week 38", "Week 39", "Week 40", "Anytime this month",
  ]);
  const w37 = secs.find((s) => s.key === "2026-W37")!;
  assert.equal(w37.isCurrent, true);
  assert.equal(w37.defaultOpen, true); // current week
  assert.equal(w37.fallbackDate, "2026-09-07"); // that week's Monday
  for (const k of ["2026-W36", "2026-W38", "2026-W39", "2026-W40"]) {
    assert.equal(secs.find((s) => s.key === k)!.defaultOpen, false); // empty, not current
  }
  const anytime = secs.find((s) => s.kind === "month")!;
  assert.equal(anytime.defaultOpen, true);
  assert.equal(anytime.fallbackDate, SEP_TODAY); // today is in the viewed month
});

test("monthPanelSections: tasks land in exactly one section", () => {
  const weekTask = task({ title: "Renew MOT", week: "2026-W38" });
  const monthTask = task({ title: "Renew passport", month: "2026-09" });
  const both = task({ title: "Legacy", month: "2026-09", week: "2026-W39" });
  const secs = monthPanelSections("2026-09", [weekTask, monthTask, both], SEP_TODAY);

  const w38 = secs.find((s) => s.key === "2026-W38")!;
  assert.deepEqual(w38.tasks.map((t) => t.title), ["Renew MOT"]);
  assert.equal(w38.defaultOpen, true); // non-empty

  const w39 = secs.find((s) => s.key === "2026-W39")!;
  assert.deepEqual(w39.tasks.map((t) => t.title), ["Legacy"]); // both-fields task shows here only

  const anytime = secs.find((s) => s.kind === "month")!;
  assert.deepEqual(anytime.tasks.map((t) => t.title), ["Renew passport"]); // NOT "Legacy"
});

test("monthPanelSections: done tasks sort last within a section; catch-all fallback for another month", () => {
  const secs = monthPanelSections(
    "2026-09",
    [
      task({ title: "Zeta", week: "2026-W37" }),
      task({ title: "Alpha done", week: "2026-W37", status: "done" }),
      task({ title: "Beta", week: "2026-W37" }),
    ],
    "2026-07-01" // today is NOT in the viewed month
  );
  assert.deepEqual(secs.find((s) => s.key === "2026-W37")!.tasks.map((t) => t.title), ["Beta", "Zeta", "Alpha done"]);
  assert.equal(secs.find((s) => s.kind === "month")!.fallbackDate, "2026-09-01"); // month-01, not today
});

// ── weekTaskReview ───────────────────────────────────────────────────────────

import { weekTaskReview } from "../src/views.ts";
import { shortDate } from "../src/dates.ts";

const WK_FROM = "2026-09-07"; // Mon, ISO-W37
const WK_TO = "2026-09-13"; // Sun
const WK_TODAY = "2026-09-10"; // Thu — Mon–Wed are past, Fri–Sun still ahead

test("weekTaskReview: a one-off counts as done only when completed inside the week", () => {
  const r = weekTaskReview(
    [
      task({ title: "In week", status: "done", completed: "2026-09-08" }),
      task({ title: "Last week", status: "done", completed: "2026-09-01" }),
      task({ title: "Next week", status: "done", completed: "2026-09-20" }),
    ],
    WK_FROM,
    WK_TO,
    WK_TODAY
  );
  assert.deepEqual(r.doneOneOff.map((t) => t.title), ["In week"]);
  assert.equal(r.counts.done, 1);
});

test("weekTaskReview: past unfinished → missed; today or later → still open; hold is neither", () => {
  const r = weekTaskReview(
    [
      task({ title: "Missed sched", scheduled: "2026-09-08" }),
      task({ title: "Missed due", due: "2026-09-09" }),
      task({ title: "Due today", scheduled: "2026-09-10" }),
      task({ title: "Later this week", scheduled: "2026-09-12" }),
      task({ title: "On hold", scheduled: "2026-09-08", status: "hold" }),
      task({ title: "Outside the week", scheduled: "2026-09-20" }),
    ],
    WK_FROM,
    WK_TO,
    WK_TODAY
  );
  assert.deepEqual(r.missedOneOff.map((t) => t.title), ["Missed sched", "Missed due"]);
  assert.deepEqual(r.stillOpen.map((t) => t.title), ["Due today", "Later this week"]);
  assert.deepEqual(r.counts, { done: 0, missed: 2, open: 2 });
});

test("weekTaskReview: recurring done from completeInstances even after the anchor rolled past the week; exdate is not a miss", () => {
  const burpees = task({
    title: "Burpees",
    scheduled: "2026-09-11", // anchor has already advanced past the completed days
    recurrence: "FREQ=DAILY",
    completeInstances: ["2026-09-07", "2026-09-08", "2026-09-09"],
    exdates: ["2026-09-10"], // that occurrence was detached onto its own note
  });
  const r = weekTaskReview([burpees], WK_FROM, WK_TO, WK_TODAY);
  assert.deepEqual(r.doneRecurring[0].dates, ["2026-09-07", "2026-09-08", "2026-09-09"]);
  assert.equal(r.missedRecurring.length, 0);
  assert.deepEqual(r.stillOpen.map((t) => t.title), ["Burpees"]); // 09-11…09-13 still ahead
  assert.equal(r.counts.done, 3);
});

test("weekTaskReview: a past recurring occurrence left unticked is a miss", () => {
  const reading = task({
    title: "Reading",
    scheduled: "2026-09-07",
    recurrence: "FREQ=DAILY",
    completeInstances: ["2026-09-07", "2026-09-09"],
  });
  const r = weekTaskReview([reading], WK_FROM, WK_TO, WK_TODAY);
  assert.deepEqual(r.doneRecurring[0].dates, ["2026-09-07", "2026-09-09"]);
  assert.deepEqual(r.missedRecurring[0].dates, ["2026-09-08"]);
});

test("weekTaskReview: a multi-slot recurring day is done only once its last slot is ticked", () => {
  const litter = task({
    title: "Litter tray",
    scheduled: "2026-09-07",
    recurrence: "FREQ=DAILY",
    times: [
      { time: "08:00", label: "" },
      { time: "20:00", label: "" },
    ],
    completeSlots: {
      "2026-09-07": ["08:00", "20:00"], // finished
      "2026-09-08": ["08:00"], // partial → not done
    },
  });
  const r = weekTaskReview([litter], WK_FROM, WK_TO, "2026-09-09");
  assert.deepEqual(r.doneRecurring[0].dates, ["2026-09-07"]);
  assert.deepEqual(r.missedRecurring[0].dates, ["2026-09-08"]);
});

test("showStartHere: only on a Planner with nothing in it, until hidden", () => {
  assert.equal(showStartHere({ tasks: 0, projects: 0, events: 0, hidden: false }), true);
  assert.equal(showStartHere({ tasks: 1, projects: 0, events: 0, hidden: false }), false);
  assert.equal(showStartHere({ tasks: 0, projects: 1, events: 0, hidden: false }), false);
  assert.equal(showStartHere({ tasks: 0, projects: 0, events: 2, hidden: false }), false);
  assert.equal(showStartHere({ tasks: 0, projects: 0, events: 0, hidden: true }), false);
});
