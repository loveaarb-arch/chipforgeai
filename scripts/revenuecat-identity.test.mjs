import test from "node:test";
import assert from "node:assert/strict";
import { createRevenueCatIdentity, subscriptionQueryKey } from "../artifacts/chipforge/lib/revenuecat-identity.ts";

const paid = () => ({ entitlements: { active: { pro: { isActive: true } } } });
const unpaid = () => ({ entitlements: { active: {} } });

// Model RevenueCat's documented alias rules, not Apple's store network. Share
// customers between SDK instances to represent two devices on the same project.
function sdkFixture(customers = new Map(), initialId = "$RCAnonymousID:legacy") {
  let id = initialId;
  const calls = [];
  const aliases = new Set();
  const sdk = {
    getAppUserID: async () => id,
    logIn: async next => {
      calls.push(["login", next]);
      if (id.startsWith("$RCAnonymousID:") && !aliases.has(next)) {
        customers.set(next, customers.get(id) ?? customers.get(next) ?? unpaid());
        aliases.add(next);
      }
      id = next;
      return { customerInfo: customers.get(id) ?? unpaid(), created: false };
    },
    getCustomerInfo: async () => {
      calls.push(["info", id]);
      return customers.get(id) ?? unpaid();
    },
    getOfferings: async () => {
      calls.push(["offerings", id]);
      return { current: { availablePackages: [{ identifier: "monthly" }] } };
    },
    purchasePackage: async pkg => {
      calls.push(["purchase", id, pkg.identifier]);
      customers.set(id, paid());
      return { customerInfo: customers.get(id) };
    },
    restorePurchases: async () => {
      calls.push(["restore", id]);
      return customers.get(id) ?? unpaid();
    },
    // Production intentionally never invokes logout or automatic receipt sync.
    logOut: async () => { throw new Error("Unexpected logout"); },
    syncPurchases: async () => { throw new Error("Unexpected receipt sync"); },
  };
  return { sdk, calls, customers, aliases };
}

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

test("legacy anonymous purchases are aliased to the authenticated Clerk ID", async () => {
  const f = sdkFixture();
  f.customers.set("$RCAnonymousID:legacy", paid());
  const account = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  assert.ok((await account.run(s => s.getCustomerInfo())).entitlements.active.pro);
  assert.deepEqual(f.calls, [["login", "clerk-A"], ["info", "clerk-A"]]);
  assert.ok(f.customers.get("$RCAnonymousID:legacy").entitlements.active.pro);
});

test("the same Clerk account sees its purchased entitlement on another device", async () => {
  const customers = new Map();
  const first = sdkFixture(customers);
  const a = createRevenueCatIdentity(() => first.sdk).session("clerk-A");
  await a.run(s => s.purchasePackage({ identifier: "monthly" }));
  const second = sdkFixture(customers, "$RCAnonymousID:new-device");
  const a2 = createRevenueCatIdentity(() => second.sdk).session("clerk-A");
  assert.ok((await a2.run(s => s.getCustomerInfo())).entitlements.active.pro);
  assert.ok((await a2.run(s => s.restorePurchases())).entitlements.active.pro);
});

test("switching identified accounts does not alias A's paid access to B", async () => {
  const f = sdkFixture(new Map([["clerk-A", paid()]]), "clerk-A");
  const identity = createRevenueCatIdentity(() => f.sdk);
  const a = identity.session("clerk-A");
  assert.ok((await a.run(s => s.getCustomerInfo())).entitlements.active.pro);
  a.close();
  const b = identity.session("clerk-B");
  assert.deepEqual((await b.run(s => s.getCustomerInfo())).entitlements.active, {});
  b.close();
  assert.ok((await identity.session("clerk-A").run(s => s.getCustomerInfo())).entitlements.active.pro);
  assert.deepEqual(f.calls.filter(c => c[0] === "login"), [["login", "clerk-B"], ["login", "clerk-A"]]);
});

test("sign-out blocks reads, purchase, and restore before touching the SDK", async () => {
  let sdkAccesses = 0;
  const session = createRevenueCatIdentity(() => {
    sdkAccesses++;
    return sdkFixture().sdk;
  }).session("clerk-A");
  session.close();
  for (const op of [
    s => s.getCustomerInfo(),
    s => s.purchasePackage({ identifier: "monthly" }),
    s => s.restorePurchases(),
  ]) await assert.rejects(session.run(op), /account changed/);
  assert.equal(sdkAccesses, 0);
});

test("failed identification never runs a store operation; the next attempt can recover", async () => {
  const f = sdkFixture();
  const login = f.sdk.logIn;
  f.sdk.logIn = async () => { throw new Error("offline"); };
  const session = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  await assert.rejects(session.run(s => s.purchasePackage({ identifier: "monthly" })), /offline/);
  await assert.rejects(session.run(s => s.restorePurchases()), /offline/);
  assert.deepEqual(f.calls, []);
  f.sdk.logIn = login;
  await session.run(s => s.purchasePackage({ identifier: "monthly" }));
  assert.equal(f.calls.at(-1)[0], "purchase");
});

test("cancelling or failing a purchase does not poison restore", async () => {
  const f = sdkFixture();
  f.sdk.purchasePackage = async () => { throw Object.assign(new Error("cancelled"), { userCancelled: true }); };
  const session = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  await assert.rejects(session.run(s => s.purchasePackage({ identifier: "monthly" })), { userCancelled: true });
  assert.deepEqual((await session.run(s => s.restorePurchases())).entitlements.active, {});
});

test("in-flight purchases finish under A before B can log in, but cannot commit A's access", async () => {
  const f = sdkFixture(new Map(), "clerk-A");
  const started = deferred();
  const finish = deferred();
  f.sdk.purchasePackage = async () => {
    f.calls.push(["purchase-start", await f.sdk.getAppUserID()]);
    started.resolve();
    await finish.promise;
    f.calls.push(["purchase-end", await f.sdk.getAppUserID()]);
    return { customerInfo: paid() };
  };
  const identity = createRevenueCatIdentity(() => f.sdk);
  const a = identity.session("clerk-A");
  let committed = false;
  const purchase = a.run(s => s.purchasePackage({ identifier: "monthly" }), () => { committed = true; });
  const rejected = assert.rejects(purchase, /account changed/);
  await started.promise;
  a.close();
  const b = identity.session("clerk-B");
  const readB = b.run(s => s.getCustomerInfo());
  finish.resolve();
  await rejected;
  assert.deepEqual((await readB).entitlements.active, {});
  assert.equal(committed, false);
  assert.deepEqual(f.calls.slice(0, 3), [
    ["purchase-start", "clerk-A"], ["purchase-end", "clerk-A"], ["login", "clerk-B"],
  ]);
});

test("in-flight restore results and queued operations are discarded after account changes", async () => {
  const f = sdkFixture(new Map(), "clerk-A");
  const started = deferred();
  const finish = deferred();
  f.sdk.restorePurchases = async () => {
    started.resolve();
    await finish.promise;
    return paid();
  };
  const session = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  let committed = false;
  const restoring = session.run(s => s.restorePurchases(), () => { committed = true; });
  const rejected = assert.rejects(restoring, /account changed/);
  await started.promise;
  const queued = session.run(s => s.getCustomerInfo());
  const queuedRejected = assert.rejects(queued, /account changed/);
  session.close();
  finish.resolve();
  await Promise.all([rejected, queuedRejected]);
  assert.equal(committed, false);
  assert.deepEqual(f.calls, []);
});

test("already-aliased accounts do not force-transfer legacy anonymous receipts", async () => {
  const f = sdkFixture();
  f.customers.set("$RCAnonymousID:legacy", paid());
  f.customers.set("clerk-A", unpaid());
  f.aliases.add("clerk-A");
  const session = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  assert.deepEqual((await session.run(s => s.getCustomerInfo())).entitlements.active, {});
  assert.ok(f.customers.get("$RCAnonymousID:legacy").entitlements.active.pro);
  assert.equal(f.calls.some(c => c[0] === "restore"), false);
});

test("purchase and restore return customer info for the identified account only", async () => {
  const f = sdkFixture();
  const session = createRevenueCatIdentity(() => f.sdk).session("clerk-A");
  const results = [];
  const offerings = await session.run(s => s.getOfferings());
  await session.run(async s => (await s.purchasePackage(offerings.current.availablePackages[0])).customerInfo, info => results.push(info));
  await session.run(s => s.restorePurchases(), info => results.push(info));
  assert.ok(results.every(info => info.entitlements.active.pro));
  assert.deepEqual(f.calls.filter(c => ["purchase", "restore"].includes(c[0])), [
    ["purchase", "clerk-A", "monthly"], ["restore", "clerk-A"],
  ]);
});

test("account cache keys are distinct, including the signed-out state", () => {
  assert.notDeepEqual(subscriptionQueryKey("clerk-A"), subscriptionQueryKey("clerk-B"));
  assert.notDeepEqual(subscriptionQueryKey(null), subscriptionQueryKey("clerk-A"));
});
