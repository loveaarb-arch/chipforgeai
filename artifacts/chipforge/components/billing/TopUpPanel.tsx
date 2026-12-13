import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountUsageQueryKey, getGetUsageProductsQueryKey,
  useGetUsageProducts, useReconcileUsagePurchases, useGetAccountUsage,
} from '@workspace/api-client-react';
import type { PurchasesStoreProduct } from 'react-native-purchases';
import { useColors } from '@/hooks/useColors';
import { useSubscription } from '@/lib/revenuecat';
import {
  FINITE_REFRESH, PRODUCT_KINDS, errorMessage,
  productCatalog, productLabel, usagePolicy, useBillingAccess, type ProductKind, type ServerProduct,
} from '@/lib/billing';
import { allowanceWarning } from '@/lib/allowance-warning';
import { storeOfferProblem } from '@/lib/store-offer';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Notice, Section, SkeletonBlock, s } from './ui';

const KIND_COPY: Record<ProductKind, string> = {
  input: '100 extra input tokens per pack. Used only after included input. Processing credit is a separate purchase.',
  build: '2 extra FPGA builds per pack. Never expire; included monthly builds are used first.',
  ai: 'US$5.99 in SI processing credit per pack. Covers US$2.995 in processing cost beyond the US$3.00 monthly allowance. Input tokens are separate.',
};

interface Offer { server: ServerProduct; store: PurchasesStoreProduct | null; problem: string | null }

function validate(server: ServerProduct, store: PurchasesStoreProduct | undefined): Offer {
  return { server, store: store ?? null, problem: storeOfferProblem(server, store) };
}

export function TopUpPanel({ billingEnabled }: { billingEnabled: boolean }) {
  const c = useColors();
  const qc = useQueryClient();
  const { readyUserId, isSubscribed, isOwner } = useBillingAccess();
  const sub = useSubscription();
  const usageQ = useGetAccountUsage({
    query: { queryKey: [...getGetAccountUsageQueryKey(), readyUserId], enabled: !!readyUserId, ...FINITE_REFRESH },
  });
  const warning = billingEnabled && !isOwner ? allowanceWarning(usageQ.data?.account, usagePolicy(usageQ.data)) : null;
  const [confirm, setConfirm] = useState<Offer | null>(null);
  const [status, setStatus] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const productsQ = useGetUsageProducts({
    query: { queryKey: [...getGetUsageProductsQueryKey(), readyUserId], enabled: !!readyUserId, ...FINITE_REFRESH, refetchInterval: false },
  });
  const catalog = productCatalog(productsQ.data);
  const ids = catalog.products.map((p) => p.productId);
  const storeQ = useQuery({
    queryKey: ['revenuecat', readyUserId, 'usage-products', ids.join('|')],
    queryFn: () => sub.loadUsageProducts(ids),
    enabled: !!readyUserId && sub.storeAvailable && catalog.ready && ids.length > 0,
    staleTime: 300_000, retry: 1,
  });
  const reconcile = useReconcileUsagePurchases();

  const offers = catalog.products.map((p) => validate(p, storeQ.data?.find((x) => x.identifier === p.productId)));
  const blockers = [
    !isSubscribed && 'An active monthly subscription is required to buy credit.',
    !billingEnabled && 'Usage billing is not active yet. Credit cannot be bought while metering is monitoring only.',
    !catalog.ready && 'The credit catalog is not ready.',
    !sub.storeAvailable && 'Purchases are only available in the installed App Store build.',
  ].filter(Boolean) as string[];
  const canBuy = blockers.length === 0;

  async function syncServer(prefix: string) {
    const result = await reconcile.mutateAsync();
    void result;
    await qc.invalidateQueries({ queryKey: [...getGetAccountUsageQueryKey(), readyUserId] });
    setStatus({ tone: 'info', text: `${prefix} Your balance shows only purchases the server has verified with the store.` });
  }

  async function buy(offer: Offer) {
    if (!offer.store || offer.problem || !canBuy) return;
    setBusy(true); setStatus(null);
    try {
      await sub.purchaseUsageProduct(offer.store);
      setConfirm(null);
      await syncServer('Purchase submitted.');
    } catch (e) {
      setConfirm(null);
      if ((e as { userCancelled?: boolean })?.userCancelled) return;
      setStatus({ tone: 'error', text: errorMessage(e, 'Purchase could not be completed. You were not charged by Chip Forge SI.') });
    } finally { setBusy(false); }
  }

  async function refreshPending() {
    setBusy(true); setStatus(null);
    try { await syncServer('Checked for pending purchases.'); }
    catch (e) { setStatus({ tone: 'error', text: errorMessage(e, 'Could not check pending purchases. Please try again.') }); }
    finally { setBusy(false); }
  }

  async function restoreAll() {
    setBusy(true); setStatus(null);
    try {
      await sub.restore();
      await syncServer('Restore complete.');
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e, 'Restore failed. Please try again.') });
    } finally { setBusy(false); }
  }

  return (
    <Section kicker="Prepaid credit" title="Credit packs" right={
      <Pressable testID="button-restore-tokens" accessibilityRole="button" onPress={restoreAll} disabled={busy || !sub.storeAvailable}
        style={{ opacity: busy || !sub.storeAvailable ? 0.4 : 1, paddingVertical: 4 }}>
        <Text style={{ color: c.primary, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 }}>Restore</Text>
      </Pressable>
    }>
      <Text style={[s.body, { color: c.mutedForeground }]}>
        One-time purchases that never expire. No renewals, no debt, no automatic charges to a stored card. Included allowances are always used first. When both included input and the monthly AI allowance are exhausted, a request uses input credit and AI credit together. Output (50,000 per 3-month cycle), storage, download and build timeout limits still apply with purchased credit.
      </Text>
      {blockers.map((b) => <Notice key={b} tone="warn">{b}</Notice>)}
      {warning ? <Notice tone={warning.tone} testID="status-topup-allowance">{warning.message}</Notice> : null}
      {catalog.issues.map((b) => <Notice key={b} tone="warn">{b}</Notice>)}
      <Pressable testID="button-refresh-pending" accessibilityRole="button" accessibilityState={{ disabled: busy, busy }}
        disabled={busy || !readyUserId} onPress={refreshPending} style={{ opacity: busy ? 0.5 : 1, alignSelf: 'flex-start', paddingVertical: 4 }}>
        <Text style={{ color: c.primary, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 }}>
          {reconcile.isPending ? 'Checking pending purchases…' : 'Refresh pending purchases'}
        </Text>
      </Pressable>
      {status ? <Notice tone={status.tone} testID="status-topup">{status.text}</Notice> : null}
      {productsQ.isLoading ? <SkeletonBlock height={70} /> : productsQ.isError ? (
        <Notice tone="error">Could not load credit packs. <Text onPress={() => productsQ.refetch()} style={{ color: c.primary }}>Retry</Text></Notice>
      ) : offers.length === 0 ? (
        <Text style={[s.small, { color: c.mutedForeground }]}>Credit packs need store configuration before they can be offered. Checkout is not available yet.</Text>
      ) : (
        <View style={{ gap: 14 }}>
          {PRODUCT_KINDS.map((kind) => {
            const list = offers.filter((o) => o.server.kind === kind);
            if (!list.length) return null;
            return (
              <View key={kind} style={{ gap: 8 }}>
                <Text style={[s.small, { color: c.mutedForeground }]}>{KIND_COPY[kind]}</Text>
                <View style={s.grid}>
                  {list.map((o) => {
                    const disabled = !canBuy || !!o.problem || busy;
                    return (
                      <Pressable key={o.server.productId} testID={`button-pack-${o.server.productId}`} accessibilityRole="button"
                        accessibilityState={{ disabled }} disabled={disabled} onPress={() => setConfirm(o)}
                        accessibilityLabel={`${productLabel(kind, o.server.quantity)} for ${o.store && !o.problem ? o.store.priceString : 'price unavailable'}`}
                        style={[s.stat, { borderColor: disabled ? c.border : c.primary, opacity: disabled ? 0.55 : 1 }]}>
                        <Text style={[s.statValue, { color: c.foreground }]}>{productLabel(kind, o.server.quantity)}</Text>
                        <Text style={[s.mono, { color: c.primary }]}>{o.store && !o.problem ? o.store.priceString : 'Price unavailable'}</Text>
                        {o.problem && sub.storeAvailable && !storeQ.isLoading ? <Text style={[s.small, { color: c.warning }]}>{o.problem}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      )}

      <Modal visible={!!confirm} transparent animationType="fade" onRequestClose={() => !busy && setConfirm(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View accessibilityViewIsModal style={[s.section, { backgroundColor: c.card, borderColor: c.border, maxWidth: 440, width: '100%', alignSelf: 'center' }]}>
            <Text accessibilityRole="header" style={[s.title, { color: c.foreground }]}>Confirm purchase</Text>
            {warning ? <Notice tone={warning.tone} testID="status-checkout-allowance">{warning.message}</Notice> : null}
            {confirm ? (
              <>
                <Text style={[s.body, { color: c.foreground }]}>
                  Item: {productLabel(confirm.server.kind, confirm.server.quantity)}{'\n'}
                  Price: {confirm.store?.priceString} (one-time charge by Apple){'\n'}
                  {KIND_COPY[confirm.server.kind]}
                </Text>
                <Text style={[s.small, { color: c.foreground }]} testID="text-purchase-consent">
                  By buying, you authorize Chip Forge SI to consume your purchased credit: input credit for input beyond your included allowance, build credit for builds beyond your monthly allowance, and AI credit for AI usage above your monthly allowance at 2x provider cost. When both input and AI allowances are exhausted, both charges apply to the same request. Nothing is charged automatically to any stored card; when credit runs out, requests stop until you buy more. Output, storage, download and build timeout limits still apply.
                </Text>
                <Text style={[s.small, { color: c.mutedForeground }]}>
                  Your balance updates only after the server verifies the purchase with the store.
                </Text>
              </>
            ) : null}
            <View style={s.row}>
              <PrimaryButton title={`Buy for ${confirm?.store?.priceString ?? ''}`} testID="button-confirm-purchase"
                onPress={() => confirm && buy(confirm)} loading={busy} style={{ flex: 1 }} />
              <PrimaryButton title="Cancel" variant="secondary" onPress={() => setConfirm(null)} disabled={busy} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </Section>
  );
}
