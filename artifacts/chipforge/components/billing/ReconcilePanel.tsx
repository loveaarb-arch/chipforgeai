import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { fmtDate, fmtInt, parseIntField, type UnresolvedEvent } from '@/lib/billing';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Field, Notice, Section, s } from './ui';

export interface ReconcileInput { eventId: string; input: number; output: number; reasoning: number; cached: number; evidence: string }

const n = (v: unknown) => (typeof v === 'number' ? fmtInt(v) : '—');

function ReconcileForm({ event, saving, onSubmit }: { event: UnresolvedEvent; saving: boolean; onSubmit: (r: ReconcileInput) => void }) {
  const c = useColors();
  const [t, setT] = useState({ input: '', output: '', reasoning: '0', cached: '0', evidence: '' });
  const v = { input: parseIntField(t.input), output: parseIntField(t.output), reasoning: parseIntField(t.reasoning), cached: parseIntField(t.cached) };
  const errs = {
    input: typeof v.input === 'number' ? null : 'Required whole number',
    output: typeof v.output === 'number' ? null : 'Required whole number',
    reasoning: typeof v.reasoning === 'number' && typeof v.output === 'number' && v.reasoning > v.output ? 'Cannot exceed output' : typeof v.reasoning === 'number' ? null : 'Whole number',
    cached: typeof v.cached === 'number' && typeof v.input === 'number' && v.cached > v.input ? 'Cannot exceed input' : typeof v.cached === 'number' ? null : 'Whole number',
    evidence: t.evidence.trim().length >= 8 ? null : 'Provider request ID or dashboard reference required.',
  };
  const invalid = Object.values(errs).some(Boolean);
  const set = (k: keyof typeof t) => (x: string) => setT((p) => ({ ...p, [k]: x }));
  return (
    <View style={{ gap: 10 }}>
      <View style={s.grid}>
        <Field label="Input tokens" value={t.input} onChangeText={set('input')} error={t.input ? errs.input : null} />
        <Field label="Output tokens" value={t.output} onChangeText={set('output')} error={t.output ? errs.output : null} />
        <Field label="Reasoning tokens" value={t.reasoning} onChangeText={set('reasoning')} error={errs.reasoning} />
        <Field label="Cached input tokens" value={t.cached} onChangeText={set('cached')} error={errs.cached} />
      </View>
      <Field label="Provider evidence" keyboardType="default" multiline maxLength={500} value={t.evidence} onChangeText={set('evidence')}
        error={t.evidence ? errs.evidence : null} hint="Paste the provider usage record reference. Never paste prompt text." />
      <Text style={[s.small, { color: c.warning }]}>Recorded as owner-entered provenance, not provider verified.</Text>
      <PrimaryButton title="Submit evidence" loading={saving} disabled={invalid} onPress={() => onSubmit({
        eventId: event.id, input: v.input as number, output: v.output as number, reasoning: v.reasoning as number,
        cached: v.cached as number, evidence: t.evidence.trim(),
      })} />
    </View>
  );
}

export function ReconcilePanel({ events, saving, onSubmit }: { events: UnresolvedEvent[]; saving: boolean; onSubmit: (r: ReconcileInput) => Promise<boolean> }) {
  const c = useColors();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section kicker="Needs attention" title={`Unresolved requests (${events.length})`}>
      <Text style={[s.small, { color: c.mutedForeground }]}>
        Reservations stay held until actual provider usage is entered. There is no release or settle-without-evidence option.
      </Text>
      {events.length === 0 ? <Notice>No unresolved requests.</Notice> : events.map((e) => {
        const reason = typeof e.data.reason === 'string' ? e.data.reason : null;
        const canResolve = e.kind === 'ai' && e.status === 'unknown';
        return (
          <View key={e.id} style={[s.stat, { borderColor: c.border, gap: 6 }]}>
            <Text style={[s.mono, { color: c.foreground }]}>{e.kind} · {e.status} · {fmtDate(e.createdAt)}</Text>
            <Text style={[s.small, { color: c.mutedForeground }]} selectable>Event {e.id} · user {e.userId}</Text>
            <Text style={[s.small, { color: c.mutedForeground }]}>Reserved {n(e.data.input)} in / {n(e.data.output)} out{reason ? ` · ${reason}` : ''}</Text>
            {canResolve ? (open === e.id ? (
              <ReconcileForm event={e} saving={saving} onSubmit={async (r) => { if (await onSubmit(r)) setOpen(null); }} />
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setOpen(e.id)}>
                <Text style={{ color: c.primary, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 }}>Enter provider evidence</Text>
              </Pressable>
            )) : <Text style={[s.small, { color: c.mutedForeground }]}>Resolves automatically when the job finishes.</Text>}
          </View>
        );
      })}
    </Section>
  );
}
