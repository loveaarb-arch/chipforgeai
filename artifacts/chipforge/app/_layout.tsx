import React, { useEffect } from 'react';
import { Platform, useWindowDimensions, View, Text, StyleSheet } from 'react-native';
import { SubscriptionProvider } from '@/lib/revenuecat';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack, useRootNavigationState } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { ClerkProvider, ClerkLoaded } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { setBaseUrl } from '@workspace/api-client-react';
import { startupTrace } from '../diagnostics/trace';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

const domain = process.env.EXPO_PUBLIC_DOMAIN;
if (domain) setBaseUrl(`https://${domain}`);

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!;
const proxyUrl = process.env.EXPO_PUBLIC_CLERK_PROXY_URL || undefined;

startupTrace.mark('apiClient', 'started');
const queryClient = new QueryClient();
startupTrace.mark('apiClient', 'completed');

function AuthenticationReady({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    startupTrace.mark('authentication', 'completed');
  }, []);
  return <>{children}</>;
}

function NavigationReady() {
  const state = useRootNavigationState();
  useEffect(() => {
    if (state?.key) startupTrace.mark('navigation', 'completed');
  }, [state?.key]);
  return null;
}

function MinWidthGuard({ children }: { children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  if (Platform.OS === 'web' && width < 480) {
    return (
      <View style={guard.root}>
        <Text style={guard.icon}>🖥</Text>
        <Text style={guard.title}>Window too narrow</Text>
        <Text style={guard.body}>Please widen your browser window or open Chip Forge SI on a larger screen.</Text>
      </View>
    );
  }
  return <>{children}</>;
}

const guard = StyleSheet.create({
  root:  { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B1220', padding: 32, gap: 12 },
  icon:  { fontSize: 40 },
  title: { fontSize: 18, fontWeight: '700', color: '#e6edf5', textAlign: 'center' },
  body:  { fontSize: 14, color: '#4a6a8a', textAlign: 'center', lineHeight: 22 },
});

function RootLayoutNav() {
  startupTrace.mark('navigation', 'started');
  return (
    <MinWidthGuard>
      <Stack screenOptions={{ headerBackTitle: 'Back' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(app)" options={{ headerShown: false }} />
      </Stack>
      {startupTrace.isActive() ? <NavigationReady /> : null}
    </MinWidthGuard>
  );
}

export default function RootLayout() {
  startupTrace.mark('fonts', 'started');
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    startupTrace.mark('root', 'completed');
  }, []);

  useEffect(() => {
    if (fontError) startupTrace.error('fonts', fontError);
    else if (fontsLoaded) startupTrace.mark('fonts', 'completed');
    if (fontsLoaded || fontError) {
      startupTrace.mark('splash', 'started');
      // Preserve the promise's rejection; diagnostics record it without
      // replacing the existing font-error behavior.
      void SplashScreen.hideAsync().then(() => {
        startupTrace.mark('splash', 'completed');
      }, error => {
        startupTrace.error('splash', error);
        throw error;
      });
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  startupTrace.mark('authentication', 'started', 45_000);
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      tokenCache={tokenCache}
      proxyUrl={proxyUrl}
    >
      <ClerkLoaded>
        <AuthenticationReady>
        <SafeAreaProvider>
          <ErrorBoundary onError={error => startupTrace.error('errors', error, 'javascript')}>
            <QueryClientProvider client={queryClient}>
              <GestureHandlerRootView>
                <KeyboardProvider>
                  <SubscriptionProvider>
                    <RootLayoutNav />
                  </SubscriptionProvider>
                </KeyboardProvider>
              </GestureHandlerRootView>
            </QueryClientProvider>
          </ErrorBoundary>
        </SafeAreaProvider>
        </AuthenticationReady>
      </ClerkLoaded>
    </ClerkProvider>
  );
}
