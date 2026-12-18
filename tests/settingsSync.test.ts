import { test } from "node:test";
import assert from "node:assert/strict";
import { changedKeys, mergeSettings, snapshot } from "../src/settingsSync.ts";

test("a copy changed in one setting reports only that one", () => {
  const before = { menuOrder: ["a"], planPanelOpen: true, categories: [{ name: "x" }] };
  const now = { ...before, planPanelOpen: false };
  assert.deepEqual(changedKeys(before, now), ["planPanelOpen"]);
  assert.deepEqual(changedKeys(before, snapshot(before)), []);
});

test("the other device's change survives a save that didn't touch it", () => {
  // The incident: the desktop set a menu order; the phone, which had not received it yet, saved.
  const phoneBefore = { menuOrder: [], planPanelOpen: true, timeSlotMinutes: 60 };
  const phoneNow = { menuOrder: [], planPanelOpen: false, timeSlotMinutes: 15 };
  const disk = { menuOrder: ["today", "attention"], planPanelOpen: true, timeSlotMinutes: 60 };
  assert.deepEqual(mergeSettings(disk, phoneBefore, phoneNow), {
    menuOrder: ["today", "attention"], // the desktop's, kept
    planPanelOpen: false, // the phone's own change
    timeSlotMinutes: 15, // the phone's own change
  });
});

test("a setting changed here wins over the same one changed elsewhere", () => {
  const before = { a: 1, b: 1 };
  assert.deepEqual(mergeSettings({ a: 2, b: 9 }, before, { a: 5, b: 1 }), { a: 5, b: 9 });
});

test("a setting taken away here is taken off the disk, and one the disk gained stays", () => {
  const out = mergeSettings({ old: [1], fromElsewhere: true }, { old: [1] }, {});
  assert.deepEqual(out, { fromElsewhere: true });
});

test("nothing changed here writes the disk copy as it is", () => {
  const disk = { a: [1, 2], b: { c: 1 } };
  assert.deepEqual(mergeSettings(disk, snapshot(disk), snapshot(disk)), disk);
});
