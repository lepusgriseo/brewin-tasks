import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryFm, deliveryOf, expectedText, guessCarrier, isLate, nextStage, plainTitle, trackingTarget } from "../src/delivery";

test("delivery: read and written, ordinary tasks left alone", () => {
  assert.equal(deliveryOf({ status: "todo" }), null);
  assert.equal(deliveryOf({ delivery: "lost in space" }), null);
  const d = deliveryOf({ delivery: "Dispatched", carrier: "Evri", tracking: "H01 23", retailer: "Shop", ordered: "2026-12-10", item: "[[Inventory/Kettle|Kettle]]" })!;
  assert.deepEqual(d, { stage: "dispatched", carrier: "Evri", tracking: "H0123", retailer: "Shop", ordered: "2026-12-10", delivered: null, item: "Inventory/Kettle" });
  assert.deepEqual(deliveryOf(deliveryFm(d)), d);
  assert.equal(deliveryFm({ ...d, carrier: "" }).carrier, null);
  const r = deliveryOf({ delivery: "ordered", item: "[[G2 refill]]", restock: 6, paid: "£7.20" })!;
  assert.equal(r.restock, 6);
  assert.equal(r.paid, 7.2);
  assert.deepEqual(deliveryOf(deliveryFm(r)), r);
  assert.equal(deliveryOf({ delivery: "ordered", restock: "lots" })!.restock, undefined);
});

test("delivery: stages, tracking links, carrier guesses, late and expected days", () => {
  assert.equal(nextStage("ordered"), "dispatched");
  assert.equal(nextStage("missed"), "delivered");
  assert.deepEqual(trackingTarget("ups", "1Z 999"), { url: "https://www.ups.com/track?tracknum=1Z999", paste: false });
  assert.deepEqual(trackingTarget("Royal Mail", "AB123456789GB"), { url: "https://www.royalmail.com/track-your-item", paste: true });
  assert.equal(trackingTarget("Pigeon", "1"), null);
  assert.equal(trackingTarget("Yodel", "JD1")?.url, "https://inpost.co.uk/tracking/result?parcel_code=JD1");
  assert.equal(guessCarrier("1z12345e0205271688"), "UPS");
  assert.equal(guessCarrier("TBA123456789012"), "Amazon");
  assert.equal(guessCarrier("ab 123456789 gb"), "Royal Mail");
  assert.equal(guessCarrier("1234567890"), "");
  assert.equal(isLate({ stage: "dispatched" }, "2026-12-11", "2026-12-12"), true);
  assert.equal(isLate({ stage: "delivered" }, "2026-12-11", "2026-12-12"), false);
  assert.equal(expectedText(null, "2026-12-12", "2026-12-12"), "today");
  assert.equal(expectedText(null, "2026-12-13", "2026-12-12"), "tomorrow");
  assert.equal(expectedText("2026-12-14", "2026-12-16", "2026-12-12"), "Mon 14 Dec to Wed 16 Dec");
});

test("delivery: the view's groups", async () => {
  const { groupDeliveries, deliveriesToCome } = await import("../src/delivery");
  const d = (stage: string, extra: Record<string, unknown> = {}) => ({ delivery: deliveryOf({ delivery: stage, ...extra }), status: stage === "delivered" ? "done" : "todo", scheduled: null as string | null, due: null as string | null });
  const tasks = [
    { ...d("dispatched"), due: "2026-12-11" },
    { ...d("ordered"), due: "2026-12-15" },
    { ...d("out for delivery"), due: "2026-12-12" },
    { ...d("ordered"), scheduled: "2026-12-12", due: "2026-12-14" },
    { ...d("ordered") },
    { ...d("returning"), due: "2026-12-01" },
    { ...d("delivered", { delivered: "2026-12-10" }), due: "2026-12-10" },
    { ...d("delivered", { delivered: "2026-11-01" }), due: "2026-11-01" },
    { status: "todo", due: "2026-12-12", scheduled: null, delivery: null },
  ];
  const g = groupDeliveries(tasks, "2026-12-12");
  assert.deepEqual([g.late.length, g.today.length, g.coming.length, g.undated.length, g.goingBack.length, g.delivered.length], [1, 2, 1, 1, 1, 1]);
  assert.equal(g.today[0].due, "2026-12-12");
  assert.equal(deliveriesToCome(tasks), 5);
});

test("delivery: the leading box is dropped for messages", () => {
  assert.equal(plainTitle("📦 New keyboard"), "New keyboard");
  assert.equal(plainTitle("New keyboard"), "New keyboard");
});
