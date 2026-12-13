import { clerkClient } from "@clerk/express";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { hasComplimentaryAccess } from "./accountAccess";

export interface AccountAccess {
  complimentaryAccess: boolean;
  subscribed: boolean;
  subscriptionStartedAt?: string;
  billingPeriodStart?: string;
  billingPeriodEnd?: string;
}

export interface VerifiedSubscription {
  gives_access: boolean;
  environment: string;
  store: string;
  status: string;
  entitlements?: { items?: { lookup_key: string }[] };
  starts_at?: number;
  current_period_starts_at?: number;
  current_period_ends_at?: number | null;
}

// Only store-verified, paid access counts. Never trust a client-supplied
// entitlement, email, app-user ID, sandbox flag, or purchase-success boolean.
export function hasPaidSubscription(subscriptions: VerifiedSubscription[]): boolean {
  return subscriptions.some((s) =>
    s.environment === "production" &&
    (s.store === "app_store" || s.store === "play_store") &&
    s.gives_access === true &&
    (s.status === "active" || s.status === "in_grace_period") &&
    s.entitlements?.items?.some((e) => e.lookup_key === "pro"),
  );
}

export async function getSubscriptions(userId: string): Promise<VerifiedSubscription[]> {
  const projectId = process.env.REVENUECAT_PROJECT_ID;
  if (!projectId) throw new Error("Subscription verification unavailable");
  const connectors = new ReplitConnectors();
  const base = `/v2/projects/${encodeURIComponent(projectId)}/customers/${encodeURIComponent(userId)}/subscriptions`;
  const items: VerifiedSubscription[] = [];
  let next: string | null = `${base}?environment=production&limit=100`;
  for (let page = 0; next && page < 20; page++) {
    const path: string = next;
    // Bound latency, including credential/proxy outages. Never fail open.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        connectors.proxy("revenuecat", path, { method: "GET" }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Verification timed out")), 8_000);
        }),
      ]);
      if (response.status === 404 && page === 0) return [];
      if (!response.ok) throw new Error("Subscription verification unavailable");
      const data = await response.json() as {
        items?: VerifiedSubscription[]; next_page?: string | null;
      };
      if (!Array.isArray(data.items)) throw new Error("Invalid subscription response");
      items.push(...data.items);
      next = data.next_page ?? null;
      if (next) {
        const url = new URL(next, "https://api.revenuecat.com");
        if (url.origin !== "https://api.revenuecat.com" || url.pathname !== base) {
          throw new Error("Invalid subscription pagination");
        }
        next = `${url.pathname}${url.search}`;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  if (next) throw new Error("Subscription verification incomplete");
  return items;
}

export async function verifyAccountAccess(userId: string): Promise<AccountAccess> {
  const hash = process.env.OWNER_ACCESS_EMAIL_SHA256;
  if (hash?.trim()) {
    const user = await clerkClient.users.getUser(userId);
    if (hasComplimentaryAccess(user.emailAddresses, hash)) {
      return { complimentaryAccess: true, subscribed: false };
    }
  }
  const subscriptions = await getSubscriptions(userId);
  const paid = subscriptions.filter(s => hasPaidSubscription([s]));
  const start = subscriptions.filter(s => s.environment === "production" &&
    (s.store === "app_store" || s.store === "play_store") &&
    s.entitlements?.items?.some(e => e.lookup_key === "pro"))
    .map(s => s.starts_at).filter((n): n is number => Number.isFinite(n) && n! > 0).sort((a, b) => a - b)[0];
  const current = paid[0];
  return { complimentaryAccess: false, subscribed: paid.length > 0,
    ...(start ? { subscriptionStartedAt: new Date(start).toISOString() } : {}),
    ...(current?.current_period_starts_at ? { billingPeriodStart: new Date(current.current_period_starts_at).toISOString() } : {}),
    ...(current?.current_period_ends_at ? { billingPeriodEnd: new Date(current.current_period_ends_at).toISOString() } : {}),
  };
}
