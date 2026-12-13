/**
 * Link existing Apple consumables to RevenueCat. Does not create Apple products,
 * change subscription packages/entitlements, activate billing or attest readiness.
 */
import { getUncachableRevenueCatClient } from "./revenueCatClient";
import { listProducts, createProduct, listOfferings, listPackages, createPackages,
  attachProductsToPackage } from "@replit/revenuecat-sdk";

const project_id = process.env.REVENUECAT_PROJECT_ID;
const app_id = process.env.REVENUECAT_APPLE_APP_STORE_APP_ID;
if (!project_id || !app_id) throw new Error("RevenueCat project and existing Apple app configuration are required.");
const client = await getUncachableRevenueCatClient();
const packs = [
  { store_identifier: "chipforge.input_tokens_100", title: "100 Extra Input Tokens", key: "extra_input_100" },
  { store_identifier: "chipforge.builds_2", title: "2 Extra Builds", key: "extra_builds_2" },
  { store_identifier: "chipforge.processing_credit_599", title: "US$5.99 SI Processing Credit", key: "extra_processing_599" },
];
const products = await listProducts({ client, path: { project_id }, query: { limit: 100 } });
const offerings = await listOfferings({ client, path: { project_id }, query: { limit: 100 } });
if (products.error || offerings.error || products.data.next_page || offerings.data.next_page) {
  throw new Error("Could not inspect the complete current catalog; nothing was changed.");
}
const subscriptionApps = new Set(products.data.items.filter(p => p.type === "subscription" &&
  ["chipforge_pro_monthly", "com.chipforge.pro.monthly"].includes(p.store_identifier)).map(p => p.app_id));
if (!subscriptionApps.has(app_id)) throw new Error("Configured Apple app does not own the existing Chip Forge subscription.");
const current = offerings.data.items.find(o => o.is_current);
if (!current) throw new Error("No current offering; refusing to replace an offering or subscription.");
const packages = await listPackages({ client, path: { project_id, offering_id: current.id }, query: { limit: 100 } });
if (packages.error || packages.data.next_page) throw new Error("Could not inspect all current packages.");
for (const pack of packs) {
  let product = products.data.items.find(p => p.app_id === app_id && p.store_identifier === pack.store_identifier);
  if (!product) {
    const created = await createProduct({ client, path: { project_id }, body: {
      app_id, store_identifier: pack.store_identifier, display_name: pack.title, type: "consumable",
    } });
    if (created.error) throw new Error(`Could not register ${pack.store_identifier}: ${created.error.type}`);
    product = created.data;
  }
  if (product.state !== "active" || !(product.type === "consumable" ||
    (product.type === "one_time" && product.one_time?.is_consumable))) {
    throw new Error(`Existing ${pack.store_identifier} is not an active consumable; no replacement was made.`);
  }
  let pkg = packages.data.items.find(p => p.lookup_key === pack.key);
  if (!pkg) {
    const created = await createPackages({ client, path: { project_id, offering_id: current.id },
      body: { lookup_key: pack.key, display_name: pack.title } });
    if (created.error) throw new Error(`Could not add credit package: ${created.error.type}`);
    pkg = created.data;
  }
  // Only add to dedicated consumable packages, never $rc_monthly or entitlements.
  if (pkg.products?.next_page) throw new Error(`Package ${pack.key} has more products than this inspection can safely verify.`);
  const attached = pkg.products?.items.some(p => p.product.id === product!.id);
  if (!attached) {
    if (pkg.products?.items.some(p => p.product.app_id === app_id)) {
      throw new Error(`Package ${pack.key} already holds a different Apple product; refusing to replace it.`);
    }
    const result = await attachProductsToPackage({ client, path: { project_id, package_id: pkg.id },
      body: { products: [{ product_id: product.id, eligibility_criteria: "all" }] } });
    if (result.error) throw new Error(`Could not attach credit product: ${result.error.type}`);
  }
  console.log(JSON.stringify({ productId: pack.store_identifier, revenueCatId: product.id, package: pack.key,
    linked: true, appleAvailabilityVerified: false, billingActivated: false }));
}
