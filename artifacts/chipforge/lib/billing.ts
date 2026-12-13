import { createContext, useContext } from 'react';
import type { BillingDocument, UsageSnapshot } from '@workspace/api-client-react';

/** Provided by (app)/_layout once the Clerk token getter is attached. */
export const BillingAccessContext = createContext<{
  readyUserId: string | null;
  isOwner: boolean;
  isSubscribed: boolean;
}>({ readyUserId: null, isOwner: false, isSubscribed: false });
export const useBillingAccess = () => useContext(BillingAccessContext);

export const USD_CENTS_PER_EXTRA_INPUT_TOKEN = 599 / 100;
export const FINITE_REFRESH = { staleTime: 15_000, refetchInterval: 60_000, retry: 1 } as const;

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

// ---------- Usage ----------
export const USD_CENTS_PER_EXTRA_BUILD = 199 / 2;
export const AI_OVERAGE_MULTIPLIER = 2;
export const AI_WARN_FRACTION = 0.8;
export interface UsagePolicyView {
  includedInput: number; resetMonths: number; usdCentsPerExtraInputToken: number;
  outputTokensPerCycle: number | null; buildsPerMonth: number | null; buildTimeoutMs: number;
  storageBytesPerAccount: number | null; downloadBytesPerCycle: number | null;
  monthlyAiBudgetCentsPerUser: number | null; aiOverageMultiplier: number;
  usdCentsPerExtraBuild: number; maxOutputTokensPerCall: number | null;
}
export function usagePolicy(s: UsageSnapshot | undefined): UsagePolicyView {
  const p = rec(s?.policy);
  return {
    includedInput: num(p.includedInput) ?? 50_000,
    resetMonths: num(p.resetMonths) ?? 3,
    usdCentsPerExtraInputToken: num(p.usdCentsPerExtraInputToken) ?? USD_CENTS_PER_EXTRA_INPUT_TOKEN,
    outputTokensPerCycle: num(p.outputTokensPerCycle),
    buildsPerMonth: num(p.buildsPerMonth),
    buildTimeoutMs: num(p.buildTimeoutMs) ?? 300_000,
    storageBytesPerAccount: num(p.storageBytesPerAccount),
    downloadBytesPerCycle: num(p.downloadBytesPerCycle),
    monthlyAiBudgetCentsPerUser: num(p.monthlyAiBudgetCentsPerUser),
    aiOverageMultiplier: num(p.aiOverageMultiplier) ?? AI_OVERAGE_MULTIPLIER,
    usdCentsPerExtraBuild: num(p.usdCentsPerExtraBuild) ?? USD_CENTS_PER_EXTRA_BUILD,
    maxOutputTokensPerCall: num(p.maxOutputTokensPerCall),
  };
}

/** Exact nanodollar strings (1 USD = 1e9). Invalid -> 0n. */
export function nanos(v: unknown): bigint {
  return typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : 0n;
}
export const NANOS_PER_CENT = 10_000_000n;
/** Rounds half-up to cents and formats as USD x.yy without floating point. */
export function fmtNanosUsd(n: bigint): string {
  const neg = n < 0n; const a = neg ? -n : n;
  const cents = (a + NANOS_PER_CENT / 2n) / NANOS_PER_CENT;
  return `${neg ? '-' : ''}USD ${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}
/** Ratio for meters only (display), never for accounting. */
export const nanosToCentsApprox = (n: bigint) => Number(n / 1_000_000n) / 10;

export type ProductKind = 'input' | 'build' | 'ai';
export const PRODUCT_KINDS: ProductKind[] = ['input', 'build', 'ai'];
export interface ServerProduct { productId: string; kind: ProductKind; quantity: number; usdCents: number }
export interface ProductCatalog { ready: boolean; products: ServerProduct[]; issues: string[] }
/** USD base-pack expectation only; actual checkout uses Apple's localized price. */
export function expectedCents(kind: ProductKind, quantity: number): number {
  return kind === 'input' ? quantity * USD_CENTS_PER_EXTRA_INPUT_TOKEN
    : kind === 'build' ? quantity * USD_CENTS_PER_EXTRA_BUILD : quantity;
}
export function productCatalog(d: BillingDocument | undefined | unknown): ProductCatalog {
  const r = rec(d);
  const products = (Array.isArray(r.products) ? r.products : []).flatMap((x) => {
    const p = rec(x);
    const kind = p.kind === 'input' || p.kind === 'build' || p.kind === 'ai' ? p.kind : null;
    const quantity = num(p.quantity), usdCents = num(p.usdCents), productId = str(p.productId);
    return productId && kind && quantity && quantity > 0 && usdCents !== null && Number.isInteger(quantity) && Number.isInteger(usdCents)
      ? [{ productId, kind: kind as ProductKind, quantity, usdCents }] : [];
  });
  return { ready: r.ready === true, products, issues: strs(r.issues) };
}
export function productLabel(kind: ProductKind, q: number): string {
  return kind === 'input' ? `${fmtInt(q)} input tokens` : kind === 'build' ? `${fmtInt(q)} FPGA build${q === 1 ? '' : 's'}`
    : `${fmtUsdCents(q)} SI processing credit`;
}

// ---------- Owner finances ----------
export type PolicyLimitKey = 'outputTokensPerCycle' | 'buildsPerMonth'
  | 'storageBytesPerAccount' | 'downloadBytesPerCycle' | 'monthlyAiBudgetCentsPerUser';
export interface PolicyView extends Record<PolicyLimitKey, number | null> {
  enabled: boolean; maxOutputTokensPerCall: number; reviewed: boolean;
  buildTimeoutMs: 300000; aiOverageMultiplier: 2;
  topUps: { productId: string; tokens: number }[];
  buildTopUps: { productId: string; builds: number }[];
  aiTopUps: { productId: string; retailCents: number }[];
}
export interface ScenarioView {
  subscriptionCents: number; applePercent: 15 | 30; inputPerUserPerMonth: number;
  outputPerUserPerMonth: number; inputCentsPerMillion: number; outputCentsPerMillion: number;
  buildsPerUserPerMonth: number; secondsPerBuild: number; cpuMillis: number; ramMiB: number;
  storageMiBPerUser: number; transferMiBPerUser: number; computeCentsPerMillionUnits: number;
  storageMilliCentsPerGiB: number; transferCentsPerGiB: number; sharedCents: [number, number, number];
  availableCreditCents: number; cycleMonth: 1 | 2 | 3;
}
export type ExpenseCategory = 'membership' | 'hosting' | 'database' | 'storage' | 'ai' | 'other' | 'credit';
export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['membership', 'hosting', 'database', 'storage', 'ai', 'other', 'credit'];
export interface ExpenseView { id: string; date: string; category: ExpenseCategory; cents: number; note: string }
export interface ForecastRow {
  users: number; scenario: string; cycleMonth: number; inputTokens: number; outputTokens: number;
  paidInputTokens: number; builds: number; revenue: string; apple: string; ai: string;
  fpga: string; replit: string; remaining: string;
}
export interface UnresolvedEvent { id: string; userId: string; kind: string; status: string; data: Record<string, unknown>; createdAt: string }
export interface OwnerFinancesView {
  policy: PolicyView; scenario: ScenarioView; expenses: ExpenseView[];
  observed: Record<string, unknown>; unresolved: UnresolvedEvent[];
  forecasts: ForecastRow[]; catalog: ProductCatalog; notices: string[];
}

const SCENARIO_DEFAULTS: ScenarioView = {
  subscriptionCents: 1299, applePercent: 30, inputPerUserPerMonth: 100_000, outputPerUserPerMonth: 100_000,
  inputCentsPerMillion: 250, outputCentsPerMillion: 1500, buildsPerUserPerMonth: 10, secondsPerBuild: 120,
  cpuMillis: 1000, ramMiB: 2048, storageMiBPerUser: 1024, transferMiBPerUser: 1024,
  computeCentsPerMillionUnits: 60, storageMilliCentsPerGiB: 1500, transferCentsPerGiB: 5,
  sharedCents: [2000, 10000, 200000], availableCreditCents: 0, cycleMonth: 1,
};
export const LIMIT_KEYS: PolicyLimitKey[] = ['outputTokensPerCycle', 'buildsPerMonth',
  'storageBytesPerAccount', 'downloadBytesPerCycle', 'monthlyAiBudgetCentsPerUser'];

export function ownerFinances(d: BillingDocument | undefined): OwnerFinancesView | null {
  const r = rec(d);
  const settings = rec(r.settings);
  if (!d || !r.settings) return null;
  const p = rec(settings.policy), sc = rec(settings.scenario);
  const policy: PolicyView = {
    enabled: p.enabled === true, reviewed: p.reviewed === true,
    maxOutputTokensPerCall: num(p.maxOutputTokensPerCall) ?? 9_000,
    buildTimeoutMs: 300_000, aiOverageMultiplier: 2,
    topUps: (Array.isArray(p.topUps) ? p.topUps : []).map((t) => ({ productId: str(rec(t).productId), tokens: num(rec(t).tokens) ?? 0 })),
    buildTopUps: (Array.isArray(p.buildTopUps) ? p.buildTopUps : []).map((t) => ({ productId: str(rec(t).productId), builds: num(rec(t).builds) ?? 0 })),
    aiTopUps: (Array.isArray(p.aiTopUps) ? p.aiTopUps : []).map((t) => ({ productId: str(rec(t).productId), retailCents: num(rec(t).retailCents) ?? 0 })),
    ...Object.fromEntries(LIMIT_KEYS.map((k) => [k, num(p[k])])) as Record<PolicyLimitKey, number | null>,
  };
  const scenario = { ...SCENARIO_DEFAULTS } as ScenarioView;
  for (const k of Object.keys(SCENARIO_DEFAULTS) as (keyof ScenarioView)[]) {
    if (k === 'sharedCents') {
      const a = Array.isArray(sc.sharedCents) ? sc.sharedCents.map(num) : [];
      if (a.length === 3 && a.every((x) => x !== null)) scenario.sharedCents = a as [number, number, number];
    } else if (num(sc[k]) !== null) (scenario as unknown as Record<string, number>)[k] = sc[k] as number;
  }
  const expenses = (Array.isArray(settings.expenses) ? settings.expenses : []).map((x) => {
    const e = rec(x);
    return { id: str(e.id), date: str(e.date), category: str(e.category, 'other') as ExpenseCategory, cents: num(e.cents) ?? 0, note: str(e.note) };
  });
  const unresolved = (Array.isArray(r.unresolved) ? r.unresolved : []).map((x) => {
    const e = rec(x);
    return { id: str(e.id), userId: str(e.userId), kind: str(e.kind), status: str(e.status), data: rec(e.data), createdAt: str(e.createdAt) };
  });
  const forecasts = (Array.isArray(r.forecasts) ? r.forecasts : []).map((x) => {
    const f = rec(x);
    return {
      users: num(f.users) ?? 0, scenario: str(f.scenario), cycleMonth: num(f.cycleMonth) ?? 1,
      inputTokens: num(f.inputTokens) ?? 0, outputTokens: num(f.outputTokens) ?? 0,
      paidInputTokens: num(f.paidInputTokens) ?? 0, builds: num(f.builds) ?? 0,
      revenue: str(f.revenue, '0.00'), apple: str(f.apple, '0.00'), ai: str(f.ai, '0.00'),
      fpga: str(f.fpga, '0.00'), replit: str(f.replit, '0.00'), remaining: str(f.remaining, '0.00'),
    };
  });
  return { policy, scenario, expenses, observed: rec(r.observed), unresolved, forecasts,
    catalog: productCatalog(r.catalog), notices: strs(r.notices) };
}

// ---------- Formatting ----------
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
export const fmtUsdCents = (c: number) => `USD ${(c / 100).toFixed(2)}`;
export function fmtBytes(b: number | null | undefined) {
  if (b === null || b === undefined) return '—';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; let i = 0; let v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`;
}
export const fmtMs = (ms: number | null | undefined) => (ms === null || ms === undefined ? '—' : `${(ms / 60_000).toFixed(1)} min`);
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(+d) ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
};
export function errorMessage(e: unknown, fallback: string): string {
  const r = rec(e);
  const data = rec(r.data);
  return str(data.error) || str(r.message) || fallback;
}
/** Parses a non-negative integer field; '' -> null. Returns undefined when invalid. */
export function parseIntField(text: string): number | null | undefined {
  const t = text.trim().replace(/,/g, '');
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : undefined;
}
