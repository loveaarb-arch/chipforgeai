import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, pool, usageAccountsTable as accounts, usageEventsTable as events, usageSettingsTable as configs } from "@workspace/db";
import { eq } from "drizzle-orm";
import { settings, mutate, reserveAi, settleAi, storageMutation, recordBuildStart, recordBuildFinish } from "./store";
import { type Settings, type Account } from "./domain";
import { applyVerifiedPurchases, type Purchase } from "./purchases";

test("real PostgreSQL ledger: concurrency, settlement, unknown usage and persistent period anchor", async () => {
  const id = `billing-test-${randomUUID()}`;
  const saved = await settings();
  const access = { subscribed: true, complimentaryAccess: false, subscriptionStartedAt: "2026-01-31T12:00:00Z" };
  try {
    const enabled: Settings = { ...saved, policy: { ...saved.policy, enabled: true, reviewed: true,
      outputTokensPerCycle: 1000, buildsPerMonth: 10,
      storageBytesPerAccount: 2000, downloadBytesPerCycle: 2000, monthlyAiBudgetCentsPerUser: 300 },
      global: { month: new Date().toISOString().slice(0, 7), spent: "0", reserved: "0" } };
    await db.update(configs).set({ data: enabled }).where(eq(configs.id, "billing"));
    await mutate(id, access, async ({ a }) => { a.included = 100; a.paid = 50; });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => reserveAi(id, 50, 100, access)));
    const passed = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
    assert.equal(passed.length, 3, "exactly 150 input tokens can be reserved, even across simultaneous transactions");
    await settleAi(id, passed[0]!, { prompt_tokens: 40, completion_tokens: 10,
      completion_tokens_details: { reasoning_tokens: 5 } }, "provider-test-only");
    await settleAi(id, passed[0]!, { prompt_tokens: 40, completion_tokens: 10 });
    let [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    let a = row!.data as Account;
    assert.equal(a.included, 60); assert.equal(a.paid, 50);
    assert.equal(a.input, 40); assert.equal(a.output, 10); assert.equal(a.reasoning, 5);
    assert.equal(a.reservedInput, 100);
    await settleAi(id, passed[1]!, null);
    [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    assert.equal((row!.data as Account).reservedInput, 100, "unknown provider usage must retain its reservation");
    // Explicit owner/provider reconciliation can settle the formerly unknown event.
    await settleAi(id, passed[1]!, { prompt_tokens: 20, completion_tokens: 0 });
    await settleAi(id, passed[2]!, { prompt_tokens: 50, completion_tokens: 0 });
    [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    a = row!.data as Account;
    assert.equal(a.included, 0); assert.equal(a.paid, 40);
    await mutate(id, { ...access, subscriptionStartedAt: new Date().toISOString() }, async ({ a }) => {
      assert.equal(a.anchor, access.subscriptionStartedAt, "resubscription does not restart original anchor");
    });
    await mutate(id, { subscribed: false, complimentaryAccess: false }, async ({ a }) => {
      a.paid -= 100; // A refunded already-spent purchase becomes a deficit, not an invented grant.
    });
    await assert.rejects(() => reserveAi(id, 1, 1, access), /purchase|input|Reduce/);
    await storageMutation(id, 1500, "reserve");
    await assert.rejects(() => storageMutation(id, 1000, "reserve"), /storage allowance/);
    await storageMutation(id, 1500, "commit");
    await storageMutation(id, 100, "download");
    await assert.rejects(() => storageMutation(id, 2000, "download"), /download allowance/);
    const artifact = randomUUID();
    await storageMutation(id, 100, "reserve", artifact);
    await storageMutation(id, 100, "reserve", artifact);
    await storageMutation(id, 100, "commit", artifact);
    await storageMutation(id, 100, "commit", artifact);
    await storageMutation(id, 100, "delete", artifact);
    await storageMutation(id, 100, "delete", artifact);
    [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    assert.equal((row!.data as Account).storedBytes, 1500);
    assert.equal((row!.data as Account).reservedStorageBytes, 0);
    const [config] = await db.select().from(configs).where(eq(configs.id, "billing"));
    assert.equal(BigInt((config!.data as Settings).global!.reserved), 0n);
    // New credit types are verified, idempotent, and distinct from input tokens.
    const aiMapping = { product: { id: "test-ai-credit" }, kind: "ai" as const, quantity: 500 };
    const buildMapping = { product: { id: "test-build-credit" }, kind: "build" as const, quantity: 1 };
    const purchase = (productId: string): Purchase => ({ id: randomUUID(), customer_id: id,
      original_customer_id: id, product_id: productId, quantity: 1, status: "owned",
      environment: "production", store: "app_store", ownership: "purchased",
      store_purchase_identifier: `test-${randomUUID()}` });
    const aiPurchase = purchase(aiMapping.product.id), buildPurchase = purchase(buildMapping.product.id);
    await mutate(id, access, async ({ s, a }) => {
      s.policy.outputTokensPerCycle = 50_000;
      a.included = 0; a.paid = 1000; a.aiSpentNanos = "2999000000";
    });
    await assert.rejects(() => reserveAi(id, 50, 100, access), /AI credit/);
    await applyVerifiedPurchases(id, access, [aiMapping, buildMapping], [aiPurchase, aiPurchase, buildPurchase]);
    const calls = await Promise.all([reserveAi(id, 50, 100, access), reserveAi(id, 50, 100, access)]);
    // Finish in reverse order. Both reserve against one shared allowance; no
    // request can spend reserved credits twice or gain free usage from ordering.
    await settleAi(id, calls[1]!, { prompt_tokens: 50, completion_tokens: 100 });
    await settleAi(id, calls[0]!, { prompt_tokens: 50, completion_tokens: 100 });
    await settleAi(id, calls[0]!, { prompt_tokens: 50, completion_tokens: 100 });
    [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    a = row!.data as Account;
    assert.equal(a.aiSpentNanos, "3002250000");
    assert.equal(a.aiChargedNanos, "4500000");
    assert.equal(a.aiCreditNanos, "4995500000");
    assert.equal(a.aiCreditReservedNanos, "0");
    assert.equal(a.aiReservedNanos, "0");
    assert.equal(a.paid, 900, "both purchased tokens and AI overage are consumed");
    assert.equal(a.paidBuilds, 1);
    await mutate(id, access, async ({ a }) => { a.builds = 10; });
    const rejectedBuild = randomUUID();
    await recordBuildStart(id, rejectedBuild, access);
    await recordBuildStart(id, rejectedBuild, access); // duplicate admission cannot double-debit
    await recordBuildFinish(id, rejectedBuild, { status: "rejected", runtimeMs: 0, stages: [] });
    const paidBuild = randomUUID();
    await recordBuildStart(id, paidBuild, access);
    await recordBuildFinish(id, paidBuild, { status: "succeeded", runtimeMs: 1000, stages: [] });
    await assert.rejects(() => recordBuildStart(id, randomUUID(), access), /included monthly builds/);
    // Refunds recover the originally fulfilled units even without a mapping.
    await applyVerifiedPurchases(id, access, [], [{ ...buildPurchase, status: "refunded" }, { ...aiPurchase, status: "refunded" }]);
    await applyVerifiedPurchases(id, access, [aiMapping, buildMapping], [aiPurchase, buildPurchase]);
    [row] = await db.select().from(accounts).where(eq(accounts.userId, id));
    assert.equal((row!.data as Account).paidBuilds, -1);
    assert.equal((row!.data as Account).aiCreditNanos, "-4500000");
    // Provider overrun is an incident: retain bounds and suspend all model
    // dispatch, rather than converting the whole app into unmetered free use.
    await mutate(id, access, async ({ a }) => { a.paid = 1000; a.aiCreditNanos = "1000000000"; });
    const overrun = await reserveAi(id, 10, 10, access);
    assert.equal(await settleAi(id, overrun, { prompt_tokens: 11, completion_tokens: 1 }), "unknown");
    const incident = await settings();
    assert.equal(incident.suspended, true); assert.equal(incident.policy.enabled, false);

    const mapping = [{ product: { id: "verified-test-product" }, tokens: 100 }];
    const p = { id: randomUUID(), customer_id: id, original_customer_id: id, product_id: mapping[0]!.product.id,
      quantity: 1, status: "owned", environment: "production", store: "app_store", ownership: "purchased",
      store_purchase_identifier: `test-${randomUUID()}`, revenue_in_usd: { currency: "USD", gross: 5, tax: 0, proceeds: 3.5 } } as Purchase;
    const before = (await db.select().from(accounts).where(eq(accounts.userId, id)))[0]!.data as Account;
    await applyVerifiedPurchases(id, access, mapping, [p, p]);
    await applyVerifiedPurchases(id, access, mapping, [p]);
    let purchased = (await db.select().from(accounts).where(eq(accounts.userId, id)))[0]!.data as Account;
    assert.equal(purchased.paid, before.paid + 100, "duplicates grant exactly once");
    await applyVerifiedPurchases(id, access, [], [{ ...p, status: "refunded" }]);
    await applyVerifiedPurchases(id, access, mapping, [p]);
    purchased = (await db.select().from(accounts).where(eq(accounts.userId, id)))[0]!.data as Account;
    assert.equal(purchased.paid, before.paid, "refund survives catalog removal and delayed owned response");
    const refundFirst = { ...p, store_purchase_identifier: `test-${randomUUID()}`, status: "refunded" };
    await applyVerifiedPurchases(id, access, mapping, [refundFirst]);
    await applyVerifiedPurchases(id, access, mapping, [{ ...refundFirst, status: "owned" }]);
    const after = (await db.select().from(accounts).where(eq(accounts.userId, id)))[0]!.data as Account;
    assert.equal(after.paid, before.paid, "refund-first tombstone never grants later");
    const otherUser = `${id}-other`;
    try {
      await assert.rejects(() => applyVerifiedPurchases(otherUser, access, mapping, [{ ...p, customer_id: otherUser }]), /another account/);
    } finally { await db.delete(accounts).where(eq(accounts.userId, otherUser)); }
  } finally {
    await db.delete(events).where(eq(events.userId, id));
    await db.delete(accounts).where(eq(accounts.userId, id));
    await db.update(configs).set({ data: saved }).where(eq(configs.id, "billing"));
    await pool.end();
  }
});
