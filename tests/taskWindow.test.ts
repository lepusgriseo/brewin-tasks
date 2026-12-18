import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTaskWindowFields, fieldShown, TASK_WINDOW_FIELDS } from "../src/taskWindow.ts";

const off = { reminder: false, depends: false, checklist: false, endDate: false };

test("every field starts switched off, whatever the saved settings hold", () => {
  assert.deepEqual(cleanTaskWindowFields(undefined), off);
  assert.deepEqual(cleanTaskWindowFields(null), off);
  assert.deepEqual(cleanTaskWindowFields("yes"), off);
  assert.deepEqual(cleanTaskWindowFields({ reminder: "true", depends: 1, checklist: null }), off);
});

test("only a plain true switches a field on, and unknown keys are dropped", () => {
  assert.deepEqual(cleanTaskWindowFields({ depends: true, endDate: true, other: true }), { ...off, depends: true, endDate: true });
  assert.deepEqual(Object.keys(cleanTaskWindowFields({})), TASK_WINDOW_FIELDS.map((f) => f.key));
});

test("a field a task already uses is shown even when it is switched off", () => {
  assert.equal(fieldShown(off, "reminder", false), false);
  assert.equal(fieldShown(off, "reminder", true), true);
  assert.equal(fieldShown({ ...off, reminder: true }, "reminder", false), true);
});
