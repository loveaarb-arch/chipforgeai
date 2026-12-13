import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { db, usageAccountsTable as accounts, usageEventsTable as events, usageSettingsTable as configs } from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";
import { requestLimits } from "../middlewares/requestLimits";
import { aiNanos, assertPolicyReady, BillingError, expenseSchema, money, policySchema, scenarioSchema, type Settings } from "../lib/billing/domain";
import { forecast } from "../lib/billing/finance";
import { catalog, mappedProducts, reconcilePurchases } from "../lib/billing/purchases";
import { owner, settings, settleAi, snapshot } from "../lib/billing/store";
import { processRevenueCatEvent } from "../lib/billing/webhook-event";

const router = Router();
router.post("/billing/revenuecat", (req, res, next) => {
  const expected = process.env.BILLING_WEBHOOK_TOKEN;
  const actual = req.headers.authorization;
  if (!expected || !actual || Buffer.byteLength(actual) !== Buffer.byteLength(`Bearer ${expected}`) ||
    !timingSafeEqual(Buffer.from(actual), Buffer.from(`Bearer ${expected}`))) {
    res.status(401).json({ error: "Webhook authentication required." }); return;
  }
  // This is a machine-to-machine endpoint; it has no Clerk session. Apply its
  // limiter only AFTER authenticating the webhook, on a separate service key.
  req.userId = "__revenuecat_webhook__";
  next();
}, requestLimits(120, 60_000), async (req, res) => {
  res.json(await processRevenueCatEvent(req.body, reconcilePurchases));
});
router.use(requireAuth, requestLimits(60, 60_000));
router.get("/account/usage", async (req, res) => { res.json(await snapshot(req.userId!)); });
router.get("/account/usage/products", async (_req, res) => {
  try { const c = await catalog(); res.json({ ready: c.ready, products: c.products, issues: c.issues }); }
  catch { res.json({ ready: false, products: [], issues: ["The production store catalog could not be verified. Purchases are disabled."] }); }
});
router.post("/account/usage/reconcile", requestLimits(6, 60_000), async (req, res) => {
  res.json(await reconcilePurchases(req.userId!));
});
router.use("/owner/finances", async (req, _res, next) => {
  try { await owner(req.userId!); next(); } catch (error) { next(error); }
});
router.get("/owner/finances", async (_req, res) => {
  const s = await settings();
  const [totals] = await db.select({
    accounts: sql<number>`count(*)::int`,
    storedBytes: sql<number>`coalesce(sum((data->>'storedBytes')::bigint),0)::float8`,
    paidInputTokensRemaining: sql<number>`coalesce(sum(greatest((data->>'paid')::bigint,0)),0)::float8`,
    aiSpent: sql<string>`coalesce(sum((data->>'aiSpentNanos')::numeric) filter (where (data->>'monthEnd')::timestamptz > now() and (data->>'monthStart')::timestamptz <= now()),0)::text`,
    aiReserved: sql<string>`coalesce(sum((data->>'aiReservedNanos')::numeric),0)::text`,
  }).from(accounts);
  // Aggregate in PostgreSQL rather than bringing every user's ledger into a
  // phone response. Only unresolved events are returned, bounded to 100.
  const rows = await db.select({ kind: events.kind, status: events.status,
    input: sql<number>`coalesce(sum((data->>'input')::bigint),0)::float8`,
    output: sql<number>`coalesce(sum((data->>'output')::bigint),0)::float8`,
    reasoning: sql<number>`coalesce(sum((data->>'reasoning')::bigint),0)::float8`,
    cached: sql<number>`coalesce(sum((data->>'cached')::bigint),0)::float8`,
    runtime: sql<number>`coalesce(sum((data->>'runtimeMs')::bigint),0)::float8`,
    nanos: sql<string>`coalesce(sum((data->>'nanos')::numeric),0)::text`,
    bytes: sql<number>`coalesce(sum((data->>'bytes')::bigint),0)::float8`,
    revenue: sql<string>`coalesce(sum((data->'revenue'->>'gross')::numeric),0)::text`,
    count: sql<number>`count(*)::int`,
    tokens: sql<number>`coalesce(sum((data->>'tokens')::bigint),0)::float8`,
  }).from(events).groupBy(events.kind, events.status);
  const observed = { accounts: totals?.accounts ?? 0, input: 0, output: 0, reasoning: 0,
    aiCostUsd: "0.00", builds: 0, runtimeMs: 0, downloadBytes: 0, storedBytes: totals?.storedBytes ?? 0,
    purchaseRevenueUsd: "0.00", paidInputTokensPurchased: 0, paidInputTokensRemaining: totals?.paidInputTokensRemaining ?? 0,
    globalAiSpentUsd: money(BigInt(s.global?.spent ?? "0")), globalAiReservedUsd: money(BigInt(s.global?.reserved ?? "0")),
    globalAiMonth: s.global?.month ?? "Not started",
     aiSpentUsd: money(BigInt(totals?.aiSpent ?? "0")),
     aiReservedUsd: money(BigInt(totals?.aiReserved ?? "0")),
    provenance: "Recorded since metering was introduced; not a Replit invoice or Apple payout." };
  let cost = 0n, revenueCents = 0n;
  for (const row of rows) {
    if (row.kind === "ai" && row.status === "settled" || row.kind === "ai_observation" && row.status === "observed") {
      observed.input += row.input; observed.output += row.output; observed.reasoning += row.reasoning;
      cost += row.kind === "ai" ? BigInt(row.nanos) : aiNanos(row.input, row.output, row.cached);
    }
    if (row.kind === "fpga" && row.status !== "rejected") { observed.builds += row.count; observed.runtimeMs += row.runtime; }
    if (row.kind === "storage_download") observed.downloadBytes += row.bytes;
    if (row.kind === "purchase" && row.status === "credited") {
      revenueCents += BigInt(Math.round(Number(row.revenue) * 100));
      observed.paidInputTokensPurchased += row.tokens;
    }
  }
  observed.aiCostUsd = money(cost); observed.purchaseRevenueUsd = money(revenueCents * 10_000_000n);
  const unresolved = await db.select().from(events).where(inArray(events.status, ["unknown", "reserved", "running"])).orderBy(events.createdAt).limit(100);
  let cat;
  try { const c = await catalog(s); cat = { ready: c.ready, products: c.products, issues: c.issues }; }
  catch { cat = { ready: false, products: [], issues: ["Production catalog verification unavailable."] }; }
  res.json({ settings: s, observed, unresolved, forecasts: forecast(s.scenario, s.policy), catalog: cat,
    notices: [
      "The $12.99 monthly subscription is separate from quarterly 50,000 input and 50,000 output allowances. Builds and the $3 AI-cost allowance reset on each monthly billing date.",
      "U.S. base packs: 100 input tokens USD 5.99; 2 builds USD 1.99; USD 5.99 retail processing credit USD 5.99. Apple sets localized prices worldwide. Processing beyond the monthly allowance consumes credit at twice provider cost. Both input and processing charges apply when both allowances are exhausted.",
      "No app-wide AI cap. Purchased credits never expire. The current payment path requires an Apple-approved purchase, not automatic metered card charges.",
      "Observed AI costs use standard reviewed rates; they are estimates, not provider invoices. Reasoning is included in output, not charged twice.",
      "No verified subscription revenue feed is configured here. Subscription revenue is forecast only; top-up revenue comes from verified purchase records.",
      "Historical monthly-allowance examples are not the current policy. No-purchase forecasts stop input at the remaining included allowance.",
      "Forecasts exclude taxes, refunds not yet reconciled, Apple Developer membership, storage operations, and other applicable fees. No profit guarantee.",
      "Owner-entered expenses and credits are manual records, not automatically fetched invoices. Shared forecasts do not automatically include these records.",
      "App budgets do not cap unrelated Replit account usage, Agent activity, or already-running infrastructure.",
    ] });
});
router.put("/owner/finances/settings", async (req, res) => {
  const body = z.object({ policy: policySchema.optional(), scenario: scenarioSchema.optional() }).strict().parse(req.body);
  const old = await settings();
  if (body.policy?.enabled) {
    assertPolicyReady(body.policy);
    const c = await catalog({ ...old, policy: body.policy });
    if (!c.ready) throw new BillingError(400, c.issues.join(" "));
  }
  await db.transaction(async tx => {
    const [row] = await tx.select().from(configs).where(eq(configs.id, "billing")).for("update");
    const current = row!.data as Settings;
    const definitions = { ...current.fulfillmentDefinitions };
    for (const p of mappedProducts(current)) definitions[p.productId] ??= { kind: p.kind, quantity: p.quantity };
    if (body.policy) {
      for (const p of mappedProducts({ ...current, policy: body.policy })) {
        const previous = definitions[p.productId];
        if (previous && (previous.kind !== p.kind || previous.quantity !== p.quantity)) {
          throw new BillingError(400, "Use a new store product identifier for a different credit type or quantity.");
        }
        definitions[p.productId] = { kind: p.kind, quantity: p.quantity };
      }
      if (body.policy.monthlyAiBudgetCentsPerUser !== current.policy.monthlyAiBudgetCentsPerUser) {
        const [pending] = await tx.select({ id: events.id }).from(events)
          .where(and(eq(events.kind, "ai"), inArray(events.status, ["reserved", "unknown"]))).limit(1);
        if (pending) throw new BillingError(409, "Reconcile pending AI requests before changing the monthly allowance.");
      }
    }
    const next = { ...current, ...body, fulfillmentDefinitions: definitions, ...(body.policy?.enabled ? { suspended: false } : {}) };
    await tx.update(configs).set({ data: next }).where(eq(configs.id, "billing"));
  });
  res.json({ saved: true });
});
router.post("/owner/finances/expenses", async (req, res) => {
  const expense = expenseSchema.parse(req.body);
  await settings();
  await db.transaction(async tx => {
    const [row] = await tx.select().from(configs).where(eq(configs.id, "billing")).for("update");
    const s = row!.data as Settings;
    if (s.expenses.some(e => e.id === expense.id)) return;
    if (s.expenses.length >= 1000) throw new BillingError(400, "Archive expenses before adding more than 1,000 records.");
    s.expenses.push(expense);
    await tx.update(configs).set({ data: s }).where(eq(configs.id, "billing"));
  });
  res.status(201).json({ saved: true });
});
router.delete("/owner/finances/expenses/:expenseId", async (req, res) => {
  const id = z.string().uuid().parse(req.params.expenseId);
  await settings();
  await db.transaction(async tx => {
    const [row] = await tx.select().from(configs).where(eq(configs.id, "billing")).for("update");
    const s = row!.data as Settings;
    s.expenses = s.expenses.filter(e => e.id !== id);
    await tx.update(configs).set({ data: s }).where(eq(configs.id, "billing"));
  });
  res.status(204).end();
});
router.post("/owner/finances/reconcile", async (req, res) => {
  const b = z.object({ eventId: z.string().uuid(), input: z.number().int().nonnegative(),
    output: z.number().int().nonnegative(), reasoning: z.number().int().nonnegative(),
    cached: z.number().int().nonnegative(), evidence: z.string().min(10).max(300) }).strict().parse(req.body);
  const [event] = await db.select().from(events).where(and(eq(events.id, b.eventId), eq(events.kind, "ai"), eq(events.status, "unknown")));
  if (!event) throw new BillingError(404, "Only an uncertain AI request can be reconciled with provider evidence.");
  // Evidence is an owner-entered reference, never a fabricated provider response.
  const status = await settleAi(event.userId, event.id, { prompt_tokens: b.input, completion_tokens: b.output,
    prompt_tokens_details: { cached_tokens: b.cached }, completion_tokens_details: { reasoning_tokens: b.reasoning } });
  if (status !== "settled") throw new BillingError(409, "Evidence did not satisfy the original reservation. The request remains unresolved.");
  await db.insert(events).values({ id: `audit:${event.id}`, userId: req.userId!, kind: "manual_reconciliation",
    status: "owner_entered", data: { eventId: event.id, evidence: b.evidence } }).onConflictDoNothing();
  res.json({ reconciled: true, provenance: "Owner-entered provider evidence; not fetched automatically" });
});
export default router;
