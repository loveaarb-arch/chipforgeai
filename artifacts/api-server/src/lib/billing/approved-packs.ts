/** Owner-approved USD base packs. Apple sets the actual localized purchase price. */
export const APPROVED_PACKS = [
  { productId: "chipforge.input_tokens_100", kind: "input", quantity: 100, usdCents: 599 },
  { productId: "chipforge.builds_2", kind: "build", quantity: 2, usdCents: 199 },
  { productId: "chipforge.processing_credit_599", kind: "ai", quantity: 599, usdCents: 599 },
] as const;

export function approvedPack(productId: string, kind: string, quantity: number) {
  return APPROVED_PACKS.find(p => p.productId === productId && p.kind === kind && p.quantity === quantity);
}
