import type Purchases from "react-native-purchases";

type PurchasesSDK = Pick<typeof Purchases,
  "getAppUserID" | "logIn" | "getCustomerInfo" | "getOfferings" |
  "purchasePackage" | "restorePurchases" | "getProducts" | "purchaseStoreProduct" | "PRODUCT_CATEGORY">;

export const subscriptionQueryKey = (userId: string | null) =>
  ["revenuecat", userId] as const;

/**
 * All identity changes and store operations share a queue. In particular, a
 * purchase sheet opened by A must finish before the SDK can switch to B.
 */
export function createRevenueCatIdentity(getSDK: () => PurchasesSDK) {
  let queue: Promise<unknown> = Promise.resolve();

  return {
    session(userId: string) {
      let closed = false;
      const assertOpen = () => {
        if (closed) throw new Error("Subscription account changed. Please try again.");
      };
      return {
        close() { closed = true; },
        run<T>(
          operation: (sdk: PurchasesSDK) => Promise<T>,
          commit?: (value: T) => void,
        ): Promise<T> {
          const result = queue.then(async () => {
            assertOpen();
            const sdk = getSDK();
            // Configure without an ID first to recover the SDK's persisted
            // anonymous identity from older releases. logIn performs RC's safe
            // anonymous alias migration; never restore/sync receipts implicitly.
            if (await sdk.getAppUserID() !== userId) {
              assertOpen();
              await sdk.logIn(userId);
            }
            assertOpen();
            const value = await operation(sdk);
            assertOpen();
            commit?.(value);
            return value;
          });
          // One failed login/purchase must not poison subsequent account work.
          queue = result.catch(() => undefined);
          return result;
        },
      };
    },
  };
}

export type RevenueCatSession = ReturnType<
  ReturnType<typeof createRevenueCatIdentity>["session"]
>;
