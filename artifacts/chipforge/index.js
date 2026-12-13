if (process.env.EXPO_PUBLIC_DIAGNOSTIC_BUILD === '1') {
  // The pure trace module is intentionally the first application import.
  const { startupTrace } = require('./diagnostics/trace');
  startupTrace.bootCheckpoint('entry', 'started');
  startupTrace.bootCheckpoint('nativeCore', 'started');
  require('react-native/Libraries/Core/InitializeCore');
  startupTrace.bootCheckpoint('nativeCore', 'completed');
  const { installErrorHooks, installRejectionHook } = require('./diagnostics/error-hooks');
  installErrorHooks(global, startupTrace);

  // SDK 54 uses Hermes promises on iOS. Retain RN's original rejection
  // reporting as well as adding local diagnostics; never preventDefault.
  const originalOptions = require('react-native/Libraries/promiseRejectionTrackingOptions').default;
  if (!installRejectionHook(global, startupTrace, originalOptions)) {
    startupTrace.bootCheckpoint('errors', 'warning');
  }

  startupTrace.bootCheckpoint('diagnosticShell', 'started');
  const DiagnosticRoot = require('./diagnostics/DiagnosticRoot').default;
  require('expo').registerRootComponent(DiagnosticRoot);
} else {
  // The normal entrypoint and application flow are unchanged.
  require('expo-router/entry');
}
