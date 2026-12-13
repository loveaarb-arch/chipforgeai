import { randomUUID } from "node:crypto";
import { db, usageAccountsTable as accounts, usageEventsTable as events, usageSettingsTable as configs } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import { verifyAccountAccess, type AccountAccess } from "../paidAccess";
import { aiNanos, BillingError, defaultPolicy, initialSettings, int, newAccount, refreshCycle,
  refreshMonth, upgradeAccount, overageNanos, money,
  type Account, type Settings } from "./domain";

export async function settings(): Promise<Settings> {
  await db.insert(configs).values({ id: "billing", data: initialSettings() }).onConflictDoNothing();
  return db.transaction(async tx => {
    const [row] = await tx.select().from(configs).where(eq(configs.id, "billing")).for("update");
    const s = structuredClone(row!.data) as Settings;
    if (s.policyVersion === 3) {
      // Raise the per-request output ceiling from 500 to the owner-approved 9,000
      // tokens while preserving all other stored policy fields.
      s.policy.maxOutputTokensPerCall = defaultPolicy.maxOutputTokensPerCall;
      s.policyVersion = 4;
      await tx.update(configs).set({ data: s }).where(eq(configs.id, "billing"));
    } else if (s.policyVersion !== 4) {
      // The agreed policy is not activation consent. Preserve receipts, scenarios,
      // manual expenses, and pending global reservations for legacy settlement.
      const old = s.policy;
      const definitions = { ...s.fulfillmentDefinitions };
      for (const [rows, kind, field] of [
        [old.topUps ?? [], "input", "tokens"],
        [old.buildTopUps ?? [], "build", "builds"],
        [old.aiTopUps ?? [], "ai", "retailCents"],
      ] as const) {
        for (const row of rows) {
          const quantity = (row as unknown as Record<string, number>)[field]!;
          definitions[row.productId] ??= { kind, quantity };
        }
      }
      // Fulfilled balances/events are untouched. Remember old definitions so a
      // later settings edit cannot silently reuse an identifier for new credit.
      for (const row of defaultPolicy.topUps) {
        const previous = definitions[row.productId];
        if (previous && (previous.kind !== "input" || previous.quantity !== row.tokens)) {
          throw new BillingError(409, "An approved token product conflicts with its previous fulfillment definition.");
        }
      }
      for (const [id, kind, quantity] of [
        ["chipforge.builds_2", "build", 2], ["chipforge.processing_credit_599", "ai", 599],
      ] as const) {
        const previous = definitions[id];
        if (previous && (previous.kind !== kind || previous.quantity !== quantity)) {
          throw new BillingError(409, "An approved product conflicts with its previous fulfillment definition.");
        }
      }
      s.fulfillmentDefinitions = definitions;
      s.policy = structuredClone(defaultPolicy);
      s.policyVersion = 4;
      await tx.update(configs).set({ data: s }).where(eq(configs.id, "billing"));
    }
    return s;
  });
}
export async function owner(userId: string) {
  const access = await verifyAccountAccess(userId);
  if (!access.complimentaryAccess) throw new BillingError(403, "Owner access required.");
  return access;
}
// Consistent lock order: singleton/global budget -> account -> events. This
// serializes financial mutations across replicas, not merely across JS promises.
export async function mutate<T>(userId: string, access: AccountAccess, fn: (
  ctx: { tx: Parameters<Parameters<typeof db.transaction>[0]>[0]; s: Settings; a: Account },
) => Promise<T>, now = new Date()): Promise<T> {
  await settings();
  return db.transaction(async tx => {
    const [config] = await tx.select().from(configs).where(eq(configs.id, "billing")).for("update");
    const s = structuredClone(config!.data) as Settings;
    const [row] = await tx.select().from(accounts).where(eq(accounts.userId, userId)).for("update");
    const anchor = access.subscriptionStartedAt;
    if (!row && !anchor && !access.complimentaryAccess) {
      throw new BillingError(503, "A verified original subscription date is required. No allowance has been granted.");
    }
    const a = row ? structuredClone(row.data) as Account : newAccount(anchor ?? now.toISOString(), now);
    upgradeAccount(a, now);
    // Anchor is persisted once; later subscription IDs, restores and reactivation
    // never restart the three-month clock. Inactive users retain their balances.
    if (access.subscribed || access.complimentaryAccess) {
      refreshCycle(a, now);
      refreshMonth(a, now, access.billingPeriodStart, access.billingPeriodEnd);
    }
    const result = await fn({ tx, s, a });
    await tx.insert(accounts).values({ userId, data: a }).onConflictDoUpdate({ target: accounts.userId, set: { data: a } });
    await tx.update(configs).set({ data: s }).where(eq(configs.id, "billing"));
    return result;
  });
}
export async function snapshot(userId: string) {
  await reconcileInterruptedBuilds(userId);
  const access = await verifyAccountAccess(userId);
  const config = await settings();
  if (!access.subscribed && !access.complimentaryAccess) {
    const [existing] = await db.select().from(accounts).where(eq(accounts.userId, userId));
    const account = existing ? structuredClone(existing.data) as Account : null;
    if (account) upgradeAccount(account, new Date());
    return { enabled: config.policy.enabled, access, account,
      policy: publicPolicy(config), warnings: ["An active subscription is required to use tokens. Paid tokens remain in your account."] };
  }
  return mutate(userId, access, async ({ s, a }) => ({
    enabled: s.policy.enabled, access, account: a, policy: publicPolicy(s),
    warnings: [!s.policy.enabled ? "New usage billing is not active. Displayed metering is not a historical usage total." : "",
      a.included <= 10_000 ? "Your included input allowance is running low." : "",
      BigInt(a.aiSpentNanos) + BigInt(a.aiReservedNanos) >= BigInt(s.policy.monthlyAiBudgetCentsPerUser ?? 0) * 8_000_000n
        ? "Your included monthly AI allowance is nearly used or exhausted. Extra processing requires purchased AI credit at $2 per $1 of AI cost, in addition to any purchased input tokens. No automatic charges." : "",
      a.paidBuilds < 0 || BigInt(a.aiCreditNanos) < 0n ? "A refunded purchase left an extra-credit deficit. Paid excess usage is paused until funded." : "",
      a.reservedInput || a.reservedOutput ? "A request is pending or needs reconciliation; its reservation is retained." : "",
      a.paid < 0 ? "A refunded purchase left a token deficit. New paid usage is paused." : "",
      s.suspended ? "SI requests are paused pending an owner accounting review." : ""].filter(Boolean),
  }));
}
function publicPolicy(s: Settings) {
  return { includedInput: 50_000, resetMonths: 3, usdCentsPerExtraInputToken: 599 / 100,
    outputTokensPerCycle: s.policy.outputTokensPerCycle, buildsPerMonth: s.policy.buildsPerMonth,
    buildTimeoutMs: s.policy.buildTimeoutMs, usdCentsPerExtraBuild: 199 / 2,
    monthlyAiBudgetCentsPerUser: s.policy.monthlyAiBudgetCentsPerUser,
    aiOverageMultiplier: s.policy.aiOverageMultiplier, maxOutputTokensPerCall: s.policy.maxOutputTokensPerCall,
    storageBytesPerAccount: s.policy.storageBytesPerAccount, downloadBytesPerCycle: s.policy.downloadBytesPerCycle,
    topUps: s.policy.topUps, buildTopUps: s.policy.buildTopUps, aiTopUps: s.policy.aiTopUps };
}
export async function reserveAi(userId: string, input: number, output: number, verifiedAccess?: AccountAccess) {
  const access = verifiedAccess ?? await verifyAccountAccess(userId);
  if (!access.subscribed && !access.complimentaryAccess) throw new BillingError(402, "An active subscription is required.");
  const id = randomUUID();
  return mutate(userId, access, async ({ tx, s, a }) => {
    if (!s.policy.enabled) throw new BillingError(409, "Usage billing changed. Please retry.");
    if (!int(input) || !int(output) || output > s.policy.maxOutputTokensPerCall) {
      throw new BillingError(400, "Invalid usage reservation or output exceeds the per-request maximum.");
    }
    if (!access.complimentaryAccess && (a.paid < 0 || input > a.included + a.paid - a.reservedInput)) {
      throw new BillingError(402, `This request needs up to ${input.toLocaleString()} input tokens including context. Reduce its size or purchase more tokens. No request has been sent.`);
    }
    if (!access.complimentaryAccess && a.output + a.reservedOutput + output > (s.policy.outputTokensPerCycle ?? 0)) {
      throw new BillingError(429, "The output budget for this allowance cycle has been reached.");
    }
    const month = new Date().toISOString().slice(0, 7);
    const global = s.global ?? { month, spent: "0", reserved: "0" };
    if (global.month !== month) { global.month = month; global.spent = "0"; }
    const nanos = aiNanos(input, output);
    const retail = access.complimentaryAccess ? 0n : overageNanos(
      BigInt(a.aiSpentNanos) + BigInt(a.aiReservedNanos), nanos,
      BigInt(s.policy.monthlyAiBudgetCentsPerUser ?? 0) * 10_000_000n);
    if (retail > 0n && BigInt(a.aiCreditNanos) - BigInt(a.aiCreditReservedNanos) < retail) {
      throw new BillingError(402, `Your included monthly AI allowance is used or reserved. This request needs up to $${money(retail)} of verified AI credit at $2 per $1 of processing cost, in addition to any input token charges. Purchase AI credit or wait for renewal. No request was sent and no automatic charge was made.`);
    }
    global.reserved = String(BigInt(global.reserved) + nanos); s.global = global;
    a.aiReservedNanos = String(BigInt(a.aiReservedNanos) + nanos);
    a.aiCreditReservedNanos = String(BigInt(a.aiCreditReservedNanos) + retail);
    a.reservedInput += input; a.reservedOutput += output;
    await tx.insert(events).values({ id, userId, kind: "ai", status: "reserved",
      data: { input, output, nanos: String(nanos), retailReserved: String(retail),
        aiAllowanceNanos: String(BigInt(s.policy.monthlyAiBudgetCentsPerUser ?? 0) * 10_000_000n),
        monthlyPeriod: a.monthStart, cycle: a.cycleStart, month, complimentary: access.complimentaryAccess } });
    return id;
  });
}
export async function settleAi(userId: string, id: string, usage: {
  prompt_tokens?: number; completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
} | null | undefined, providerId?: string) {
  // No automatic retries and no optimistic reservation release when a provider
  // may have accepted the request. Missing usage is visible for reconciliation.
  const access = { subscribed: false, complimentaryAccess: false };
  return mutate(userId, access, async ({ tx, s, a }) => {
    const [event] = await tx.select().from(events).where(eq(events.id, id)).for("update");
    if (!event || event.userId !== userId) return "unknown" as const;
    if (event.status === "settled") return "settled" as const;
    const r = event.data as { input: number; output: number; nanos: string; month: string; complimentary: boolean;
      retailReserved?: string; monthlyPeriod?: string; aiAllowanceNanos?: string };
    const input = usage?.prompt_tokens, output = usage?.completion_tokens;
    const reasoning = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    if (!int(input) || !int(output) || !int(reasoning) || !int(cached) || cached > input || reasoning > output) {
      await tx.update(events).set({ status: "unknown", data: { ...r, providerId: providerId ?? null, reason: "Provider usage unavailable; reservation retained" } }).where(eq(events.id, id));
      return "unknown" as const;
    }
    if (input > r.input || output > r.output) {
      // A violated bound is a billing incident, not permission to create debt.
      s.policy.enabled = false; s.suspended = true;
      await tx.update(events).set({ status: "unknown", data: { ...r, observedInput: input, observedOutput: output,
        providerId: providerId ?? null, reason: "Provider usage exceeded reservation; billing disabled for review" } }).where(eq(events.id, id));
      return "unknown" as const;
    }
    a.reservedInput -= r.input; a.reservedOutput -= r.output;
    if (!r.complimentary) {
      const included = Math.min(a.included, input);
      a.included -= included; a.paid -= input - included;
    }
    a.input += input; a.output += output; a.reasoning += reasoning;
    const cost = aiNanos(input, output, cached);
    // Legacy reservations lack a monthly period. They remain payable to the
    // provider but cannot retroactively create newly introduced customer fees.
    let retail = 0n;
    if (r.monthlyPeriod) {
      retail = r.complimentary ? 0n : overageNanos(BigInt(a.aiSpentNanos), cost, BigInt(r.aiAllowanceNanos!));
      if (retail > BigInt(a.aiCreditReservedNanos)) {
        throw new BillingError(409, "AI credit accounting needs reconciliation; no unapproved debit was made.");
      }
      a.aiReservedNanos = String(BigInt(a.aiReservedNanos) - BigInt(r.nanos));
      // Reserve against the aggregate, not a particular completion order:
      // requests may finish out of order and release unused included allowance.
      a.aiCreditReservedNanos = String(r.complimentary ? 0n : overageNanos(
        BigInt(a.aiSpentNanos) + cost, BigInt(a.aiReservedNanos), BigInt(r.aiAllowanceNanos!)));
      a.aiCreditNanos = String(BigInt(a.aiCreditNanos) - retail);
      a.aiChargedNanos = String(BigInt(a.aiChargedNanos) + retail);
      a.aiSpentNanos = String(BigInt(a.aiSpentNanos) + cost);
    }
    if (s.global) {
      s.global.reserved = String(BigInt(s.global.reserved) - BigInt(r.nanos));
      // Late settlements count against the current control budget conservatively.
      s.global.spent = String(BigInt(s.global.spent) + cost);
    }
    await tx.update(events).set({ status: "settled", data: { ...r, input, output, reasoning, cached,
      nanos: String(cost), retailNanos: String(retail), providerId: providerId ?? null } }).where(eq(events.id, id));
    return "settled" as const;
  });
}
export async function recordUnmetered(userId: string, usage: Parameters<typeof settleAi>[2], providerId?: string) {
  // Before activation, observe usage without decrementing customer balances or
  // pretending the proposed pricing is already in effect.
  const input = usage?.prompt_tokens, output = usage?.completion_tokens;
  const reasoning = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const known = int(input) && int(output) && int(reasoning) && int(cached) && cached <= input && reasoning <= output;
  const access = await verifyAccountAccess(userId);
  await mutate(userId, access, async ({ tx, a }) => {
    if (known) {
      a.input += input; a.output += output; a.reasoning += reasoning;
      a.aiSpentNanos = String(BigInt(a.aiSpentNanos) + aiNanos(input, output, cached));
    }
    await tx.insert(events).values({ id: randomUUID(), userId, kind: "ai_observation",
      status: known ? "observed" : "unknown",
      data: { input: input ?? null, output: output ?? null, reasoning, cached, providerId: providerId ?? null } });
  });
}
export async function recordBuildStart(userId: string, buildId: string, verifiedAccess?: AccountAccess) {
  const access = verifiedAccess ?? await verifyAccountAccess(userId);
  return mutate(userId, access, async ({ tx, s, a }) => {
    const [existing] = await tx.select().from(events).where(eq(events.id, buildId)).for("update");
    if (existing) {
      if (existing.userId !== userId) throw new BillingError(409, "Build belongs to another account.");
      return;
    }
    if (!access.subscribed && !access.complimentaryAccess) throw new BillingError(402, "An active subscription is required.");
    const paid = s.policy.enabled && !access.complimentaryAccess && a.builds >= (s.policy.buildsPerMonth ?? 0);
    if (paid && a.paidBuilds < 1) throw new BillingError(402, "Your 10 included monthly builds are used. Purchase a 2-build pack at your localized App Store price (USD 1.99 U.S. base), or wait until renewal. No automatic charge.");
    if (paid) a.paidBuilds--;
    else a.builds++;
    a.reservedRuntimeMs += 360_000;
    await tx.insert(events).values({ id: buildId, userId, kind: "fpga", status: "running",
      data: { startedAt: Date.now(), reservedRuntimeMs: 360_000, paid, monthlyPeriod: a.monthStart,
        monitoring: !s.policy.enabled } });
  });
}
export async function reconcileInterruptedBuilds(userId: string) {
  const cutoff = Date.now() - 10 * 60_000;
  const rows = await db.select().from(events).where(and(eq(events.userId, userId),
    eq(events.kind, "fpga"), eq(events.status, "running"), lt(events.createdAt, new Date(cutoff))));
  for (const e of rows) {
    if (e.kind !== "fpga" || e.status !== "running" || +e.createdAt > cutoff) continue;
    // Every process is killed under a five-minute pipeline deadline. Reserve a
    // conservative full six-minute lifetime for an interrupted build, never zero.
    await recordBuildFinish(userId, e.id, { status: "interrupted", runtimeMs: 360_000, stages: [] });
  }
}
export async function recordBuildFinish(userId: string, buildId: string, details: {
  status: string; runtimeMs: number; stages: { name: string; durationMs?: number }[];
}) {
  return mutate(userId, { subscribed: false, complimentaryAccess: false }, async ({ tx, a }) => {
    const [event] = await tx.select().from(events).where(eq(events.id, buildId)).for("update");
    if (!event || event.userId !== userId || event.status !== "running") return;
    a.reservedRuntimeMs -= 360_000;
    const funding = event.data as { paid?: boolean; monthlyPeriod?: string };
    if (details.status === "rejected") {
      if (funding.paid) a.paidBuilds++;
      else if (!funding.monthlyPeriod || funding.monthlyPeriod === a.monthStart) a.builds = Math.max(0, a.builds - 1);
    }
    if (!funding.monthlyPeriod || funding.monthlyPeriod === a.monthStart) a.runtimeMs += details.runtimeMs;
    await tx.update(events).set({ status: details.status, data: { ...details,
      ...funding, stages: details.stages.map(s => ({ name: s.name, durationMs: s.durationMs ?? 0 })),
      chargeBasis: "Observed wall/stage runtime, not measured billable CPU/RAM" } }).where(eq(events.id, buildId));
  });
}
export async function storageMutation(userId: string, bytes: number, action: "reserve" | "commit" | "release" | "delete" | "download", artifactId?: string) {
  if (!int(bytes)) throw new BillingError(400, "Invalid byte count.");
  return mutate(userId, { subscribed: false, complimentaryAccess: false }, async ({ tx, s, a }) => {
    const eventId = artifactId ? `artifact:${artifactId}` : randomUUID();
    const [previous] = artifactId ? await tx.select().from(events).where(eq(events.id, eventId)).for("update") : [];
    if (previous && previous.userId !== userId) throw new BillingError(409, "Artifact accounting belongs to another account.");
    if (previous && (action === "reserve" || action === "commit" && previous.status === "committed" ||
      action === "delete" && previous.status === "deleted")) return;
    if (action === "reserve") {
      if (s.policy.enabled && a.storedBytes + a.reservedStorageBytes + bytes > (s.policy.storageBytesPerAccount ?? 0)) {
        throw new BillingError(429, "The private artifact storage allowance is exhausted.");
      }
      a.reservedStorageBytes += bytes;
    } else if (action === "commit") {
      if (artifactId && (!previous || previous.status !== "reserved" ||
        (previous.data as { bytes: number }).bytes !== bytes)) throw new BillingError(409, "A matching storage reservation is required.");
      a.reservedStorageBytes -= bytes; a.storedBytes += bytes;
    }
    else if (action === "release") a.reservedStorageBytes -= bytes;
    else if (action === "delete") {
      if (previous?.status === "reserved") a.reservedStorageBytes = Math.max(0, a.reservedStorageBytes - bytes);
      else a.storedBytes = Math.max(0, a.storedBytes - bytes);
    }
    else {
      if (s.policy.enabled && a.downloadBytes + bytes > (s.policy.downloadBytesPerCycle ?? 0)) {
        throw new BillingError(429, "The private artifact download allowance is exhausted.");
      }
      a.downloadBytes += bytes;
    }
    const status = artifactId ? (action === "reserve" ? "reserved" : action === "commit" ? "committed" : action === "delete" ? "deleted" : "recorded") : "recorded";
    await tx.insert(events).values({ id: eventId, userId, kind: artifactId ? "artifact_storage" : `storage_${action}`,
      status, data: { bytes, provenance: "Encrypted object byte count; no content recorded" } })
      .onConflictDoUpdate({ target: events.id, set: { status, data: { bytes } } });
  });
}
