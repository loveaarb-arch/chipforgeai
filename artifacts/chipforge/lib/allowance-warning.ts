/** Pure warning logic shared by the workspace, usage page and checkout. */
interface Account {
  included: number; paid: number; reservedInput: number;
  output: number; reservedOutput: number;
  aiSpentNanos: string; aiReservedNanos: string;
  aiCreditNanos: string; aiCreditReservedNanos: string;
}
interface Policy {
  includedInput: number; resetMonths: number;
  monthlyAiBudgetCentsPerUser: number | null;
  outputTokensPerCycle: number | null;
}
export interface AllowanceWarning { message: string; tone: 'warn' | 'error' }
const nanos = (value: string) => {
  try { return BigInt(value); } catch { return 0n; }
};

export function allowanceWarning(a: Account | null | undefined, p: Policy): AllowanceWarning | null {
  if (!a) return null;
  if (p.outputTokensPerCycle !== null && a.output + a.reservedOutput >= p.outputTokensPerCycle) {
    return { tone: 'error', message: 'Your 3-month output-token allowance is used or reserved. Wait for its reset; buying input tokens or SI processing credit does not increase the output limit.' };
  }
  const remaining = Math.max(0, a.included - a.reservedInput);
  const inputExhausted = remaining === 0;
  const inputNear = p.includedInput > 0 && remaining * 5 <= p.includedInput;
  const aiLimit = p.monthlyAiBudgetCentsPerUser === null ? null : BigInt(p.monthlyAiBudgetCentsPerUser) * 10_000_000n;
  const aiUsed = nanos(a.aiSpentNanos) + nanos(a.aiReservedNanos);
  const aiExhausted = aiLimit !== null && aiUsed >= aiLimit;
  const aiNear = aiLimit !== null && aiLimit > 0n && aiUsed * 5n >= aiLimit * 4n;
  if (!inputNear && !inputExhausted && !aiNear && !aiExhausted) return null;

  const missingInput = inputExhausted && a.included + a.paid - a.reservedInput <= 0;
  const missingProcessing = aiExhausted && nanos(a.aiCreditNanos) - nanos(a.aiCreditReservedNanos) <= 0n;
  const status = [
    inputExhausted ? `Your included ${p.resetMonths}-month input-token allowance is used or reserved.`
      : inputNear ? `Your included ${p.resetMonths}-month input-token allowance is at least 80% used or reserved.` : '',
    aiExhausted ? 'Your included monthly SI processing allowance is used or reserved.'
      : aiNear ? 'Your included monthly SI processing allowance is at least 80% used or reserved.' : '',
  ].filter(Boolean).join(' ');
  const action = missingInput && missingProcessing
    ? 'To continue, buy BOTH extra input tokens AND SI processing credit. Buying only one will not restore access.'
    : missingInput ? 'To continue, buy extra input tokens. Processing credit is also required once your monthly processing allowance is exhausted.'
    : missingProcessing ? 'To continue, buy SI processing credit. Extra input tokens are also required once your included input allowance is exhausted.'
    : inputExhausted || aiExhausted ? 'Your existing purchased balances will be used for extra usage; requests still require enough credit for their full cost.'
    : 'After both included allowances are exhausted, extra SI use requires BOTH input-token credit AND processing credit.';
  return { tone: missingInput || missingProcessing ? 'error' : 'warn',
    message: `${status} ${action} These are separate purchases. Existing purchased credit is used first for overages. Nothing is charged automatically. Output and other limits still apply.` };
}
