import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import colors from '../constants/colors';
import { STAGES, type StartupReport } from './trace';

type Props = {
  report: StartupReport | null;
  ready: boolean;
  viewing: boolean;
  storageIssue: boolean;
  onView(): void;
  onRun(): void;
};

// Intentionally independent of Clerk, Router, custom fonts, safe-area modules,
// icon fonts, API providers, and the normal app's error boundary.
export function DiagnosticScreen({ report, ready, viewing, storageIssue, onView, onRun }: Props) {
  const lastSuccess = report?.checkpoints.filter(event => event.status === 'completed').at(-1);
  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Startup diagnostics</Text>
        <Text style={styles.body}>Temporary diagnostic build. Do not submit this build for App Review.</Text>
        <Text style={styles.body}>
          Reports stay on this device. No credentials, account details, or raw error text are recorded or uploaded.
        </Text>
        {storageIssue ? (
          <Text testID="diagnostics-storage-error" style={styles.error}>
            Diagnostic storage could not be read or written. The saved report may be unavailable or incomplete.
            Traced startup is disabled. The app has not been tested successfully.
          </Text>
        ) : null}
        <Pressable testID="diagnostics-view" accessibilityRole="button" disabled={!ready}
          onPress={onView} style={styles.secondary}>
          <Text style={styles.secondaryText}>{ready ? 'View last startup' : 'Reading local report…'}</Text>
        </Pressable>
        <Pressable testID="diagnostics-run" accessibilityRole="button" disabled={!ready || storageIssue}
          onPress={onRun} style={[styles.button, (!ready || storageIssue) && styles.disabled]}>
          <Text style={styles.buttonText}>Run traced startup</Text>
        </Pressable>
        <Text style={styles.body}>
          If the app closes or stalls, close it fully and reopen it, then choose View last startup.
          Reopening this screen does not overwrite the report. Starting another trace replaces it.
        </Text>
        {viewing && !report ? <Text style={styles.body}>No saved startup attempt yet.</Text> : null}
        {viewing && report ? (
          <View testID="diagnostics-report">
            <Text style={styles.heading}>Last startup attempt</Text>
            <Text selectable style={styles.body}>{report.startedAt}</Text>
            <Text style={styles.body}>Result: {report.outcome}</Text>
            <Text style={styles.body}>
              Last completed checkpoint: {lastSuccess ? STAGES[lastSuccess.stage] : 'None recorded'}
            </Text>
            <Text style={styles.body}>
              A started step without a completion indicates where execution may have stopped—not necessarily the cause.
              An abrupt native crash can prevent the final storage write.
            </Text>
            {report.checkpoints.map((event, index) => (
              <View key={`${event.at}-${index}`} style={styles.event}>
                <Text selectable style={styles.timestamp}>{event.at} · +{event.elapsedMs} ms</Text>
                <Text selectable style={event.status === 'error' || event.status === 'timeout' ? styles.error : styles.label}>
                  {event.status.toUpperCase()} — {STAGES[event.stage]}
                </Text>
                {event.error ? (
                  <Text selectable style={styles.body}>
                    {event.error.kind} · {event.error.name}{'\n'}{event.error.summary}
                    {event.error.locations.length ? `\n${event.error.locations.join('\n')}` : ''}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const palette = colors.light;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  // Core SafeAreaView is applied by the shell on iOS. Web has explicit insets.
  content: { paddingHorizontal: 20, paddingTop: Platform.OS === 'web' ? 67 : 24, paddingBottom: 40, gap: 14 },
  title: { color: palette.foreground, fontSize: 25, fontWeight: '700' },
  heading: { color: palette.foreground, fontSize: 19, fontWeight: '600', marginTop: 12 },
  body: { color: palette.mutedForeground, fontSize: 14, lineHeight: 21 },
  label: { color: palette.foreground, fontSize: 14, lineHeight: 21 },
  timestamp: { color: palette.mutedForeground, fontSize: 12, lineHeight: 18 },
  error: { color: palette.destructive, fontSize: 14, lineHeight: 21 },
  button: { backgroundColor: palette.primary, borderRadius: 8, padding: 16, alignItems: 'center' },
  buttonText: { color: palette.primaryForeground, fontSize: 16, fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 16, alignItems: 'center' },
  secondaryText: { color: palette.foreground, fontSize: 16 },
  disabled: { opacity: 0.4 },
  event: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: palette.border, gap: 5 },
});
