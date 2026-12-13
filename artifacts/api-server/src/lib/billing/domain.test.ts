import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, cycleAt, newAccount, refreshCycle, refreshMonth, overageNanos, defaultPolicy, assertPolicyReady, aiNanos, money, scenarioSchema, policySchema } from "./domain";
import { forecast } from "./finance";
import { fulfillable, mappedProducts, type Purchase } from "./purchases";
import { approvedPack } from "./approved-packs";

test("three-month allowance: October 25 -> January 25, monthly renewal does not reset", () => {
  const a = newAccount("2025-10-25T12:00:00.000Z", new Date("2025-10-25T12:00:00Z"));
  a.included = 20_000; a.paid = 123;
  refreshCycle(a, new Date("2025-11-25T12:00:00Z"));
  assert.equal(a.included, 20_000);
  refreshCycle(a, new Date("2026-01-25T12:00:00Z"));
  assert.equal(a.included, 50_000); assert.equal(a.paid, 123);
  assert.equal(a.cycleEnd, "2026-04-25T12:00:00.000Z");
});
test("end-of-month clamps to original anchor without drifting", () => {
  const anchor = new Date("2026-01-31T23:15:00Z");
  assert.equal(addMonths(anchor, 3).toISOString(), "2026-04-30T23:15:00.000Z");
  assert.equal(addMonths(anchor, 6).toISOString(), "2026-07-31T23:15:00.000Z");
  assert.equal(cycleAt(anchor.toISOString(), new Date("2026-04-30T23:14:59Z")).cycleStart, anchor.toISOString());
});
test("leap-year original anchor and multi-year lapse keep original cycle", () => {
  const anchor = "2024-02-29T08:00:00.000Z";
  assert.equal(cycleAt(anchor, new Date("2025-02-28T08:00:00Z")).cycleEnd, "2025-05-29T08:00:00.000Z");
  assert.equal(cycleAt(anchor, new Date("2028-02-29T08:00:00Z")).cycleStart, "2028-02-29T08:00:00.000Z");
});
test("a pending reservation cannot disappear at reset", () => {
  const a = newAccount("2026-01-01T00:00:00Z", new Date("2026-01-01T00:00:00Z"));
  a.reservedInput = 100;
  assert.throws(() => refreshCycle(a, new Date("2026-04-01T00:00:00Z")), /reconciliation/);
});
test("unknown output and FPGA budgets block activation; false flags are not review", () => {
  assert.throws(() => assertPolicyReady(defaultPolicy));
  assertPolicyReady({ ...defaultPolicy, reviewed: true });
  assert.throws(() => assertPolicyReady({ ...defaultPolicy, reviewed: true, outputTokensPerCycle: null }));
});
test("duplicate store mappings are rejected", () => {
  assert.throws(() => policySchema.parse({ ...defaultPolicy, topUps: [{ productId: "a", tokens: 100 }, { productId: "a", tokens: 200 }] }));
});
test("approved consumables have exact immutable quantities and base prices", () => {
  const mapped = mappedProducts({ policy: defaultPolicy, scenario: scenarioSchema.parse({}), expenses: [] });
  assert.deepEqual(mapped.map(p => [p.productId, p.quantity, p.usdCents]), [
    ["chipforge.input_tokens_100", 100, 599],
    ["chipforge.builds_2", 2, 199],
    ["chipforge.processing_credit_599", 599, 599],
  ]);
  for (const p of mapped) assert.ok(approvedPack(p.productId, p.kind, p.quantity));
  assert.equal(approvedPack("chipforge.input_tokens_100", "input", 101), undefined);
  assert.equal(approvedPack("chipforge.builds_2", "ai", 2), undefined);
});
test("build and processing forecasts buy complete packs, not fractional checkouts", () => {
  const row = forecast(scenarioSchema.parse({ inputPerUserPerMonth: 0, outputPerUserPerMonth: 0,
    buildsPerUserPerMonth: 11 }))[1]!;
  // $12.99 subscription + ten 100-token packs ($59.90) + one 2-build pack ($1.99).
  assert.equal(row.revenue, "74.88");
  assert.equal(row.builds, 11);
  const processing = forecast(scenarioSchema.parse({ inputPerUserPerMonth: 0, outputPerUserPerMonth: 50_000,
    outputCentsPerMillion: 100_000 }))[1]!;
  // Provider demand $50.0025, retail overage $94.005: sixteen $5.99 credit packs.
  assert.equal(processing.revenue, "168.73");
});
test("precise money includes cached discount and no duplicate reasoning cost", () => {
  assert.equal(money(aiNanos(100_000, 100_000)), "1.75");
  assert.equal(money(aiNanos(100_000, 0, 100_000)), "0.03");
  assert.equal(money(-12_747_000_000n), "-12.75");
});
test("forecast input resets every THREE months, not monthly; no purchase doesn't invent debt", () => {
  const s = scenarioSchema.parse({});
  const month1 = forecast(s)[0]!;
  const month2 = forecast({ ...s, cycleMonth: 2 })[0]!;
  const month3 = forecast({ ...s, cycleMonth: 3 })[0]!;
  assert.equal(month1.inputTokens, 50_000);
  assert.equal(month2.inputTokens, 0); assert.equal(month3.inputTokens, 0);
  assert.equal(month2.paidInputTokens, 0);
  // In month two, meeting 100k monthly demand plus 1k extras means BUYING 101k,
  // not silently granting another monthly 100k included allowance.
  const paid = forecast({ ...s, cycleMonth: 2 })[1]!;
  assert.equal(paid.paidInputTokens, 101_000);
  assert.equal(paid.revenue, "6062.89");
});
test("approved input pack pricing, Apple fee, and FPGA rate arithmetic", () => {
  const rows = forecast(scenarioSchema.parse({}));
  assert.equal(rows[1]!.revenue, "3067.89");
  assert.equal(rows[1]!.apple, "920.37");
  assert.equal(rows[0]!.fpga, "0.08");
  assert.equal(rows[4]!.fpga, "808.40");
  const reduced = forecast(scenarioSchema.parse({ applePercent: 15 }));
  assert.equal(reduced[1]!.apple, "460.18");
});
test("agreed defaults have no global cap, exactly 9,000 output/call and distinct monthly resets", () => {
  assert.equal(defaultPolicy.maxOutputTokensPerCall, 9_000);
  assert.equal(policySchema.parse(defaultPolicy).maxOutputTokensPerCall, 9_000);
  assert.equal(defaultPolicy.monthlyAiBudgetCentsPerUser, 300);
  assert.equal("globalAiBudgetCentsPerMonth" in defaultPolicy, false);
  assert.equal(defaultPolicy.buildsPerMonth, 10);
  assert.equal(defaultPolicy.storageBytesPerAccount, 1_000_000_000);
  assert.equal(defaultPolicy.downloadBytesPerCycle, 100_000_000);
  const a = newAccount("2026-01-31T12:00:00Z", new Date("2026-01-31T12:00:00Z"));
  a.included = 20_000; a.builds = 10; a.paidBuilds = 7;
  a.aiSpentNanos = "3000000000"; a.aiCreditNanos = "5000000000";
  refreshMonth(a, new Date("2026-02-28T12:00:00Z"));
  assert.equal(a.builds, 0); assert.equal(a.paidBuilds, 7); assert.equal(a.included, 20_000);
  assert.equal(a.aiSpentNanos, "0"); assert.equal(a.aiCreditNanos, "5000000000");
  assert.equal(a.monthEnd, "2026-03-31T12:00:00.000Z");
  a.aiReservedNanos = "1";
  assert.throws(() => refreshMonth(a, new Date("2026-03-31T12:00:00Z")), /reconciliation/);
});
test("monthly overage charges exactly twice cost past $3, not all processing", () => {
  assert.equal(overageNanos(2_900_000_000n, 200_000_000n, 3_000_000_000n), 200_000_000n);
  assert.equal(overageNanos(3_000_000_000n, 1_000_000_000n, 3_000_000_000n), 2_000_000_000n);
});
test("verified monthly dates override anchor calendar when renewal changes", () => {
  const a = newAccount("2026-01-01T00:00:00Z", new Date("2026-02-17T00:00:00Z"));
  refreshMonth(a, new Date("2026-02-17T00:00:00Z"), "2026-02-15T00:00:00Z", "2026-03-15T00:00:00Z");
  assert.equal(a.monthEnd, "2026-03-15T00:00:00Z");
});
test("available credits reduce usage costs once, never produce negative expense", () => {
  const row = forecast(scenarioSchema.parse({ availableCreditCents: 100_000 }))[0]!;
  assert.equal(row.replit, "0.00");
});
test("only verified production, purchased Apple transactions are fulfillable", () => {
  const p = { environment: "production", store: "app_store", ownership: "purchased", customer_id: "test",
    store_purchase_identifier: "tx", quantity: 1, status: "owned" } as Purchase;
  assert.equal(fulfillable(p, "test"), true);
  for (const patch of [{ store: "test_store" }, { environment: "sandbox" }, { quantity: -1 },
    { ownership: "family_shared" }, { status: "pending" }, { customer_id: "other" }]) {
    assert.equal(fulfillable({ ...p, ...patch }, "test"), false);
  }
});
