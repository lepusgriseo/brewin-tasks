import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWhen } from "../src/scheduleText.ts";
import { parseInlineTask, writeInlineTask } from "../src/inlineTask.ts";
import { stepDays, stepDrop } from "../src/calendarItem.ts";

const TODAY = "2026-12-30"; // a Wednesday
const when = (s: string) => {
  const w = parseWhen(s, TODAY);
  return w && [w.date, w.endDate, w.startTime, w.endTime, w.allDay];
};

test("typed days, times and spans", () => {
  assert.deepEqual(when("fri 2-4pm"), ["2027-01-01", null, "14:00", "16:00", false]);
  assert.deepEqual(when("tomorrow all day"), ["2026-12-31", null, null, null, true]);
  assert.deepEqual(when("12-14 jan"), ["2027-01-12", "2027-01-14", null, null, false]);
  assert.deepEqual(when("30 dec - 2 jan"), ["2026-12-30", "2027-01-02", null, null, false]);
  assert.deepEqual(when("at 9 for 1h"), [null, null, "09:00", "10:00", false]);
  assert.equal(when("whenever"), null);
});

test("a step takes a time and a last day, and nothing else on its line changes", () => {
  const line = "- [ ] Paint hall <!-- c --> [due:: 2027-02-01] #next";
  const timed = writeInlineTask(line, { scheduled: "2027-01-09", startTime: "14:00", endTime: "16:00" }, TODAY);
  assert.equal(timed, line + " [scheduled:: 2027-01-09] [time:: 14:00-16:00]");
  const t = parseInlineTask(timed)!;
  assert.deepEqual([t.startTime, t.endTime, t.end, t.text], ["14:00", "16:00", null, "Paint hall <!-- c -->".replace(" <!-- c -->", "")]);
  assert.equal(writeInlineTask(timed, { startTime: null, endTime: null }, TODAY), line + " [scheduled:: 2027-01-09]");
  assert.equal(writeInlineTask(timed, { scheduled: null }, TODAY), line);
});

test("moving a step's day carries its span and keeps its time", () => {
  const line = "- [ ] Floor [scheduled:: 2027-01-09] [end:: 2027-01-11] [time:: 09:00-17:00]";
  const moved = writeInlineTask(line, { scheduled: "2027-01-16" }, TODAY);
  const t = parseInlineTask(moved)!;
  assert.deepEqual([t.scheduled, t.end, t.startTime], ["2027-01-16", "2027-01-18", "09:00"]);
});

test("in an emoji line the fields sit before the emoji dates", () => {
  assert.equal(writeInlineTask("- [ ] Pack ⏳ 2027-01-09", { startTime: "08:00", endTime: null }, TODAY), "- [ ] Pack [time:: 08:00] ⏳ 2027-01-09");
});

test("a step's days on the calendar", () => {
  const s = { scheduled: "2027-01-09", due: null, startTime: "09:00", endTime: null, endDate: "2027-01-11" };
  assert.deepEqual(stepDays(s, "2027-01-10", "2027-01-31").map((d) => [d.date, d.start, d.end, d.of]), [["2027-01-10", "09:00", "10:00", " (2/3)"], ["2027-01-11", "09:00", "10:00", " (3/3)"]]);
  assert.deepEqual(stepDays({ scheduled: null, due: "2027-01-05", startTime: "09:00" }, "2027-01-01", "2027-01-31"), [{ date: "2027-01-05", start: null, end: null, of: "" }]);
});

test("dropping a step: hour grid, all-day band, month cell, and the second day of a long one", () => {
  const timed = { scheduled: "2027-01-09", startTime: "09:00", endTime: "11:00" };
  assert.deepEqual(stepDrop(timed, "2027-01-09", "2027-01-10", "time", 14 * 60, 60), { scheduled: "2027-01-10", endDate: null, startTime: "14:00", endTime: "16:00" });
  assert.deepEqual(stepDrop(timed, "2027-01-09", "2027-01-10", "allday", null, 60).startTime, null);
  assert.deepEqual(stepDrop(timed, "2027-01-09", "2027-01-12", "day", null, 60), { scheduled: "2027-01-12", endDate: null, startTime: "09:00", endTime: "11:00" });
  const long = { scheduled: "2027-01-09", endDate: "2027-01-11" };
  assert.deepEqual(stepDrop(long, "2027-01-10", "2027-01-17", "day", null, 60), { scheduled: "2027-01-16", endDate: "2027-01-18", startTime: null, endTime: null });
  assert.equal(stepDrop({ scheduled: null }, "2027-01-09", "2027-01-09", "time", 23 * 60 + 30, 60).endTime, "23:59");
});
