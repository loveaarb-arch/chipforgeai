import { z } from "zod/v4";

const limit = z.number().int().positive().max(1_000_000_000_000).nullable();
export const policySchema = z.object({
  enabled: z.boolean(),
  outputTokensPerCycle: limit,
  buildsPerMonth: limit,
  buildTimeoutMs: z.literal(300_000),
  storageBytesPerAccount: limit,
  downloadBytesPerCycle: limit,
  monthlyAiBudgetCentsPerUser: limit,
  aiOverageMultiplier: z.literal(2),
  maxOutputTokensPerCall: z.number().int().min(1).max(16_384),
  reviewed: z.boolean(),
  // Store identifier -> exact fulfillment quantity. Never accept mappings from
  // a purchase-success callback; only the verified owner's policy can set them.
  topUps: z.array(z.object({
    productId: z.string().min(1).max(200),
    tokens: z.number().int().min(1).max(100_000),
  })).max(10).refine(items => new Set(items.map(p => p.productId)).size === items.length, "Each store product may only be mapped once."),
  buildTopUps: z.array(z.object({ productId: z.string().min(1).max(200),
    builds: z.number().int().min(1).max(100_000) })).max(10),
  aiTopUps: z.array(z.object({ productId: z.string().min(1).max(200),
    retailCents: z.number().int().min(1).max(100_000) })).max(10),
}).strict().refine(p => {
  const ids = [...p.topUps, ...p.buildTopUps, ...p.aiTopUps].map(x => x.productId);
  return new Set(ids).size === ids.length;
}, "A store product can fund only one kind of balance.");
export type Policy = z.infer<typeof policySchema>;
export const defaultPolicy: Policy = {
  enabled: false, outputTokensPerCycle: 50_000, buildsPerMonth: 10,
  buildTimeoutMs: 300_000, storageBytesPerAccount: 1_000_000_000,
  downloadBytesPerCycle: 100_000_000, monthlyAiBudgetCentsPerUser: 300,
  aiOverageMultiplier: 2, maxOutputTokensPerCall: 9_000, reviewed: false,
  topUps: [{ productId: "chipforge.input_tokens_100", tokens: 100 }],
  buildTopUps: [{ productId: "chipforge.builds_2", builds: 2 }],
  aiTopUps: [{ productId: "chipforge.processing_credit_599", retailCents: 599 }],
};
export const expenseSchema = z.object({
  id: z.string().uuid(), date: z.iso.date(),
  category: z.enum(["membership", "hosting", "database", "storage", "ai", "other", "credit"]),
  cents: z.number().int().nonnegative().max(100_000_000),
  note: z.string().min(1).max(200),
}).strict();
export const scenarioSchema = z.object({
  subscriptionCents: z.number().int().min(0).max(100_000).default(1299),
  applePercent: z.union([z.literal(15), z.literal(30)]).default(30),
  inputPerUserPerMonth: z.number().int().nonnegative().max(10_000_000).default(100_000),
  outputPerUserPerMonth: z.number().int().nonnegative().max(10_000_000).default(100_000),
  inputCentsPerMillion: z.number().int().nonnegative().max(100_000).default(250),
  outputCentsPerMillion: z.number().int().nonnegative().max(100_000).default(1500),
  buildsPerUserPerMonth: z.number().int().nonnegative().max(10_000).default(10),
  secondsPerBuild: z.number().int().nonnegative().max(3600).default(120),
  cpuMillis: z.number().int().nonnegative().max(64_000).default(1000),
  ramMiB: z.number().int().nonnegative().max(131_072).default(2048),
  storageMiBPerUser: z.number().int().nonnegative().max(1_000_000).default(1024),
  transferMiBPerUser: z.number().int().nonnegative().max(1_000_000).default(1024),
  computeCentsPerMillionUnits: z.number().int().nonnegative().default(60),
  storageMilliCentsPerGiB: z.number().int().nonnegative().default(1500),
  transferCentsPerGiB: z.number().int().nonnegative().default(5),
  sharedCents: z.array(z.number().int().nonnegative().max(100_000_000)).length(3).default([2000, 10000, 200000]),
  availableCreditCents: z.number().int().nonnegative().max(100_000_000).default(0),
  cycleMonth: z.number().int().min(1).max(3).default(1),
}).strict();
export type Scenario = z.infer<typeof scenarioSchema>;
export type Expense = z.infer<typeof expenseSchema>;
export interface Settings { policyVersion?: number; policy: Policy; scenario: Scenario; expenses: Expense[];
  fulfillmentDefinitions?: Record<string, { kind: "input" | "build" | "ai"; quantity: number }>;
  suspended?: boolean;
  global?: { month: string; spent: string; reserved: string }; }
export function initialSettings(): Settings {
  return { policyVersion: 4, policy: structuredClone(defaultPolicy), scenario: scenarioSchema.parse({}), expenses: [] };
}
export class BillingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Account {
  anchor: string; cycleStart: string; cycleEnd: string; included: number; paid: number;
  input: number; output: number; reasoning: number; builds: number; runtimeMs: number;
  downloadBytes: number; storedBytes: number; reservedInput: number; reservedOutput: number;
  reservedRuntimeMs: number; reservedStorageBytes: number; reservedDownloadBytes: number;
  allowanceVersion: number; monthStart: string; monthEnd: string;
  paidBuilds: number; aiSpentNanos: string; aiReservedNanos: string;
  aiCreditNanos: string; aiCreditReservedNanos: string; aiChargedNanos: string;
}
// Always calculate from the original anchor, not the previously clamped date:
// Jan 31 -> Apr 30 -> Jul 31. UTC avoids client timezone/DST changes.
export function addMonths(anchor: Date, months: number): Date {
  const result = new Date(anchor);
  result.setUTCDate(1);
  result.setUTCMonth(anchor.getUTCMonth() + months);
  const end = new Date(result);
  end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  result.setUTCDate(Math.min(anchor.getUTCDate(), end.getUTCDate()));
  return result;
}
export function cycleAt(anchorIso: string, now: Date, months = 3) {
  const anchor = new Date(anchorIso);
  if (!Number.isFinite(+anchor) || +anchor > +now) throw new BillingError(503, "Verified allowance start is unavailable.");
  let cycle = Math.max(0, Math.floor(((now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
    now.getUTCMonth() - anchor.getUTCMonth()) / months));
  while (+addMonths(anchor, cycle * months) > +now) cycle--;
  while (+addMonths(anchor, (cycle + 1) * months) <= +now) cycle++;
  return { cycleStart: addMonths(anchor, cycle * months).toISOString(), cycleEnd: addMonths(anchor, (cycle + 1) * months).toISOString() };
}
export function newAccount(anchor: string, now: Date): Account {
  const month = cycleAt(anchor, now, 1);
  return { anchor, ...cycleAt(anchor, now), included: 50_000, paid: 0,
    input: 0, output: 0, reasoning: 0, builds: 0, runtimeMs: 0, downloadBytes: 0,
    storedBytes: 0, reservedInput: 0, reservedOutput: 0, reservedRuntimeMs: 0,
    reservedStorageBytes: 0, reservedDownloadBytes: 0, allowanceVersion: 2,
    monthStart: month.cycleStart, monthEnd: month.cycleEnd, paidBuilds: 0,
    aiSpentNanos: "0", aiReservedNanos: "0", aiCreditNanos: "0",
    aiCreditReservedNanos: "0", aiChargedNanos: "0" };
}
export function refreshMonth(a: Account, now: Date, billingStart?: string, billingEnd?: string) {
  const m = cycleAt(a.anchor, now, 1);
  const verified = billingStart && billingEnd && +new Date(billingStart) <= +now &&
    +new Date(billingEnd) > +now;
  const start = verified ? billingStart : m.cycleStart;
  const end = verified ? billingEnd : m.cycleEnd;
  if (a.monthStart === start) return;
  if (+new Date(start) < +new Date(a.monthEnd)) {
    // A verified-period correction is not another monthly grant. Missing
    // provider dates must never switch back to an anchor and refill usage.
    if (verified && +new Date(start) >= +new Date(a.monthStart)) {
      a.monthStart = start; a.monthEnd = end;
    }
    return;
  }
  if (BigInt(a.aiReservedNanos)) throw new BillingError(409, "Previous monthly AI usage needs reconciliation; its reservation is retained.");
  Object.assign(a, { monthStart: start, monthEnd: end, builds: 0, runtimeMs: 0,
    aiSpentNanos: "0", aiChargedNanos: "0" });
}
/** Upgrade without inventing paid credit or granting a fresh quarterly allowance. */
export function upgradeAccount(a: Account, now: Date) {
  if (a.allowanceVersion === 2) return;
  const m = cycleAt(a.anchor, now, 1);
  Object.assign(a, { allowanceVersion: 2, included: Math.max(0, 50_000 - (100_000 - a.included)),
    monthStart: m.cycleStart, monthEnd: m.cycleEnd, paidBuilds: 0,
    aiSpentNanos: "0", aiReservedNanos: "0", aiCreditNanos: "0",
    aiCreditReservedNanos: "0", aiChargedNanos: "0" });
}
export function overageNanos(spent: bigint, cost: bigint, allowance: bigint) {
  const excess = (v: bigint) => v > allowance ? v - allowance : 0n;
  return (excess(spent + cost) - excess(spent)) * 2n;
}
export function refreshCycle(a: Account, now: Date) {
  const cycle = cycleAt(a.anchor, now);
  if (cycle.cycleStart === a.cycleStart) return;
  // Unresolved calls/builds must be reconciled before resetting counters. Never
  // free an unknown reservation just because a clock boundary passed.
  if (a.reservedInput || a.reservedOutput || a.reservedRuntimeMs) {
    throw new BillingError(409, "Usage from the previous allowance cycle needs reconciliation.");
  }
  Object.assign(a, cycle, { included: 50_000, input: 0, output: 0, reasoning: 0,
    downloadBytes: 0 });
}
export function assertPolicyReady(p: Policy) {
  if (!p.reviewed || [p.outputTokensPerCycle, p.buildsPerMonth,
    p.storageBytesPerAccount, p.downloadBytesPerCycle, p.monthlyAiBudgetCentsPerUser].some(v => v === null)) {
    throw new BillingError(400, "Review the output, monthly builds, storage, downloads, and per-user AI allowance first.");
  }
}
export function int(v: unknown): v is number { return Number.isSafeInteger(v) && Number(v) >= 0; }
// Nanodollars keep fractional cents exact at the current standard token rates.
export function aiNanos(input: number, output: number, cached = 0) {
  return BigInt(input - cached) * 2500n + BigInt(cached) * 250n + BigInt(output) * 15000n;
}
export function money(nanos: bigint): string {
  const sign = nanos < 0n ? "-" : "";
  const cents = ((nanos < 0n ? -nanos : nanos) + 5_000_000n) / 10_000_000n;
  return `${sign}${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
