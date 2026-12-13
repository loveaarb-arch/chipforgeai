import { test } from "node:test";
import assert from "node:assert/strict";
import { processRevenueCatEvent } from "./webhook-event";

test("dashboard TEST acknowledges without a customer lookup or balance mutation", async () => {
  let calls = 0;
  const result = await processRevenueCatEvent({
    event: {
      type: "TEST",
      app_user_id: "synthetic-dashboard-customer",
      environment: "SANDBOX",
      store: "PLAY_STORE",
      product_id: "test_product",
    },
  }, async () => { calls++; throw new Error("No customer should be queried."); });
  assert.deepEqual(result, { received: true, test: true });
  assert.equal(calls, 0);
});

test("TEST does not require an actual account identifier", async () => {
  assert.deepEqual(await processRevenueCatEvent(
    { event: { type: "TEST" } },
    async () => { throw new Error("Test events must not reconcile."); },
  ), { received: true, test: true });
});

test("purchase and refund events reconcile by account, never by supplied price or credits", async () => {
  for (const type of ["NON_RENEWING_PURCHASE", "CANCELLATION", "REFUND", undefined]) {
    const calls: string[] = [];
    const result = await processRevenueCatEvent({
      event: { type, app_user_id: "verified-later", price: 0, quantity: 999999 },
    }, async userId => { calls.push(userId); });
    assert.deepEqual(result, { received: true });
    assert.deepEqual(calls, ["verified-later"]);
  }
});

test("non-test events require a nonempty bounded account identifier", async () => {
  for (const payload of [
    {}, { event: {} }, { event: { type: "REFUND" } },
    { event: { type: "REFUND", app_user_id: "" } },
    { event: { type: "REFUND", app_user_id: "x".repeat(201) } },
  ]) {
    await assert.rejects(() => processRevenueCatEvent(payload, async () => {
      assert.fail("Malformed events must not reconcile.");
    }));
  }
});

test("real reconciliation failures propagate for webhook retries", async () => {
  await assert.rejects(() => processRevenueCatEvent(
    { event: { type: "REFUND", app_user_id: "verified-later" } },
    async () => { throw new Error("Verification temporarily unavailable"); },
  ), /Verification temporarily unavailable/);
});
