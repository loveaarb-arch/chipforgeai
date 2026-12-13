/** Read-only launch check. Never changes products, prices, billing or credentials. */
import { listApps, listProducts, listOfferings, listPackages, listWebhookIntegrations } from "@replit/revenuecat-sdk";
import { getUncachableRevenueCatClient } from "./revenueCatClient";

const project_id = process.env.REVENUECAT_PROJECT_ID;
const appId = process.env.REVENUECAT_APPLE_APP_STORE_APP_ID;
if (!project_id || !appId) throw new Error("Existing RevenueCat project/app configuration is required.");
const client = await getUncachableRevenueCatClient();
const options = { client, path: { project_id }, query: { limit: 100 } };
const [apps, products, offerings, hooks] = await Promise.all([
  listApps(options), listProducts(options), listOfferings(options), listWebhookIntegrations(options),
]);
if (apps.error || products.error || offerings.error || hooks.error ||
    !apps.data || !products.data || !offerings.data || !hooks.data ||
    apps.data.next_page || products.data.next_page || offerings.data.next_page || hooks.data.next_page) {
  throw new Error("Payment catalog check was unavailable or incomplete; no readiness claim can be made.");
}
const app = apps.data.items.find(a => a.id === appId);
if (!app || app.type !== "app_store") throw new Error("Configured Apple app was not found.");
console.log(JSON.stringify({
  appleApp: {
    name: app.name, bundleId: app.app_store.bundle_id,
    appStoreConnectKeyConfigured: app.app_store.app_store_connect_api_key_configured,
    purchaseKeyConfigured: app.app_store.subscription_key_configured,
  },
  products: products.data.items.filter(p => p.app_id === appId).map(p => ({
    identifier: p.store_identifier, type: p.type, state: p.state,
    indicativePrice: p.indicative_price,
  })),
  webhookConfiguration: hooks.data.items.map(h => ({
    environment: h.environment, appliesToThisApp: h.app_id === appId || h.app_id === null,
    eventTypes: h.event_types,
  })),
}));
for (const offering of offerings.data.items.filter(o => o.is_current)) {
  const packages = await listPackages({
    client, path: { project_id, offering_id: offering.id },
    query: { limit: 100, expand: ["items.product"] },
  });
  if (packages.error || !packages.data || packages.data.next_page) {
    throw new Error("Current offering package check was unavailable or incomplete.");
  }
  console.log(JSON.stringify({
    currentOffering: offering.lookup_key,
    packages: packages.data.items.map(p => ({
      identifier: p.lookup_key,
      appleProducts: p.products?.items.filter(a => a.product.app_id === appId)
        .map(a => a.product.store_identifier),
      productsComplete: !!p.products && !p.products.next_page,
    })),
  }));
}
