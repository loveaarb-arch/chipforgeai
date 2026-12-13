import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowanceWarning } from './allowance-warning';

const policy = { includedInput: 50_000, resetMonths: 3, monthlyAiBudgetCentsPerUser: 300, outputTokensPerCycle: 50_000 };
const account = { included: 50_000, paid: 0, reservedInput: 0, output: 0, reservedOutput: 0,
  aiSpentNanos: '0', aiReservedNanos: '0', aiCreditNanos: '0', aiCreditReservedNanos: '0' };

test('no warning while both allowances have room', () => {
  assert.equal(allowanceWarning(account, policy), null);
  assert.equal(allowanceWarning(null, policy), null);
});
test('quarterly input warns at exactly 80%, including reservations', () => {
  assert.equal(allowanceWarning({ ...account, included: 10_001 }, policy), null);
  assert.match(allowanceWarning({ ...account, included: 10_001, reservedInput: 1 }, policy)!.message, /3-month.*80%/);
});
test('monthly processing warns at exactly 80%, including reservations', () => {
  assert.equal(allowanceWarning({ ...account, aiSpentNanos: '2399999999' }, policy), null);
  assert.match(allowanceWarning({ ...account, aiSpentNanos: '2399999999', aiReservedNanos: '1' }, policy)!.message, /monthly.*80%/);
});
test('when both allowances are exhausted both purchases are explained before checkout', () => {
  const w = allowanceWarning({ ...account, included: 0, aiSpentNanos: '3000000000' }, policy)!;
  assert.equal(w.tone, 'error');
  assert.match(w.message, /buy BOTH extra input tokens AND SI processing credit/);
  assert.match(w.message, /Buying only one will not restore access/);
});
test('only missing input credit is requested when processing is funded', () => {
  const w = allowanceWarning({ ...account, included: 0, aiSpentNanos: '3000000000', aiCreditNanos: '5990000000' }, policy)!;
  assert.match(w.message, /To continue, buy extra input tokens/);
  assert.doesNotMatch(w.message, /buy BOTH/);
});
test('only missing processing credit is requested when input is funded', () => {
  const w = allowanceWarning({ ...account, included: 0, paid: 100, aiSpentNanos: '3000000000' }, policy)!;
  assert.match(w.message, /To continue, buy SI processing credit/);
  assert.doesNotMatch(w.message, /buy BOTH/);
});
test('existing purchased balances avoid unnecessary purchase instructions', () => {
  const w = allowanceWarning({ ...account, included: 0, paid: 100, aiSpentNanos: '3000000000', aiCreditNanos: '5990000000' }, policy)!;
  assert.equal(w.tone, 'warn');
  assert.match(w.message, /existing purchased balances/);
  assert.doesNotMatch(w.message, /To continue, buy/);
});
test('reserved paid balances do not imply available credit', () => {
  const w = allowanceWarning({ ...account, included: 0, paid: 100, reservedInput: 100,
    aiSpentNanos: '3000000000', aiCreditNanos: '1', aiCreditReservedNanos: '1' }, policy)!;
  assert.match(w.message, /buy BOTH/);
});
test('hard output cap never promises that purchases restore access', () => {
  const w = allowanceWarning({ ...account, included: 0, output: 49_999, reservedOutput: 1, aiSpentNanos: '3000000000' }, policy)!;
  assert.match(w.message, /buying input tokens or SI processing credit does not increase/);
  assert.doesNotMatch(w.message, /To continue, buy/);
});
test('a zero processing allowance is exhausted; a null allowance is not', () => {
  assert.match(allowanceWarning(account, { ...policy, monthlyAiBudgetCentsPerUser: 0 })!.message, /buy SI processing credit/);
  assert.equal(allowanceWarning(account, { ...policy, monthlyAiBudgetCentsPerUser: null }), null);
});
