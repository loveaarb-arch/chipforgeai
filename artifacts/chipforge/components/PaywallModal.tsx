import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useClerk } from '@clerk/expo';
import { REVENUECAT_ENTITLEMENT_IDENTIFIER, useSubscription } from '@/lib/revenuecat';
import { useColors } from '@/hooks/useColors';

const FEATURES = [
  { icon: 'cpu' as const,         label: 'SI-assisted chip design' },
  { icon: 'layers' as const,      label: 'Unlimited PCB projects' },
  { icon: 'download' as const,    label: 'HDL & Gerber export' },
  { icon: 'check-circle' as const, label: 'DRC / ERC validation' },
  { icon: 'zap' as const,         label: 'Auto-route & SI fixes' },
];

interface Props {
  visible: boolean;
  onDismiss?: () => void;    // undefined = non-dismissible (hard gate)
  accessCheckError?: boolean;
  onRetryAccess?: () => void;
}

export function PaywallModal({ visible, onDismiss, accessCheckError, onRetryAccess }: Props) {
  const colors = useColors();
  const { signOut } = useClerk();
  const { offerings, purchase, restore, retry, initializationError, isPurchasing, isRestoring, isSubscribed } = useSubscription();
  const [error, setError] = useState<string | null>(null);
  const isStoreUnavailable =
    Constants.executionEnvironment === 'storeClient' || Platform.OS === 'web';

  // Offerings may also list consumable token packs; only a subscription
  // package may be bought from the paywall.
  const pkg = offerings?.current?.monthly ??
    offerings?.current?.availablePackages?.find(p => p.product.productCategory === 'SUBSCRIPTION');
  const [isRetrying, setIsRetrying] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const busy = isPurchasing || isRestoring || isRetrying || isSigningOut;

  async function handlePurchase() {
    if (!pkg) {
      if (isStoreUnavailable) {
        setError('TestFlight required: Apple subscription checkout is available in the TestFlight or App Store version of Chip Forge SI.');
      } else {
        setError('Subscription is unavailable right now. Please try again.');
      }
      return;
    }
    setError(null);
    try {
      await purchase(pkg);
    } catch (e: any) {
      if (e?.userCancelled) return;
      setError('Purchase could not be completed. Please try again.');
    }
  }

  async function handleRestore() {
    setError(null);
    try {
      const customerInfo = await restore();
      onRetryAccess?.();
      if (!customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_IDENTIFIER]) {
        setError('No active subscription was found. Use the Apple or Google account used for your purchase, and sign in to the Chip Forge SI account it belongs to.');
      } else {
        setError('Purchases checked. Access opens once the server verifies an active paid subscription.');
      }
    } catch {
      setError(isStoreUnavailable
        ? 'Purchases are only available in the installed app.'
        : 'Unable to restore purchases. Please try again in the installed app.');
    }
  }

  async function handleSwitchAccount() {
    setError(null);
    setIsSigningOut(true);
    try {
      // The protected layout redirects to sign-in once Clerk clears the
      // session. This is available even if subscription initialization failed.
      await signOut();
    } catch {
      setError('Could not sign out. Please try again.');
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <ScrollView style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}
          contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">

          {/* Dismiss button (optional) */}
          {onDismiss && (
            <Pressable style={styles.closeBtn} onPress={onDismiss} hitSlop={10}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Pressable>
          )}

          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              Design smarter chips with SI
            </Text>
          </View>

          {/* Feature list */}
          <View style={styles.features}>
            {FEATURES.map((f) => (
              <View key={f.label} style={styles.featureRow}>
                <Feather name={f.icon} size={15} color={colors.primary} />
                <Text style={[styles.featureText, { color: colors.foreground }]}>{f.label}</Text>
              </View>
            ))}
          </View>

          {/* Error */}
          {initializationError && (
            <View style={{ gap: 8 }}>
              <Text style={[styles.featureText, { color: colors.mutedForeground }]}>
                Your subscription could not be checked. {initializationError}
              </Text>
              <Pressable
                testID="subscription-retry"
                onPress={async () => {
                  setIsRetrying(true);
                  try { await retry(); } finally { setIsRetrying(false); }
                }}
                disabled={busy}
                accessibilityRole="button"
              >
                <Text style={[styles.featureText, { color: colors.primary }]}>Check subscription again</Text>
              </Pressable>
            </View>
          )}
          {accessCheckError && (
            <View style={{ gap: 8 }}>
              <Text style={[styles.featureText, { color: colors.mutedForeground }]}>
                Access could not be verified. Retry before making another purchase.
              </Text>
              <Pressable onPress={onRetryAccess} accessibilityRole="button">
                <Text style={[styles.featureText, { color: colors.primary }]}>Check access again</Text>
              </Pressable>
            </View>
          )}
          <View style={[styles.terms, { borderColor: colors.border }]} accessible accessibilityLabel="Usage allowance terms">
            <Text style={[styles.termsText, { color: colors.foreground, fontWeight: '600' }]}>Usage allowance terms</Text>
            <Text style={[styles.termsText, { color: colors.mutedForeground }]}>
              The monthly subscription is billed separately. Once usage billing is activated: it includes 50,000 input tokens every three months, counted from your original subscription start; unused included tokens do not roll over. Optional packs provide 100 extra input tokens (USD 5.99 U.S. base), 2 extra builds (USD 1.99 U.S. base), or US$5.99 in SI processing credit (USD 5.99 U.S. base). Actual purchase prices are localized by Apple and shown before checkout. All purchased balances never expire and require an active subscription to use. Each monthly billing period includes 10 FPGA builds (5 minutes each) and USD 3.00 of SI provider cost; unused included builds do not roll over. SI use beyond the monthly allowance consumes prepaid processing credit at 2x provider cost. When both input and processing allowances are exhausted, both types of credit are required; buying only one may not restore access. Output is capped at 50,000 tokens per three-month cycle and 9,000 tokens per SI request, including reasoning. Private storage is 1 GB; downloads are limited to 100 MB every three months. Limits still apply even with purchased credit. Nothing is charged automatically to a stored card. Usage billing may not be active yet.
            </Text>
          </View>
          {error && (
            <Text style={[styles.error, { color: '#f87171' }]}>{error}</Text>
          )}
          <Text style={[styles.featureText, { color: colors.mutedForeground }]}>
            {pkg ? `${pkg.product.priceString} per ${pkg.packageType === 'ANNUAL' ? 'year' : pkg.packageType === 'MONTHLY' ? 'month' : 'subscription period'}. ` : ''}
            Payment is charged to your store account. Subscriptions renew automatically unless canceled in your store subscription settings.
          </Text>

          {/* CTA */}
          <Pressable
            style={[
              styles.cta,
              { backgroundColor: colors.primary },
              busy && { opacity: 0.6 },
            ]}
            onPress={isSubscribed ? onRetryAccess : handlePurchase}
            disabled={busy || !!initializationError || !!accessCheckError}
            testID="subscription-purchase"
            accessibilityRole="button"
          >
            {busy && isPurchasing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.ctaText}>
                {isSubscribed ? 'Verify paid access' : 'Subscribe'}
              </Text>
            )}
          </Pressable>
          <Pressable
            onPress={handleRestore}
            disabled={busy}
            testID="subscription-restore"
            accessibilityRole="button"
            style={{ alignItems: 'center', paddingVertical: 10, opacity: busy ? 0.6 : 1 }}
          >
            {isRestoring ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <Text style={[styles.featureText, { color: colors.primary }]}>Restore purchases</Text>
            )}
          </Pressable>
          <Pressable
            onPress={handleSwitchAccount}
            disabled={isSigningOut}
            testID="subscription-switch-account"
            accessibilityRole="button"
            style={{ alignItems: 'center', paddingVertical: 10 }}
          >
            {isSigningOut ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <Text style={[styles.featureText, { color: colors.primary }]}>Sign in with another account</Text>
            )}
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    maxHeight: '92%',
    flexGrow: 0,
  },
  sheetContent: { padding: 28, paddingBottom: 40, gap: 16 },
  terms: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 },
  termsText: { fontSize: 12, lineHeight: 17 },
  closeBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 1,
    padding: 4,
  },
  header: { gap: 8 },
  title: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  features: { gap: 10 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { fontSize: 14 },
  error: { fontSize: 13, textAlign: 'center' },
  cta: {
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  ctaText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
