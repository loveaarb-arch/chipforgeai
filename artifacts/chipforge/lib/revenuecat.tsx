import React, { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getGetAccountAccessQueryKey } from "@workspace/api-client-react";
import Constants from "expo-constants";
import { useAuth } from "@clerk/expo";
import { createRevenueCatIdentity, subscriptionQueryKey, type RevenueCatSession } from "./revenuecat-identity";
import type { PurchasesPackage, PurchasesStoreProduct } from "react-native-purchases";
import { startupTrace } from "../diagnostics/trace";

const REVENUECAT_IOS_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
const REVENUECAT_ANDROID_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY;

export const REVENUECAT_ENTITLEMENT_IDENTIFIER = "pro";

// Preview environments do not grant paid access or open native store sheets.
const IS_EXPO_GO = Constants.executionEnvironment === "storeClient";

function getRevenueCatApiKey(): string {
  if (Platform.OS === "ios" && REVENUECAT_IOS_API_KEY) return REVENUECAT_IOS_API_KEY;
  if (Platform.OS === "android" && REVENUECAT_ANDROID_API_KEY) return REVENUECAT_ANDROID_API_KEY;
  throw new Error("RevenueCat API key not found for this platform");
}

let revenueCatConfigured = false;
type PurchasesModule = typeof import("react-native-purchases").default;
let purchasesModule: PurchasesModule | null = null;

function getPurchasesModule(): PurchasesModule {
  if (purchasesModule) return purchasesModule;
  const loadedModule = require("react-native-purchases").default as PurchasesModule;
  purchasesModule = loadedModule;
  return loadedModule;
}

function initializeRevenueCat() {
  if (IS_EXPO_GO || Platform.OS === "web") {
    console.log("RevenueCat skipped — Expo Go or web environment");
    return;
  }
  if (revenueCatConfigured) return;
  startupTrace.mark('purchases', 'started');
  try {
  const apiKey = getRevenueCatApiKey();
  const Purchases = getPurchasesModule();
  Purchases.setLogLevel(Purchases.LOG_LEVEL.ERROR);
  Purchases.configure({ apiKey });
  revenueCatConfigured = true;
  startupTrace.mark('purchases', 'completed');
  console.log("Configured RevenueCat");
  } catch (error) {
    startupTrace.error('purchases', error);
    throw error;
  }
}

const identity = createRevenueCatIdentity(() => {
  initializeRevenueCat();
  return getPurchasesModule();
});
const SKIP_NATIVE = IS_EXPO_GO || Platform.OS === "web";

function useSubscriptionContext(userId: string | null) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<RevenueCatSession | null>(null);
  const queryKey = subscriptionQueryKey(userId);
  const enabled = !SKIP_NATIVE && !!session;

  function refreshAccountAccess() {
    // The server remains authoritative for paid access. Scope the refresh to
    // this account, and invoke it only from a still-open subscription session.
    return queryClient.invalidateQueries({
      queryKey: [...getGetAccountAccessQueryKey(), userId],
    });
  }

  useEffect(() => {
    // Project/chat caches and legacy shared subscription caches must not
    // survive an account change. Cancel in-flight requests before removing.
    void queryClient.cancelQueries();
    queryClient.removeQueries();
    if (!userId || SKIP_NATIVE) return;
    const nextSession = identity.session(userId);
    setSession(nextSession);
    return () => {
      nextSession.close();
      void queryClient.cancelQueries();
      queryClient.removeQueries();
      // Deliberately do NOT call Purchases.logOut(): it creates an anonymous
      // identity that can acquire store receipts and later alias to someone
      // else. Keep the identified SDK dormant until the next explicit logIn.
      // No reads, purchases, restores, or entitlements are available signed out.
    };
  }, [queryClient, userId]);

  const requireSession = () => {
    if (SKIP_NATIVE) throw new Error("Purchases are only available in the installed app");
    if (!userId || !session) throw new Error("Sign in before managing your subscription.");
    return session;
  };

  const customerInfoQuery = useQuery({
    queryKey: [...queryKey, "customer-info"],
    queryFn: () => requireSession().run(sdk => sdk.getCustomerInfo(), () => {
      void refreshAccountAccess();
    }),
    enabled,
    staleTime: 60 * 1000,
    retry: 1,
  });

  const offeringsQuery = useQuery({
    queryKey: [...queryKey, "offerings"],
    queryFn: () => requireSession().run(sdk => sdk.getOfferings()),
    enabled,
    staleTime: 300 * 1000,
    retry: 1,
  });

  const purchaseMutation = useMutation({
    mutationFn: (packageToPurchase: PurchasesPackage) =>
      requireSession().run(async sdk => {
        const { customerInfo } = await sdk.purchasePackage(packageToPurchase);
        return customerInfo;
      }, customerInfo => {
        // Commit only after the session is checked again, before releasing
        // the queue. A completed store sheet for a signed-out user is ignored.
        queryClient.setQueryData([...queryKey, "customer-info"], customerInfo);
        void refreshAccountAccess();
      }),
  });

  const restoreMutation = useMutation({
    mutationFn: () => requireSession().run(sdk => sdk.restorePurchases(), customerInfo => {
      queryClient.setQueryData([...queryKey, "customer-info"], customerInfo);
      void refreshAccountAccess();
    }),
  });

  // Consumable token packs. Store reads and purchases share the serialized,
  // account-checked session queue; the server alone grants balances.
  const loadUsageProducts = (productIds: string[]) =>
    requireSession().run(sdk => sdk.getProducts(productIds, sdk.PRODUCT_CATEGORY.NON_SUBSCRIPTION));

  const usagePurchaseMutation = useMutation({
    mutationFn: (product: PurchasesStoreProduct) =>
      requireSession().run(async sdk => {
        const { customerInfo } = await sdk.purchaseStoreProduct(product);
        return customerInfo;
      }, customerInfo => {
        queryClient.setQueryData([...queryKey, "customer-info"], customerInfo);
      }),
  });

  const initializationError = customerInfoQuery.isError || offeringsQuery.isError
    ? "Unable to connect your purchase account. Please try again."
    : null;
  const isSubscribed =
    enabled &&
    customerInfoQuery.data?.entitlements.active?.[REVENUECAT_ENTITLEMENT_IDENTIFIER] !== undefined;

  return {
    customerInfo: enabled ? customerInfoQuery.data ?? null : null,
    offerings: enabled ? offeringsQuery.data ?? null : null,
    isSubscribed,
    isLoading:
      !SKIP_NATIVE && !!userId &&
      !initializationError &&
      (!enabled || customerInfoQuery.isLoading || offeringsQuery.isLoading),
    initializationError,
    retry: async () => {
      await Promise.all([customerInfoQuery.refetch(), offeringsQuery.refetch(), refreshAccountAccess()]);
    },
    purchase: purchaseMutation.mutateAsync,
    restore: restoreMutation.mutateAsync,
    isPurchasing: purchaseMutation.isPending,
    isRestoring: restoreMutation.isPending,
    storeAvailable: !SKIP_NATIVE && !!session,
    loadUsageProducts,
    purchaseUsageProduct: usagePurchaseMutation.mutateAsync,
    isPurchasingUsage: usagePurchaseMutation.isPending,
  };
}

type SubscriptionContextValue = ReturnType<typeof useSubscriptionContext>;
const Context = createContext<SubscriptionContextValue | null>(null);

export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const accountId = isLoaded && isSignedIn ? userId ?? null : null;
  // Remount on identity changes: old query data AND mutation state disappear
  // during render, before effects run for the new account.
  return (
    <AccountSubscriptionProvider key={accountId ?? "signed-out"} userId={accountId}>
      {children}
    </AccountSubscriptionProvider>
  );
}

function AccountSubscriptionProvider({ userId, children }: {
  userId: string | null;
  children: React.ReactNode;
}) {
  const value = useSubscriptionContext(userId);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSubscription() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("useSubscription must be used within a SubscriptionProvider");
  return ctx;
}
