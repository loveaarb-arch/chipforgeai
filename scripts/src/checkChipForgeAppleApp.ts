import { listApps, listProducts, listWebhookIntegrations } from "@replit/revenuecat-sdk";
import { getUncachableRevenueCatClient } from "./revenueCatClient";

const project_id = process.env.REVENUECAT_PROJECT_ID;
const configuredId = process.env.REVENUECAT_APPLE_APP_STORE_APP_ID;
if (!project_id || !configuredId) throw new Error("Existing RevenueCat configuration is missing.");
const client = await getUncachableRevenueCatClient();
const [apps, products] = await Promise.all([
  listApps({ client, path: { project_id }, query: { limit: 100 } }),
  listProducts({ client, path: { project_id }, query: { limit: 100 } }),
]);
if (apps.error || products.error || !apps.data || !products.data ||
    apps.data.next_page || products.data.next_page) {
  throw new Error("Could not inspect the complete RevenueCat app and product lists.");
}
for (const app of apps.data.items) {
  if (app.type !== "app_store") continue;
  console.log(JSON.stringify({
    name: app.name,
    bundleId: app.app_store.bundle_id,
    configuredForThisApp: app.id === configuredId,
    appStoreConnectKeyConfigured: app.app_store.app_store_connect_api_key_configured,
    purchaseKeyConfigured: app.app_store.subscription_key_configured,
    products: products.data.items.filter(p => p.app_id === app.id).map(p => p.store_identifier),
  }));
}
const hooks = await listWebhookIntegrations({ client, path: { project_id }, query: { limit: 100 } });
if (hooks.error || !hooks.data || hooks.data.next_page) {
  throw new Error("Could not inspect the complete webhook list.");
}
for (const hook of hooks.data.items) {
  // Never print authentication headers or signing secrets.
  console.log(JSON.stringify({
    webhookName: hook.name,
    url: hook.url,
    environment: hook.environment,
    scopedToConfiguredApp: hook.app_id === configuredId,
    allApps: hook.app_id === null,
    eventTypes: hook.event_types,
  }));
}
