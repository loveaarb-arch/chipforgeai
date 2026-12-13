import React from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { getGetAccountUsageQueryKey, useGetAccountUsage } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import {
  AI_WARN_FRACTION, FINITE_REFRESH, fmtBytes, fmtDate, fmtInt, fmtMs, fmtNanosUsd, fmtUsdCents, nanos,
  nanosToCentsApprox, NANOS_PER_CENT, useBillingAccess, usagePolicy,
} from '@/lib/billing';
import { Meter, Notice, Section, SkeletonBlock, Stat, s } from '@/components/billing/ui';
import { TopUpPanel } from '@/components/billing/TopUpPanel';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSubscription } from '@/lib/revenuecat';
import { allowanceWarning } from '@/lib/allowance-warning';

export default function UsageScreen() {
  const c = useColors();
  const router = useRouter();
  const { readyUserId, isOwner } = useBillingAccess();
  const q = useGetAccountUsage({
    query: { queryKey: [...getGetAccountUsageQueryKey(), readyUserId], enabled: !!readyUserId, ...FINITE_REFRESH },
  });
  const snap = q.data;
  const a = snap?.account ?? null;
  const p = usagePolicy(snap);
  const warning = allowanceWarning(a, p);
  const { offerings } = useSubscription();
  const monthly = offerings?.current?.monthly ?? offerings?.current?.availablePackages?.find((x) => x.product.productCategory === 'SUBSCRIPTION');
  const acc = (snap?.access ?? {}) as Record<string, unknown>;
  const accStr = (k: string) => (typeof acc[k] === 'string' ? (acc[k] as string) : null);
  const aiSpent = nanos(a?.aiSpentNanos) + nanos(a?.aiReservedNanos);
  const aiBudget = p.monthlyAiBudgetCentsPerUser === null ? null : BigInt(p.monthlyAiBudgetCentsPerUser) * NANOS_PER_CENT;
  const aiCredit = nanos(a?.aiCreditNanos) - nanos(a?.aiCreditReservedNanos);
  const aiExhausted = aiBudget !== null && aiSpent >= aiBudget;
  const aiNear = aiBudget !== null && !aiExhausted && aiBudget > 0n && Number(aiSpent * 1000n / aiBudget) >= AI_WARN_FRACTION * 1000;
  const eligibility = acc.complimentaryAccess === true ? 'Owner access (verified)'
    : acc.subscribed === true ? 'Active subscription (server verified)' : 'No active subscription';

  return (
    <ScrollView style={{ backgroundColor: c.background }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 14, maxWidth: 760, width: '100%', alignSelf: 'center' }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} tintColor={c.primary} />}>
      {!readyUserId || q.isLoading ? (
        <><SkeletonBlock height={150} /><SkeletonBlock height={200} /></>
      ) : q.isError || !snap ? (
        <Section title="Usage unavailable">
          <Notice tone="error">We could not load verified usage for this account.</Notice>
          <PrimaryButton title="Retry" onPress={() => q.refetch()} />
        </Section>
      ) : (
        <>
          {!snap.enabled ? (
            <Notice tone="warn" testID="status-monitoring">
              Monitoring only. Usage billing is not active, so nothing is deducted or charged. Displayed counters are not a historical usage total.
            </Notice>
          ) : null}
          {snap.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
          {snap.enabled && !isOwner && warning ? (
            <Notice tone={warning.tone} testID="status-allowance-purchases">{warning.message}</Notice>
          ) : null}

          <Section kicker="Subscription" title="Account status">
            <View style={s.grid}>
              <Stat label="Eligibility" value={eligibility} accent={acc.subscribed === true || acc.complimentaryAccess === true} />
              <Stat label="Monthly price" value={monthly ? `${monthly.product.priceString} / month` : 'Unavailable here'} />
            </View>
            <Text style={[s.small, { color: c.mutedForeground }]} testID="text-billing-period">
              {accStr('billingPeriodStart') && accStr('billingPeriodEnd')
                ? `Current billing period ${fmtDate(accStr('billingPeriodStart') as string)} to ${fmtDate(accStr('billingPeriodEnd') as string)}.`
                : 'Billing period dates are not available from the verified subscription.'}
              {accStr('subscriptionStartedAt') ? ` Original start ${fmtDate(accStr('subscriptionStartedAt') as string)}.` : ''}
            </Text>
          </Section>

          <Section kicker="Input balance" title="Tokens available">
            {a ? (
              <>
                <View style={s.grid}>
                  <Stat label="Included remaining" value={fmtInt(a.included)} accent />
                  <Stat label="Purchased (never expire)" value={fmtInt(a.paid)} />
                  <Stat label="Reserved for pending requests" value={fmtInt(a.reservedInput)} />
                </View>
                <Meter label="Included input used this cycle" used={p.includedInput - a.included} limit={p.includedInput} format={fmtInt} />
                <Text style={[s.small, { color: c.mutedForeground }]}>
                  {fmtInt(p.includedInput)} included input tokens every {p.resetMonths} months, anchored to your original subscription start. Current cycle {fmtDate(a.cycleStart)} to {fmtDate(a.cycleEnd)}. Unused included tokens do not roll over. Every prompt, project context, system and safety call counts as input.
                </Text>
              </>
            ) : (
              <Text style={[s.body, { color: c.mutedForeground }]}>No usage account yet. It starts with your verified subscription.</Text>
            )}
          </Section>

          {a ? (
            <Section kicker="Monthly" title="FPGA builds and AI">
              <Text style={[s.small, { color: c.mutedForeground }]}>Current month {fmtDate(a.monthStart)} to {fmtDate(a.monthEnd)}.</Text>
              <Meter label="Included FPGA builds" used={a.builds} limit={p.buildsPerMonth} format={fmtInt}
                note={`Each build may run up to ${fmtMs(p.buildTimeoutMs)}. Included builds are used first.`} />
              <View style={s.grid}>
                <Stat label="Purchased builds (never expire)" value={fmtInt(a.paidBuilds)} />
                <Stat label="Extra build pack (U.S. base)" value="USD 1.99 / 2 builds" />
              </View>
              <Meter label="Included AI allowance (provider cost)" used={nanosToCentsApprox(aiSpent)} limit={p.monthlyAiBudgetCentsPerUser}
                format={(v) => fmtUsdCents(Math.round(v))} />
              {aiExhausted ? (
                <Notice tone={aiCredit > 0n ? 'warn' : 'error'} testID="status-ai-exhausted">
                  Monthly AI allowance used. Further AI use costs {p.aiOverageMultiplier}x provider cost and requires verified prepaid AI credit{aiCredit > 0n ? ', which will be used now.' : '. You have none, so AI requests stop until you buy credit or the month resets.'} Nothing is charged automatically.
                </Notice>
              ) : aiNear ? (
                <Notice tone="warn" testID="status-ai-warning">
                  You have used at least 80% of this month's AI allowance. Beyond it, AI use needs prepaid AI credit at {p.aiOverageMultiplier}x provider cost.
                </Notice>
              ) : null}
              <View style={s.grid}>
                <Stat label="AI credit available" value={fmtNanosUsd(aiCredit)} accent={aiCredit > 0n} />
                <Stat label="AI overage charged this month" value={fmtNanosUsd(nanos(a.aiChargedNanos))} />
              </View>
            </Section>
          ) : null}

          {a ? (
            <Section kicker="Per cycle" title="Output, storage and downloads">
              <Meter label="Output tokens" used={a.output + a.reservedOutput} limit={p.outputTokensPerCycle} format={fmtInt}
                note={`Includes ${fmtInt(a.reasoning)} reasoning tokens. Hard cap per 3-month cycle; purchases do not raise it.${p.maxOutputTokensPerCall ? ` Up to ${fmtInt(p.maxOutputTokensPerCall)} per reply.` : ''}`} />
              <Meter label="Private artifact storage" used={a.storedBytes + a.reservedStorageBytes} limit={p.storageBytesPerAccount} format={fmtBytes} />
              <Meter label="Downloads this cycle" used={a.downloadBytes + a.reservedDownloadBytes} limit={p.downloadBytesPerCycle} format={fmtBytes} />
            </Section>
          ) : null}

          <TopUpPanel billingEnabled={snap.enabled} />

          <Text style={[s.small, { color: c.mutedForeground, textAlign: 'center' }]}>
            The monthly subscription stays required. Prices come from the App Store. Nothing is charged automatically; extra usage needs prepaid, server-verified credit.
          </Text>
          {isOwner ? <PrimaryButton title="Owner finances" variant="secondary" onPress={() => router.push('/(app)/finances')} /> : null}
        </>
      )}
    </ScrollView>
  );
}
