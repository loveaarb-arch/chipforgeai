import React, { useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetOwnerFinancesQueryKey, getGetUsageProductsQueryKey, useAddOwnerExpense, useDeleteOwnerExpense, useGetOwnerFinances,
  useReconcileOwnerUsage, useUpdateOwnerBillingSettings,
} from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';
import {
  FINITE_REFRESH, errorMessage, fmtBytes, fmtInt, fmtMs, fmtUsdCents, ownerFinances, productLabel, useBillingAccess,
  type ExpenseView, type PolicyView, type ScenarioView,
} from '@/lib/billing';
import { Notice, Section, SkeletonBlock, Stat, s } from '@/components/billing/ui';
import { PolicyEditor } from '@/components/billing/PolicyEditor';
import { ScenarioEditor } from '@/components/billing/ScenarioEditor';
import { ForecastTable } from '@/components/billing/ForecastTable';
import { ExpensesPanel } from '@/components/billing/ExpensesPanel';
import { ReconcilePanel, type ReconcileInput } from '@/components/billing/ReconcilePanel';
import { PrimaryButton } from '@/components/PrimaryButton';

export default function FinancesScreen() {
  const c = useColors();
  const qc = useQueryClient();
  const { readyUserId, isOwner } = useBillingAccess();
  const key = [...getGetOwnerFinancesQueryKey(), readyUserId];
  const q = useGetOwnerFinances({ query: { queryKey: key, enabled: !!readyUserId && isOwner, ...FINITE_REFRESH } });
  const update = useUpdateOwnerBillingSettings();
  const addExpense = useAddOwnerExpense();
  const delExpense = useDeleteOwnerExpense();
  const reconcile = useReconcileOwnerUsage();
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const view = ownerFinances(q.data);
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  if (!isOwner) return <Redirect href="/(app)" />;

  async function run(fn: () => Promise<unknown>, ok: string, fail: string) {
    setMsg(null);
    try { await fn(); setMsg({ tone: 'info', text: ok }); await refresh(); return true; }
    catch (e) { setMsg({ tone: 'error', text: errorMessage(e, fail) }); return false; }
  }
  const savePolicy = async (policy: PolicyView) => {
    const ok = await run(() => update.mutateAsync({ data: { policy } }), 'Policy saved.', 'Policy was not saved.');
    if (ok) await qc.invalidateQueries({ queryKey: getGetUsageProductsQueryKey() });
    return ok;
  };
  const saveScenario = async (scenario: ScenarioView) => {
    await run(() => update.mutateAsync({ data: { scenario } }), 'Scenario saved. Forecasts updated.', 'Scenario was not saved.');
  };
  const onAdd = (e: ExpenseView) => run(() => addExpense.mutateAsync({ data: { ...e } }), 'Expense recorded.', 'Expense was not saved.');
  const onDelete = (id: string) => { void run(() => delExpense.mutateAsync({ expenseId: id }), 'Expense deleted.', 'Expense was not deleted.'); };
  const onReconcile = (r: ReconcileInput) => run(() => reconcile.mutateAsync({ data: { ...r } }),
    'Owner-entered evidence recorded.', 'Evidence was rejected.');

  const o = view?.observed ?? {};
  const num = (k: string) => (typeof o[k] === 'number' ? (o[k] as number) : null);
  const str = (k: string) => (typeof o[k] === 'string' || typeof o[k] === 'number' ? String(o[k]) : '—');

  return (
    <KeyboardAwareScrollViewCompat style={{ backgroundColor: c.background }} keyboardShouldPersistTaps="handled" bottomOffset={24}
      contentContainerStyle={{ padding: 16, paddingBottom: 60, gap: 14, maxWidth: 900, width: '100%', alignSelf: 'center' }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} tintColor={c.primary} />}>
      {!readyUserId || q.isLoading ? (
        <><SkeletonBlock height={140} /><SkeletonBlock height={260} /></>
      ) : q.isError || !view ? (
        <Section title="Finances unavailable">
          <Notice tone="error">{errorMessage(q.error, 'Owner finances could not be loaded.')}</Notice>
          <PrimaryButton title="Retry" onPress={() => q.refetch()} />
        </Section>
      ) : (
        <>
          {msg ? <Notice tone={msg.tone} testID="status-finances">{msg.text}</Notice> : null}
          {view.notices.map((n) => <Notice key={n} tone="warn">{n}</Notice>)}

          <Section kicker="Observed" title="Recorded usage">
            <Text style={[s.small, { color: c.mutedForeground }]}>Server-recorded counters. Provenance: {str('provenance')}.</Text>
            <View style={s.grid}>
              <Stat label="Accounts" value={fmtInt(num('accounts'))} />
              <Stat label="Input tokens" value={fmtInt(num('input'))} />
              <Stat label="Output tokens" value={fmtInt(num('output'))} />
              <Stat label="Reasoning tokens" value={fmtInt(num('reasoning'))} />
              <Stat label="AI cost (USD est.)" value={str('aiCostUsd')} accent />
              <Stat label="Purchase revenue (USD)" value={str('purchaseRevenueUsd')} accent />
              <Stat label="Paid input sold (net refunds)" value={fmtInt(num('paidInputTokensPurchased'))} />
              <Stat label="Paid input remaining" value={fmtInt(num('paidInputTokensRemaining'))} />
              <Stat label="AI cost in active billing periods" value={`USD ${str('aiSpentUsd')}`} />
              <Stat label="AI reserved" value={`USD ${str('aiReservedUsd')}`} />
              <Stat label="FPGA builds" value={fmtInt(num('builds'))} />
              <Stat label="Build runtime" value={fmtMs(num('runtimeMs'))} />
              <Stat label="Downloads" value={fmtBytes(num('downloadBytes'))} />
              <Stat label="Stored" value={fmtBytes(num('storedBytes'))} />
            </View>
          </Section>

          <ReconcilePanel events={view.unresolved} saving={reconcile.isPending} onSubmit={onReconcile} />

          <Section kicker="Store" title="Credit catalog">
            <Text style={[s.small, { color: c.mutedForeground }]}>
              {view.catalog.ready ? 'Ready.' : 'Not ready.'} {view.catalog.products.map((p) => `${p.productId}: ${productLabel(p.kind, p.quantity)}, ${fmtUsdCents(p.usdCents)}`).join(' · ')}
            </Text>
            {view.catalog.issues.map((i) => <Notice key={i} tone="warn">{i}</Notice>)}
          </Section>

          <PolicyEditor key={`p-${JSON.stringify(view.policy)}`} policy={view.policy} saving={update.isPending} onSave={savePolicy}
            catalogIssues={view.catalog.issues} catalogReady={view.catalog.ready} />
          <ScenarioEditor key={`s-${JSON.stringify(view.scenario)}`} scenario={view.scenario} saving={update.isPending} onSave={saveScenario} />
          <ForecastTable rows={view.forecasts} />
          <ExpensesPanel expenses={view.expenses} adding={addExpense.isPending}
            deletingId={delExpense.isPending ? delExpense.variables?.expenseId ?? null : null} onAdd={onAdd} onDelete={onDelete} />
        </>
      )}
    </KeyboardAwareScrollViewCompat>
  );
}
