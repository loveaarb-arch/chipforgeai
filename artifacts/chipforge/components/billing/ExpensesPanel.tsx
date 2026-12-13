import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useColors } from '@/hooks/useColors';
import { EXPENSE_CATEGORIES, fmtUsdCents, parseIntField, type ExpenseCategory, type ExpenseView } from '@/lib/billing';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Chips, Field, Section, s } from './ui';

function validDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const x = new Date(`${d}T00:00:00Z`);
  return Number.isFinite(+x) && x.toISOString().slice(0, 10) === d;
}

export function ExpensesPanel({ expenses, adding, deletingId, onAdd, onDelete }: {
  expenses: ExpenseView[]; adding: boolean; deletingId: string | null;
  onAdd: (e: ExpenseView) => Promise<boolean>; onDelete: (id: string) => void;
}) {
  const c = useColors();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>('hosting');
  const [cents, setCents] = useState('');
  const [note, setNote] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const centsV = parseIntField(cents);
  const errs = {
    date: validDate(date) ? null : 'Use YYYY-MM-DD.',
    cents: typeof centsV === 'number' && centsV <= 100_000_000 ? null : 'Whole cents, e.g. 2500 for USD 25.00.',
    note: note.trim().length >= 1 && note.trim().length <= 200 ? null : 'Required, up to 200 characters.',
  };
  const invalid = Object.values(errs).some(Boolean);
  const total = expenses.filter((e) => e.category !== 'credit').reduce((t, e) => t + e.cents, 0);
  const credit = expenses.filter((e) => e.category === 'credit').reduce((t, e) => t + e.cents, 0);

  async function add() {
    if (invalid) return;
    const ok = await onAdd({ id: Crypto.randomUUID(), date, category, cents: centsV as number, note: note.trim() });
    if (ok) { setCents(''); setNote(''); }
  }

  return (
    <Section kicker="Manual invoices" title="Owner-entered expenses">
      <Text style={[s.small, { color: c.mutedForeground }]}>
        Entered by you from your own invoices. Actual Replit membership and hosting bills are not imported, and these records are not subtracted from the hypothetical shared-cost budgets. Totals: {fmtUsdCents(total)} spent, {fmtUsdCents(credit)} credits.
      </Text>
      {expenses.length === 0 ? <Text style={[s.body, { color: c.mutedForeground }]}>No invoices recorded.</Text> : (
        <View style={{ gap: 6 }}>
          {[...expenses].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
            <View key={e.id} style={[s.row, { borderBottomWidth: 1, borderColor: c.border, paddingVertical: 6 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.mono, { color: c.foreground }]}>{fmtUsdCents(e.cents)} · {e.category}</Text>
                <Text style={[s.small, { color: c.mutedForeground }]}>{e.date} · {e.note}</Text>
              </View>
              {armed === e.id ? (
                <View style={s.row}>
                  <Pressable accessibilityRole="button" onPress={() => { setArmed(null); onDelete(e.id); }} testID={`button-confirm-delete-${e.id}`}>
                    <Text style={{ color: c.destructive, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 }}>Delete</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setArmed(null)}>
                    <Text style={{ color: c.mutedForeground, fontSize: 12.5 }}>Keep</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={`Delete expense ${e.note}`} hitSlop={10}
                  disabled={deletingId === e.id} onPress={() => setArmed(e.id)} testID={`button-delete-${e.id}`}>
                  <Feather name="trash-2" size={15} color={deletingId === e.id ? c.border : c.mutedForeground} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}
      <Chips label="Category" value={category} onChange={setCategory} options={EXPENSE_CATEGORIES.map((v) => ({ value: v, label: v }))} />
      <View style={s.grid}>
        <Field label="Date" testID="input-expense-date" keyboardType="default" value={date} onChangeText={setDate} error={errs.date} maxLength={10} />
        <Field label="Amount (cents)" testID="input-expense-cents" value={cents} onChangeText={setCents} error={cents ? errs.cents : null} />
      </View>
      <Field label="Note" testID="input-expense-note" keyboardType="default" value={note} onChangeText={setNote} error={note ? errs.note : null} maxLength={200} />
      <PrimaryButton title="Add expense" onPress={add} loading={adding} disabled={invalid} />
    </Section>
  );
}
