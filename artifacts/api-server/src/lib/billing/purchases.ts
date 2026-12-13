import { ReplitConnectors } from "@replit/connectors-sdk";
import { eq } from "drizzle-orm";
import { usageEventsTable as events } from "@workspace/db";
import { BillingError, int, type Settings } from "./domain";
import { mutate, settings } from "./store";
import { verifyAccountAccess, type AccountAccess } from "../paidAccess";
import { approvedPack } from "./approved-packs";

interface Product { id: string; app_id: string; store_identifier: string; state: string; type: string;
  one_time?: { is_consumable?: boolean }; indicative_price?: { currency: string; amount_micros: number }; }
interface App { id: string; type: string; }
export interface Purchase {
  id: string; customer_id: string; original_customer_id: string; product_id: string;
  quantity: number; status: string; environment: string; store: string;
  store_purchase_identifier: string; ownership: string;
  revenue_in_usd?: { currency: string; gross: number; commission?: number; tax: number; proceeds: number };
}
export type CreditKind = "input" | "build" | "ai";
export function mappedProducts(s: Settings) {
  return [
    ...s.policy.topUps.map(p => ({ productId: p.productId, kind: "input" as const, quantity: p.tokens, usdCents: p.tokens * 599 / 100 })),
    ...s.policy.buildTopUps.map(p => ({ productId: p.productId, kind: "build" as const, quantity: p.builds, usdCents: p.builds * 199 / 2 })),
    ...s.policy.aiTopUps.map(p => ({ productId: p.productId, kind: "ai" as const, quantity: p.retailCents, usdCents: p.retailCents })),
  ];
}
function projectPath() {
  const id = process.env.REVENUECAT_PROJECT_ID;
  if (!id) throw new BillingError(503, "RevenueCat project configuration is unavailable.");
  return `/v2/projects/${encodeURIComponent(id)}`;
}
export async function rcList<T>(base: string, first = "?limit=100"): Promise<T[]> {
  const connector = new ReplitConnectors();
  let path: string | null = base + first;
  const items: T[] = [];
  for (let page = 0; path && page < 100; page++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        connector.proxy("revenuecat", path, { method: "GET" }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new BillingError(503, "Purchase verification timed out.")), 8000); }),
      ]);
      if (response.status === 404 && base.includes("/customers/") && page === 0) return [];
      if (!response.ok) throw new BillingError(503, "The verified store catalog or purchase history is unavailable.");
      const data = await response.json() as { items?: T[]; next_page?: string | null };
      if (!Array.isArray(data.items)) throw new BillingError(503, "Invalid store verification response.");
      items.push(...data.items);
      path = data.next_page ?? null;
      if (path) {
        const url = new URL(path, "https://api.revenuecat.com");
        if (url.origin !== "https://api.revenuecat.com" || url.pathname !== base) throw new BillingError(503, "Invalid purchase pagination.");
        path = url.pathname + url.search;
      }
    } finally { if (timer) clearTimeout(timer); }
  }
  if (path) throw new BillingError(503, "Store verification pagination is incomplete.");
  return items;
}
export async function catalog(s?: Settings) {
  const config = s ?? await settings();
  const issues: string[] = [];
  const products: { productId: string; kind: CreditKind; quantity: number; usdCents: number; tokens?: number }[] = [];
  const mappings = mappedProducts(config);
  for (const kind of ["input", "build", "ai"] as const) {
    if (!mappings.some(m => m.kind === kind)) issues.push(`No production ${kind} consumable products have been mapped. No store products or prices were changed automatically.`);
  }
  const [all, apps] = await Promise.all([rcList<Product>(`${projectPath()}/products`), rcList<App>(`${projectPath()}/apps`)]);
  // This RevenueCat project contains other products too. Only the app holding
  // Chip Forge's existing subscription identifiers may supply its token packs.
  const chipForgeApps = new Set(all.filter(p => p.type === "subscription" &&
    (p.store_identifier === "chipforge_pro_monthly" || p.store_identifier === "com.chipforge.pro.monthly"))
    .map(p => p.app_id));
  const internal: { product: Product; kind: CreditKind; quantity: number }[] = [];
  for (const mapping of mappings) {
    if (!approvedPack(mapping.productId, mapping.kind, mapping.quantity)) {
      issues.push(`Product ${mapping.productId} does not match an approved credit type and quantity.`);
      continue;
    }
    const matches = all.filter(p => chipForgeApps.has(p.app_id) && p.store_identifier === mapping.productId && p.state === "active" &&
      apps.some(a => a.id === p.app_id && a.type === "app_store") &&
      (p.type === "consumable" || (p.type === "one_time" && p.one_time?.is_consumable === true)));
    // Indicative prices can be absent or describe a different storefront,
    // including a different USD price. They are not authoritative local quotes.
    // StoreKit supplies the local price; verified Apple SKU identity determines
    // the immutable credit quantity. Never derive credit from currency or price.
    if (matches.length !== 1) {
      issues.push(`Product ${mapping.productId} needs one verified active Apple consumable in this app. Approved U.S. base price: USD ${(mapping.usdCents / 100).toFixed(2)}; localized prices come from Apple.`);
      continue;
    }
    const product = matches[0]!;
    products.push({ ...mapping, ...(mapping.kind === "input" ? { tokens: mapping.quantity } : {}) });
    internal.push({ product, kind: mapping.kind, quantity: mapping.quantity });
  }
  if (!process.env.BILLING_WEBHOOK_TOKEN) issues.push("Authenticated RevenueCat refund/event webhook is not configured. New paid usage remains disabled.");
  if (!process.env.BILLING_STORE_VERIFIED_AT) issues.push("Production consumable availability and webhook delivery have not been verified. Complete the activation checklist first.");
  return { ready: issues.length === 0 && products.length > 0, products, issues, internal };
}
export function fulfillable(p: Purchase, userId: string): boolean {
  return p.environment === "production" && p.store === "app_store" &&
    p.ownership === "purchased" && p.customer_id === userId &&
    typeof p.store_purchase_identifier === "string" && p.store_purchase_identifier.length > 0 &&
    int(p.quantity) && p.quantity > 0 && p.quantity <= 100 &&
    (p.status === "owned" || p.status === "refunded");
}
export async function reconcilePurchases(userId: string) {
  const access = await verifyAccountAccess(userId);
  const s = await settings();
  // An empty mapping isn't a purchase failure; it is an unconfigured feature.
  if (!mappedProducts(s).length) return { reconciled: 0 };
  const [cat, purchases] = await Promise.all([catalog(s), rcList<Purchase>(
    `${projectPath()}/customers/${encodeURIComponent(userId)}/purchases`, "?environment=production&limit=100")]);
  return applyVerifiedPurchases(userId, access, cat.internal, purchases);
}
// Internal service boundary: callers must supply re-fetched RevenueCat records,
// never a mobile purchase callback or a webhook's unverified transaction body.
export async function applyVerifiedPurchases(userId: string, access: AccountAccess,
  mappings: ({ product: { id: string }; tokens: number } | { product: { id: string }; kind: CreditKind; quantity: number })[], purchases: Purchase[]) {
  return mutate(userId, access, async ({ tx, a }) => {
    let count = 0;
    for (const purchase of purchases) {
      if (!fulfillable(purchase, userId)) continue;
      const key = `apple:${purchase.store_purchase_identifier}`;
      const [existing] = await tx.select().from(events).where(eq(events.id, key)).for("update");
      if (existing && existing.userId !== userId) throw new BillingError(409, "This purchase is already attached to another account. No transfer was made.");
      // Existing fulfillment persists even if the owner changes the catalog.
       const previous = existing?.data as { tokens?: number; kind?: CreditKind; quantity?: number } | undefined;
      const match = mappings.find(m => m.product.id === purchase.product_id);
       const kind = previous?.kind ?? (match && "kind" in match ? match.kind : "input");
       const quantity = previous?.quantity ?? previous?.tokens ??
         (match ? ("quantity" in match ? match.quantity : match.tokens) * purchase.quantity : 0);
       if (!quantity) continue;
       const tokens = kind === "input" ? quantity : 0;
       const credit = (sign: 1 | -1) => {
         if (kind === "input") a.paid += sign * quantity;
         if (kind === "build") a.paidBuilds += sign * quantity;
         if (kind === "ai") a.aiCreditNanos = String(BigInt(a.aiCreditNanos) + BigInt(sign * quantity) * 10_000_000n);
       };
      if (purchase.status === "refunded") {
        if (existing?.status === "refunded") continue;
         if (existing?.status === "credited") credit(-1);
        // Record refund-first events as tombstones: a delayed owned event cannot
        // grant this transaction later, and negative balances are never erased.
        await tx.insert(events).values({ id: key, userId, kind: "purchase", status: "refunded",
           data: { tokens, kind, quantity, purchaseId: purchase.id, revenue: purchase.revenue_in_usd ?? null } })
          .onConflictDoUpdate({ target: events.id, set: { status: "refunded" } });
        count++;
      } else if (!existing) {
         credit(1);
        await tx.insert(events).values({ id: key, userId, kind: "purchase", status: "credited",
           data: { tokens, kind, quantity, purchaseId: purchase.id, revenue: purchase.revenue_in_usd ?? null } });
        count++;
      }
    }
    return { reconciled: count };
  });
}
