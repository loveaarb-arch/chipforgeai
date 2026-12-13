import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@clerk/expo';
import { getGetAccountAccessQueryKey, setAuthTokenGetter, useGetAccountAccess } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useSubscription } from '@/lib/revenuecat';
import { PaywallModal } from '@/components/PaywallModal';
import { BillingAccessContext } from '@/lib/billing';
import { BillingWarningBar } from '@/components/billing/BillingWarningBar';
import { startupTrace } from '../../diagnostics/trace';

export default function AppLayout() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const { isLoading: subscriptionLoading } = useSubscription();
  const colors = useColors();
  const [authReadyFor, setAuthReadyFor] = useState<string | null>(null);

  useEffect(() => {
    if (isLoaded && isSignedIn && userId) {
      startupTrace.resumeHomeWatchdog();
      startupTrace.mark('apiAuthentication', 'started');
      setAuthTokenGetter(() => getToken());
      setAuthReadyFor(userId);
      startupTrace.mark('apiAuthentication', 'completed');
    } else {
      setAuthTokenGetter(null);
      setAuthReadyFor(null);
    }
    return () => {
      setAuthTokenGetter(null);
    };
  }, [getToken, isLoaded, isSignedIn, userId]);

  const accountAccess = useGetAccountAccess({
    query: {
      queryKey: [...getGetAccountAccessQueryKey(), userId],
      enabled: !!isLoaded && !!isSignedIn && !!userId && authReadyFor === userId,
      staleTime: 0,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  });
  const hasComplimentaryAccess = accountAccess.data?.complimentaryAccess === true;
  // The server, not the SDK or local cache, decides whether access is paid.
  const isSubscribed = !accountAccess.isError && accountAccess.data?.subscribed === true;
  const verifiedOwner = !accountAccess.isError && hasComplimentaryAccess;

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId || authReadyFor !== userId) return;
    startupTrace.mark('accountApi', 'started');
    if (accountAccess.isError) startupTrace.error('accountApi', accountAccess.error);
    else if (accountAccess.isSuccess) startupTrace.mark('accountApi', 'completed');
  }, [isLoaded, isSignedIn, userId, authReadyFor, accountAccess.isError, accountAccess.isSuccess, accountAccess.error]);

  useEffect(() => {
    if (isLoaded && isSignedIn && authReadyFor === userId && !subscriptionLoading &&
        !accountAccess.isPending && !isSubscribed && !verifiedOwner) {
      startupTrace.mark('paywall', 'started');
      startupTrace.mark('paywall', 'completed');
      startupTrace.ready('paywall-ready');
    }
  }, [isLoaded, isSignedIn, authReadyFor, userId, subscriptionLoading, accountAccess.isPending, isSubscribed, verifiedOwner]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void accountAccess.refetch();
    });
    return () => listener.remove();
  }, [accountAccess.refetch]);

  if (!isLoaded) return null;
  if (!isSignedIn) return <Redirect href="/(auth)/sign-in" />;
  if (!verifiedOwner && !isSubscribed &&
      (subscriptionLoading || authReadyFor !== userId || accountAccess.isPending)) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background,
        }}
      >
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!isSubscribed && !verifiedOwner) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <PaywallModal
          visible
          accessCheckError={accountAccess.isError}
          onRetryAccess={() => { void accountAccess.refetch(); }}
        />
      </View>
    );
  }

  return (
    <BillingAccessContext.Provider value={{ readyUserId: authReadyFor === userId ? userId : null, isOwner: verifiedOwner, isSubscribed }}>
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <BillingWarningBar />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerBackTitle: 'Back',
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Chip Forge SI' }} />
        <Stack.Screen name="project/[id]" options={{ title: 'Project' }} />
        <Stack.Screen name="usage" options={{ title: 'Usage & tokens' }} />
        <Stack.Screen name="finances" options={{ title: 'Owner finances' }} />
      </Stack>
    </View>
    </BillingAccessContext.Provider>
  );
}
