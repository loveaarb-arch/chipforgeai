import React, { useEffect, useState } from 'react';
import { SafeAreaView, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DiagnosticScreen } from './DiagnosticScreen';
import { startupTrace, type StartupReport } from './trace';
import colors from '../constants/colors';

type RouterRoot = React.ComponentType<{ context: unknown }>;

export default function DiagnosticRoot() {
  const [ready, setReady] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [previous, setPrevious] = useState<StartupReport | null>(null);
  const [storageIssue, setStorageIssue] = useState(false);
  const [router, setRouter] = useState<{ Root: RouterRoot; context: unknown } | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = startupTrace.subscribe(() => {
      if (mounted) setStorageIssue(!!startupTrace.storageIssue);
    });
    void startupTrace.attachStorage(AsyncStorage).then(report => {
      if (!mounted) return;
      setPrevious(report);
      startupTrace.bootCheckpoint('diagnosticShell', 'completed');
      setReady(true);
    });
    // Never leave this independent diagnostic screen hidden by a splash that
    // expects the app's fonts/authentication to finish.
    void import('expo-splash-screen').then(splash => splash.hideAsync()).catch(error => {
      startupTrace.error('splash', error);
      throw error;
    });
    return () => { mounted = false; unsubscribe(); };
  }, []);

  async function run() {
    if (running || !ready || startupTrace.storageIssue) return;
    setRunning(true);
    await startupTrace.begin();
    startupTrace.mark('configuration', 'started');
    startupTrace.mark('domain', process.env.EXPO_PUBLIC_DOMAIN ? 'completed' : 'warning');
    startupTrace.mark('authKey', process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ? 'completed' : 'warning');
    startupTrace.mark('purchaseKey', process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ? 'completed' : 'warning');
    startupTrace.mark('configuration', 'completed');
    startupTrace.mark('appModules', 'started');
    startupTrace.mark('root', 'started');
    await startupTrace.flush();
    try {
      const { ExpoRoot } = require('expo-router');
      // Metro's static context defers loading routes until ExpoRoot requests
      // them. Do not import the app/router/providers at diagnostic-shell startup.
      const context = require.context('../app');
      startupTrace.mark('appModules', 'completed');
      await startupTrace.flush();
      setRouter({ Root: ExpoRoot, context });
    } catch (error) {
      startupTrace.error('appModules', error);
      await startupTrace.flush();
      throw error;
    }
  }

  if (router) {
    const { Root, context } = router;
    return <View style={{ flex: 1 }}><Root context={context} /></View>;
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.light.background }}>
      <DiagnosticScreen report={previous} ready={ready && !running} viewing={viewing}
        storageIssue={storageIssue} onView={() => setViewing(true)}
        onRun={() => {
          void run().catch(error => {
            startupTrace.error('errors', error, 'fatal-javascript');
            // Forward the original failure rather than turning failed startup
            // into a supposedly successful diagnostic screen.
            const host = globalThis as typeof globalThis & {
              ErrorUtils?: { reportFatalError(error: unknown): void };
            };
            if (host.ErrorUtils) host.ErrorUtils.reportFatalError(error);
            else setTimeout(() => { throw error; }, 0);
          });
        }} />
    </SafeAreaView>
  );
}
