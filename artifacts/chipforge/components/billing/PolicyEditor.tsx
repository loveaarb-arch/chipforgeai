import React, { useState } from 'react';
import { Alert, Platform, Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import {
  LIMIT_KEYS, PRODUCT_KINDS, expectedCents, fmtUsdCents, parseIntField,
  type PolicyLimitKey, type PolicyView, type ProductKind,
} from '@/lib/billing';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Field, Notice, Section, Toggle, s } from './ui';

const LABELS: Record<PolicyLimitKey, [string, string]> = {
  outputTokensPerCycle: ['Output tokens per 3-month cycle', 'Per account. Hard cap; purchases do not raise it. Default 50,000'],
  buildsPerMonth: ['Included FPGA builds per month', 'Per account monthly period. Extra pack: 2 builds, USD 1.99 U.S. base. Default 10'],
  storageBytesPerAccount: ['Artifact storage per account (bytes)', 'Total retained. Default 1,000,000,000'],
  downloadBytesPerCycle: ['Downloads per 3-month cycle (bytes)', 'Per account. Default 100,000,000'],
  monthlyAiBudgetCentsPerUser: ['Included AI provider cost per user per month (cents)', 'Above this, 2x provider cost from prepaid AI credit. Default 300'],
};

const KIND_META: Record<ProductKind, { title: string; qtyLabel: string; help: string }> = {
  input: { title: 'Input token packs', qtyLabel: 'Tokens', help: 'Approved pack: 100 tokens, USD 5.99 U.S. base; Apple sets localized prices.' },
  build: { title: 'FPGA build packs', qtyLabel: 'Builds', help: 'Approved pack: 2 builds, USD 1.99 U.S. base; Apple sets localized prices. Paid builds never expire; included builds are used first.' },
  ai: { title: 'SI processing credit packs', qtyLabel: 'USD retail cents', help: 'Approved pack: 599 USD retail credit cents. Apple localizes the purchase price; the credit quantity stays fixed. Spent on 2x processing overage only.' },
};

interface Row { key: string; productId: string; qty: string }
type Rows = Record<ProductKind, Row[]>;

function confirmAsync(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${message}`) ?? false);
  return new Promise((res) => Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel', onPress: () => res(false) },
    { text: 'Confirm', style: 'destructive', onPress: () => res(true) },
  ]));
}

function originals(p: PolicyView): Record<ProductKind, Map<string, number>> {
  return {
    input: new Map(p.topUps.map((t) => [t.productId, t.tokens])),
    build: new Map(p.buildTopUps.map((t) => [t.productId, t.builds])),
    ai: new Map(p.aiTopUps.map((t) => [t.productId, t.retailCents])),
  };
}

export function PolicyEditor({ policy, saving, onSave, catalogIssues, catalogReady }: {
  policy: PolicyView; saving: boolean; onSave: (p: PolicyView) => Promise<boolean>;
  catalogIssues: string[]; catalogReady: boolean;
}) {
  const c = useColors();
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries([
    ...LIMIT_KEYS.map((k) => [k, policy[k] === null ? '' : String(policy[k])]),
    ['maxOutputTokensPerCall', String(policy.maxOutputTokensPerCall)],
  ]));
  const [reviewed, setReviewed] = useState(policy.reviewed);
  const [rows, setRows] = useState<Rows>(() => ({
    input: policy.topUps.map((t, i) => ({ key: `i${i}`, productId: t.productId, qty: String(t.tokens) })),
    build: policy.buildTopUps.map((t, i) => ({ key: `b${i}`, productId: t.productId, qty: String(t.builds) })),
    ai: policy.aiTopUps.map((t, i) => ({ key: `a${i}`, productId: t.productId, qty: String(t.retailCents) })),
  }));
  const [seq, setSeq] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const orig = originals(policy);

  const allIds = PRODUCT_KINDS.flatMap((k) => rows[k].map((r) => ({ kind: k, key: r.key, id: r.productId.trim() })));
  const rowErrors: Record<string, { productId: string | null; qty: string | null }> = {};
  for (const k of PRODUCT_KINDS) for (const r of rows[k]) {
    const id = r.productId.trim(); const q = parseIntField(r.qty);
    const first = allIds.find((x) => x.id === id);
    rowErrors[r.key] = {
      productId: !id ? 'Store product identifier required.' : id.length > 200 ? 'Up to 200 characters.'
        : first && first.key !== r.key ? (first.kind === k ? 'Duplicate product identifier.' : 'Already mapped to another credit kind.') : null,
      qty: typeof q !== 'number' || q < 1 || q > 100_000 ? 'Whole number 1 to 100,000.' : null,
    };
  }
  const mappingsInvalid = PRODUCT_KINDS.some((k) => rows[k].length > 10) || Object.values(rowErrors).some((e) => e.productId || e.qty);
  const changedQty = PRODUCT_KINDS.flatMap((k) => rows[k].filter((r) => {
    const was = orig[k].get(r.productId.trim());
    return was !== undefined && parseIntField(r.qty) !== was;
  }).map((r) => r.productId.trim()));

  const errors: Record<string, string | null> = {};
  for (const k of LIMIT_KEYS) {
    const v = parseIntField(text[k] ?? '');
    errors[k] = v === undefined || v === 0 ? 'Enter a positive whole number, or leave empty for unset.' : null;
  }
  const mo = parseIntField(text.maxOutputTokensPerCall ?? '');
  errors.maxOutputTokensPerCall = typeof mo !== 'number' || mo < 1 || mo > 16384 ? 'Must be 1 to 16,384.' : null;
  const invalid = Object.values(errors).some(Boolean) || mappingsInvalid;
  const anyUnset = LIMIT_KEYS.some((k) => parseIntField(text[k] ?? '') === null);

  function build(enabled: boolean): PolicyView {
    const limits = Object.fromEntries(LIMIT_KEYS.map((k) => [k, parseIntField(text[k] ?? '') ?? null])) as Record<PolicyLimitKey, number | null>;
    const q = (r: Row) => parseIntField(r.qty) as number;
    // Keep every field: the server replaces the whole policy.
    return {
      ...policy, ...limits, buildTimeoutMs: 300000, aiOverageMultiplier: 2,
      topUps: rows.input.map((r) => ({ productId: r.productId.trim(), tokens: q(r) })),
      buildTopUps: rows.build.map((r) => ({ productId: r.productId.trim(), builds: q(r) })),
      aiTopUps: rows.ai.map((r) => ({ productId: r.productId.trim(), retailCents: q(r) })),
      maxOutputTokensPerCall: mo as number, reviewed, enabled,
    };
  }

  async function submit(next: PolicyView) {
    setSaveError(null);
    const ok = await onSave(next);
    if (!ok) setSaveError('The server rejected these changes. Your edits are kept; nothing was applied. Existing mapped quantities may be locked by the server.');
  }
  async function save() {
    if (invalid) return;
    if (changedQty.length) {
      const ok = await confirmAsync('Change mapped quantities?',
        `Fulfillment quantity changes for ${changedQty.join(', ')}. The server may refuse to change quantities of products already mapped. Past purchases are unchanged.`);
      if (!ok) return;
    }
    await submit(build(policy.enabled));
  }
  async function toggleActivation() {
    if (invalid) return;
    if (!policy.enabled) {
      const ok = await confirmAsync('Activate usage billing?',
        'Included allowances will be enforced, purchased input, build and AI credit will be deducted, and requests blocked when limits are reached. The server rejects activation until the store catalog and webhooks are verified.');
      if (ok) await submit(build(true));
    } else {
      const ok = await confirmAsync('Return to monitoring only?', 'Nothing is deducted or enforced. Usage continues to be observed.');
      if (ok) await submit(build(false));
    }
  }

  const state = policy.enabled ? { kicker: 'Active', tone: 'info' as const, text: 'Billing is active. Allowances are enforced and purchased credit is deducted.' }
    : !catalogReady ? { kicker: 'Store setup needed', tone: 'warn' as const, text: 'Monitoring only. No deductions or enforcement. Store products and webhooks must be verified before activation.' }
    : { kicker: 'Monitoring only', tone: 'warn' as const, text: 'Monitoring only. Usage is observed but nothing is deducted or enforced.' };

  return (
    <Section kicker={state.kicker} title="Usage policy">
      <Notice tone={state.tone} testID="status-activation">{state.text}</Notice>
      <View style={s.grid}>
        {LIMIT_KEYS.map((k) => (
          <Field key={k} testID={`input-policy-${k}`} label={LABELS[k][0]} hint={LABELS[k][1]} placeholder="Unset"
            value={text[k] ?? ''} error={errors[k]} onChangeText={(t) => setText((x) => ({ ...x, [k]: t }))} />
        ))}
        <Field testID="input-policy-maxOutputTokensPerCall" label="Max output tokens per call" hint="Default 9,000"
          value={text.maxOutputTokensPerCall ?? ''} error={errors.maxOutputTokensPerCall}
          onChangeText={(t) => setText((x) => ({ ...x, maxOutputTokensPerCall: t }))} />
      </View>
      <Text style={[s.small, { color: c.mutedForeground }]}>
        Fixed by policy: build timeout 300,000 ms (5 minutes) per build; AI overage multiplier 2x provider cost. There is no app-wide cap; limits are per user.
      </Text>

      {PRODUCT_KINDS.map((kind) => {
        const list = rows[kind]; const meta = KIND_META[kind];
        return (
          <View key={kind} style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={[s.toggleLabel, { color: c.foreground }]}>{meta.title}</Text>
            <Text style={[s.small, { color: c.mutedForeground }]}>
              Map an existing App Store consumable identifier. This does not create store products. {meta.help}
            </Text>
            {list.length === 0 ? <Text style={[s.small, { color: c.mutedForeground }]}>No mappings.</Text> : null}
            {list.map((r, i) => {
              const q = parseIntField(r.qty);
              const price = typeof q === 'number' && q >= 1 && q <= 100_000 ? fmtUsdCents(expectedCents(kind, q)) : '—';
              const upd = (patch: Partial<Row>) => setRows((x) => ({ ...x, [kind]: x[kind].map((y) => (y.key === r.key ? { ...y, ...patch } : y)) }));
              return (
                <View key={r.key} style={[s.row, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
                  <Field label={`Product ID ${i + 1}`} keyboardType="default" testID={`input-${kind}-id-${i}`} maxLength={200}
                    value={r.productId} error={rowErrors[r.key]?.productId} onChangeText={(v) => upd({ productId: v })} />
                  <Field label={`${meta.qtyLabel} ${i + 1}`} testID={`input-${kind}-qty-${i}`} value={r.qty} error={rowErrors[r.key]?.qty}
                    hint={`Store price ${price}${changedQty.includes(r.productId.trim()) ? ' · quantity changed' : ''}`}
                    onChangeText={(v) => upd({ qty: v })} />
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove mapping ${r.productId || i + 1}`} hitSlop={10}
                    testID={`button-remove-${kind}-${i}`} style={{ paddingTop: 30 }}
                    onPress={() => setRows((x) => ({ ...x, [kind]: x[kind].filter((y) => y.key !== r.key) }))}>
                    <Feather name="x" size={16} color={c.mutedForeground} />
                  </Pressable>
                </View>
              );
            })}
            <Pressable accessibilityRole="button" testID={`button-add-${kind}`} disabled={list.length >= 10}
              accessibilityState={{ disabled: list.length >= 10 }}
              onPress={() => { setSeq((n) => n + 1); setRows((x) => ({ ...x, [kind]: [...x[kind], { key: `n${seq}`, productId: '', qty: kind === 'ai' ? '500' : '100' }] })); }}>
              <Text style={{ color: list.length >= 10 ? c.mutedForeground : c.primary, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 }}>
                {list.length >= 10 ? 'Maximum 10 mappings' : 'Add mapping'}
              </Text>
            </Pressable>
          </View>
        );
      })}

      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[s.toggleLabel, { color: c.foreground }]}>
          Activation gates {catalogReady ? '(catalog ready)' : '(store setup needed)'}
        </Text>
        {catalogIssues.length === 0 ? <Notice>No outstanding catalog gates reported by the server.</Notice>
          : catalogIssues.map((i) => <Notice key={i} tone="warn">{i}</Notice>)}
      </View>
      <Toggle testID="checkbox-reviewed" label="I reviewed every allowance above" value={reviewed} onChange={setReviewed}
        description="Required before activation. Allowances limit per-user app usage only; they do not cap your overall hosting bill." />
      {saveError ? <Notice tone="error" testID="status-policy-error">{saveError}</Notice> : null}
      {saving ? <Text accessibilityLiveRegion="polite" style={[s.small, { color: c.mutedForeground }]}>Saving policy…</Text> : null}
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <PrimaryButton title="Save policy" onPress={save} loading={saving} disabled={invalid} style={{ flexGrow: 1 }} />
        <PrimaryButton title={policy.enabled ? 'Disable billing' : 'Activate billing'} variant={policy.enabled ? 'destructive' : 'secondary'}
          onPress={toggleActivation} disabled={saving || invalid || (!policy.enabled && (anyUnset || !reviewed))} style={{ flexGrow: 1 }} />
      </View>
      {!policy.enabled && (anyUnset || !reviewed) ? (
        <Text style={[s.small, { color: c.mutedForeground }]}>Set every allowance and confirm review to enable activation.</Text>
      ) : null}
    </Section>
  );
}
