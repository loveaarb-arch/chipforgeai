import { getUncachableRevenueCatClient } from "./revenueCatClient";
import { listApps, listProducts } from "@replit/revenuecat-sdk";

const project_id = process.env.REVENUECAT_PROJECT_ID;
if (!project_id) throw new Error("RevenueCat project is not configured");
const client = await getUncachableRevenueCatClient();
const apps = await listApps({ client, path: { project_id }, query: { limit: 100 } });
const products = await listProducts({ client, path: { project_id }, query: { limit: 100 } });
if (apps.error || products.error) {
  process.stdout.write(JSON.stringify({ catalogAvailable: false, action: "Verify connector/catalog permissions" }));
} else {
  process.stdout.write(JSON.stringify({
    apps: apps.data.items.map(a => ({ id: a.id, type: a.type, name: a.name })),
    products: products.data.items.map(p => ({ id: p.id, store_identifier: p.store_identifier,
      app_id: p.app_id, type: p.type, state: p.state, consumable: p.one_time?.is_consumable,
      indicative_price: p.indicative_price })),
    complete: !apps.data.next_page && !products.data.next_page,
  }));
}
