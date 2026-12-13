import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPROVED_PACKS, storeOfferProblem } from './store-offer';

for (const pack of APPROVED_PACKS) {
  for (const [currencyCode, price, priceString] of [
    ['USD', pack.usdCents / 100, '$5.99'],
    ['USD', 6.99, 'US$6.99'],
    ['EUR', 6.99, '6,99 €'],
    ['AUD', 9.99, 'A$9.99'],
    ['JPY', 900, '¥900'],
    ['KWD', 1.799, 'KD 1.799'],
  ] as const) {
    test(`${pack.kind}: native ${currencyCode} quote is accepted without FX or quantity changes`, () => {
      assert.equal(storeOfferProblem(pack, { identifier: pack.productId, currencyCode, price, priceString }), null);
    });
  }
}
test('unknown SKUs, changed credit quantities, changed base definitions, mismatched products are rejected', () => {
  const pack = APPROVED_PACKS[0];
  const store = { identifier: pack.productId, currencyCode: 'USD', price: 5.99, priceString: '$5.99' };
  assert.ok(storeOfferProblem({ ...pack, productId: 'unapproved' }, store));
  assert.ok(storeOfferProblem({ ...pack, quantity: 101 }, store));
  assert.ok(storeOfferProblem({ ...pack, kind: 'ai' }, store));
  assert.ok(storeOfferProblem({ ...pack, usdCents: 500 }, store));
  assert.ok(storeOfferProblem(pack, { ...store, identifier: 'different' }));
});
test('missing and invalid native prices fail closed', () => {
  const pack = APPROVED_PACKS[0];
  const store = { identifier: pack.productId, currencyCode: 'EUR', price: 6.99, priceString: '6,99 €' };
  assert.ok(storeOfferProblem(pack, undefined));
  for (const price of [0, -1, NaN, Infinity]) assert.ok(storeOfferProblem(pack, { ...store, price }));
  assert.ok(storeOfferProblem(pack, { ...store, currencyCode: '' }));
  assert.ok(storeOfferProblem(pack, { ...store, priceString: '' }));
});
