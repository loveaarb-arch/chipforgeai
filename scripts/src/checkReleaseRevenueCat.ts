import { readFileSync } from "node:fs";
import {
  listApps, listOfferings, listPackages, listEntitlements,
  getProductsFromPackage, getProductsFromEntitlement,
} from "@replit/revenuecat-sdk";
import { getUncachableRevenueCatClient } from "./revenueCatClient";

// Read-only release check. Never creates products, customers, or transactions.
async function main() {
  const projectId = process.env.REVENUECAT_PROJECT_ID;
  if (!projectId) throw new Error("REVENUECAT_PROJECT_ID is missing.");
  const { expo } = JSON.parse(readFileSync(
    new URL("../../artifacts/chipforge/app.json", import.meta.url), "utf8",
  ));
  const client = await getUncachableRevenueCatClient();
  const path = { project_id: projectId };
  const query = { limit: 100 };
  function checked<T>(result: {
    data?: { items: T[]; next_page?: string | null };
    error?: unknown; response?: Response;
  }, label: string): T[] {
    if (result.error || !result.data) {
      throw new Error(`${label} failed (HTTP ${result.response?.status ?? "unavailable"}). No response values were logged.`);
    }
    if (result.data.next_page) throw new Error(`${label} needs pagination; this check is incomplete.`);
    return result.data.items;
  }
  const [appsResult, offeringsResult, entitlementsResult] = await Promise.all([
    listApps({ client, path, query }),
    listOfferings({ client, path, query }),
    listEntitlements({ client, path, query }),
  ]);
  const apps = checked(appsResult, "RevenueCat apps");
  const offerings = checked(offeringsResult, "RevenueCat offerings");
  const entitlements = checked(entitlementsResult, "RevenueCat entitlements");
  const app = apps.find(a => a.type === "app_store" &&
    a.app_store.bundle_id === expo.ios.bundleIdentifier);
  if (!app || app.type !== "app_store") throw new Error("No RevenueCat iOS app matches this app's bundle identifier.");
  const offering = offerings.find(o => o.is_current && o.state === "active");
  if (!offering) throw new Error("No active current RevenueCat offering.");
  const entitlement = entitlements.find(e => e.lookup_key === "pro");
  if (!entitlement) throw new Error("The app's pro entitlement is missing.");
  const [packagesResult, productsResult] = await Promise.all([
    listPackages({ client, path: { ...path, offering_id: offering.id }, query }),
    getProductsFromEntitlement({ client, path: { ...path, entitlement_id: entitlement.id }, query }),
  ]);
  const packages = checked(packagesResult, "Current offering packages");
  const entitlementProducts = checked(productsResult, "Entitlement products");
  const results = await Promise.all(packages.map(async pkg => {
    const associations = checked(await getProductsFromPackage({
      client, path: { ...path, package_id: pkg.id }, query,
    }), "Package products");
    return {
      package: pkg.lookup_key,
      iosProducts: associations.map(a => a.product).filter(p => p.app_id === app.id).map(p => ({
        product: p.store_identifier,
        active: p.state === "active",
        type: p.type,
        grantsPro: entitlementProducts.some(e => e.id === p.id),
      })),
    };
  }));
  console.log(JSON.stringify({
    matchedBundleIdentifier: expo.ios.bundleIdentifier,
    appStoreConnectCredentialsConfigured: app.app_store.app_store_connect_api_key_configured ?? null,
    subscriptionCredentialsConfigured: app.app_store.subscription_key_configured ?? null,
    currentOffering: offering.lookup_key,
    entitlement: entitlement.lookup_key,
    packages: results,
    note: "Read-only configuration check; does not prove Apple approval, current store price, or an on-device purchase.",
  }, null, 2));
  if (!results.some(p => p.iosProducts.some(product =>
    product.active && product.type === "subscription" && product.grantsPro))) {
    throw new Error("No active iOS subscription in the current offering grants pro access.");
  }
}

main().catch(error => {
  // Only our value-free diagnostics are emitted; connector exceptions may carry
  // request details and must not be serialized.
  console.error(error instanceof Error && (
    error.message.startsWith("RevenueCat ") ||
    error.message.startsWith("Current offering ") ||
    error.message.startsWith("Entitlement products ") ||
    error.message.startsWith("Package products ") ||
    error.message.startsWith("No ") ||
    error.message.startsWith("The app's ") ||
    error.message === "REVENUECAT_PROJECT_ID is missing."
  ) ? error.message : "RevenueCat release check could not complete. No request details were logged.");
  process.exitCode = 1;
});
