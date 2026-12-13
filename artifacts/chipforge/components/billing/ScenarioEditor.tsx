import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { parseIntField, type ScenarioView } from '@/lib/billing';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Chips, Field, Section, s } from './ui';

type NumKey = Exclude<keyof ScenarioView, 'applePercent' | 'cycleMonth' | 'sharedCents'>;
const FIELDS: [NumKey, string, number][] = [
  ['subscriptionCents', 'Subscription price (cents)', 100_000],
  ['inputPerUserPerMonth', 'Input tokens / user / month', 10_000_000],
  ['outputPerUserPerMonth', 'Output tokens / user / month', 10_000_000],
  ['inputCentsPerMillion', 'Input cost (cents / 1M)', 100_000],
  ['outputCentsPerMillion', 'Output cost (cents / 1M)', 100_000],
  ['buildsPerUserPerMonth', 'Builds / user / month', 10_000],
  ['secondsPerBuild', 'Seconds per build', 3600],
  ['cpuMillis', 'CPU (millicores)', 64_000],
  ['ramMiB', 'RAM (MiB)', 131_072],
  ['storageMiBPerUser', 'Storage MiB / user', 1_000_000],
  ['transferMiBPerUser', 'Transfer MiB / user', 1_000_000],
  ['computeCentsPerMillionUnits', 'Compute cents / 1M units', Number.MAX_SAFE_INTEGER],
  ['storageMilliCentsPerGiB', 'Storage millicents / GiB', Number.MAX_SAFE_INTEGER],
  ['transferCentsPerGiB', 'Transfer cents / GiB', Number.MAX_SAFE_INTEGER],
  ['availableCreditCents', 'Available credit (cents)', 100_000_000],
];
const SHARED = ['Shared cost at 1 user (cents)', 'Shared cost at 100 users (cents)', 'Shared cost at 10,000 users (cents)'];

export function ScenarioEditor({ scenario, saving, onSave }: {
  scenario: ScenarioView; saving: boolean; onSave: (s: ScenarioView) => Promise<void>;
}) {
  const c = useColors();
  const [text, setText] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(FIELDS.map(([k]) => [k, String(scenario[k])])),
    shared0: String(scenario.sharedCents[0]), shared1: String(scenario.sharedCents[1]), shared2: String(scenario.sharedCents[2]),
  }));
  const [apple, setApple] = useState<15 | 30>(scenario.applePercent);
  const [month, setMonth] = useState<1 | 2 | 3>(scenario.cycleMonth);
  const err = (key: string, max: number) => {
    const v = parseIntField(text[key] ?? '');
    return typeof v !== 'number' || v > max ? `Whole number 0 to ${max === Number.MAX_SAFE_INTEGER ? 'max' : max.toLocaleString('en-US')}` : null;
  };
  const errors: Record<string, string | null> = Object.fromEntries([
    ...FIELDS.map(([k, , max]) => [k, err(k, max)]),
    ...[0, 1, 2].map((i) => [`shared${i}`, err(`shared${i}`, 100_000_000)]),
  ]);
  const invalid = Object.values(errors).some(Boolean);

  async function save() {
    if (invalid) return;
    const n = (k: string) => parseIntField(text[k] ?? '') as number;
    const next: ScenarioView = {
      ...scenario,
      ...Object.fromEntries(FIELDS.map(([k]) => [k, n(k)])) as Pick<ScenarioView, NumKey>,
      applePercent: apple, cycleMonth: month, sharedCents: [n('shared0'), n('shared1'), n('shared2')],
    };
    await onSave(next);
  }

  return (
    <Section kicker="Hypothetical" title="Forecast scenario">
      <Text style={[s.small, { color: c.mutedForeground }]}>These inputs drive estimates only. They are not observed usage or real bills.</Text>
      <View style={s.grid}>
        <Chips label="App Store commission" value={apple} onChange={setApple} options={[{ value: 15, label: '15%' }, { value: 30, label: '30%' }]} />
        <Chips label="Month within allowance cycle" value={month} onChange={setMonth}
          options={[{ value: 1, label: 'Month 1' }, { value: 2, label: 'Month 2' }, { value: 3, label: 'Month 3' }]} />
      </View>
      <View style={s.grid}>
        {FIELDS.map(([k, label]) => (
          <Field key={k} testID={`input-scenario-${k}`} label={label} value={text[k] ?? ''} error={errors[k]}
            onChangeText={(t) => setText((x) => ({ ...x, [k]: t }))} />
        ))}
        {SHARED.map((label, i) => (
          <Field key={label} testID={`input-scenario-shared-${i}`} label={label} value={text[`shared${i}`] ?? ''} error={errors[`shared${i}`]}
            onChangeText={(t) => setText((x) => ({ ...x, [`shared${i}`]: t }))} />
        ))}
      </View>
      <PrimaryButton title="Save scenario" onPress={save} loading={saving} disabled={invalid} />
    </Section>
  );
}
