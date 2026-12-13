/** Apple StoreKit, not a client-entered price or FX conversion, supplies checkout prices. */
export const APPROVED_PACKS = [
  { productId: 'chipforge.input_tokens_100', kind: 'input', quantity: 100, usdCents: 599 },
  { productId: 'chipforge.builds_2', kind: 'build', quantity: 2, usdCents: 199 },
  { productId: 'chipforge.processing_credit_599', kind: 'ai', quantity: 599, usdCents: 599 },
] as const;
export function storeOfferProblem(
  server: { productId: string; kind: string; quantity: number; usdCents: number },
  store: { identifier: string; currencyCode: string; price: number; priceString: string } | undefined,
): string | null {
  const approved = APPROVED_PACKS.find(p => p.productId === server.productId &&
    p.kind === server.kind && p.quantity === server.quantity && p.usdCents === server.usdCents);
  if (!approved) return 'This product does not match an approved credit pack.';
  if (!store || store.identifier !== server.productId) return 'Not available from the installed store.';
  if (!/^[A-Z]{3}$/.test(store.currencyCode) || !Number.isFinite(store.price) ||
    store.price <= 0 || !store.priceString?.trim()) return 'The App Store price is unavailable. Please retry.';
  return null;
}
