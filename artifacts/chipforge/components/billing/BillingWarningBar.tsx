import React from 'react';
import { Pressable, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { getGetAccountUsageQueryKey, useGetAccountUsage } from '@workspace/api-client-react';
import { FINITE_REFRESH, usagePolicy, useBillingAccess } from '@/lib/billing';
import { allowanceWarning } from '@/lib/allowance-warning';
import { useColors } from '@/hooks/useColors';

/** Visible in the workspace as well as the usage screen; never authorizes payment. */
export function BillingWarningBar() {
  const { readyUserId, isOwner } = useBillingAccess();
  const c = useColors();
  const router = useRouter();
  const q = useGetAccountUsage({
    query: { queryKey: [...getGetAccountUsageQueryKey(), readyUserId],
      enabled: !!readyUserId && !isOwner, ...FINITE_REFRESH },
  });
  const warning = allowanceWarning(q.data?.account, usagePolicy(q.data));
  if (!q.data?.enabled || isOwner || !warning) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Review allowance warning and required extra purchases"
      testID="billing-budget-warning" onPress={() => router.push('/(app)/usage')}
      style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: c.card,
        borderBottomWidth: 1, borderBottomColor: c.warning }}>
      <Text accessibilityLiveRegion="polite" style={{ color: c.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
        {warning.message} Tap to review balances and credit packs.
      </Text>
    </Pressable>
  );
}
