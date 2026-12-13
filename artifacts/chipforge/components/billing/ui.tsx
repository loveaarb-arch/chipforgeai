import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

export function Section({ title, kicker, children, right }: {
  title: string; kicker?: string; children: React.ReactNode; right?: React.ReactNode;
}) {
  const c = useColors();
  return (
    <View style={[s.section, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={s.sectionHead}>
        <View style={{ flex: 1 }}>
          {kicker ? <Text style={[s.kicker, { color: c.primary }]}>{kicker}</Text> : null}
          <Text accessibilityRole="header" style={[s.title, { color: c.foreground }]}>{title}</Text>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Notice({ tone = 'info', children, testID }: { tone?: 'info' | 'warn' | 'error'; children: React.ReactNode; testID?: string }) {
  const c = useColors();
  const color = tone === 'error' ? c.destructive : tone === 'warn' ? c.warning : c.accentForeground;
  return (
    <View testID={testID} accessibilityRole="alert" style={[s.notice, { borderColor: color, backgroundColor: c.muted }]}>
      <Feather name={tone === 'info' ? 'info' : 'alert-triangle'} size={13} color={color} style={{ marginTop: 2 }} />
      <Text style={[s.noticeText, { color: c.foreground }]}>{children}</Text>
    </View>
  );
}

export function Meter({ label, used, limit, format, note }: {
  label: string; used: number; limit: number | null; format: (n: number) => string; note?: string;
}) {
  const c = useColors();
  const ratio = limit ? Math.min(1, used / limit) : 0;
  const color = ratio > 0.9 ? c.destructive : ratio > 0.75 ? c.warning : c.primary;
  return (
    <View style={s.meter} accessible accessibilityLabel={`${label}: ${format(used)} of ${limit === null ? 'no configured budget' : format(limit)}`}>
      <View style={s.meterRow}>
        <Text style={[s.meterLabel, { color: c.mutedForeground }]}>{label}</Text>
        <Text style={[s.mono, { color: c.foreground }]}>
          {format(used)}<Text style={{ color: c.mutedForeground }}> / {limit === null ? 'not configured' : format(limit)}</Text>
        </Text>
      </View>
      <View style={[s.track, { backgroundColor: c.muted }]}>
        <View style={[s.fill, { backgroundColor: color, transform: [{ scaleX: ratio }] }]} />
      </View>
      {note ? <Text style={[s.small, { color: c.mutedForeground }]}>{note}</Text> : null}
    </View>
  );
}

export function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  const c = useColors();
  return (
    <View style={[s.stat, { borderColor: c.border }]}>
      <Text style={[s.small, { color: c.mutedForeground }]}>{label}</Text>
      <Text style={[s.statValue, { color: accent ? c.primary : c.foreground }]}>{value}</Text>
    </View>
  );
}

export function Field({ label, value, onChangeText, error, hint, placeholder, multiline, keyboardType = 'number-pad', testID, maxLength }: {
  label: string; value: string; onChangeText: (t: string) => void; error?: string | null; hint?: string;
  placeholder?: string; multiline?: boolean; keyboardType?: 'number-pad' | 'default'; testID?: string; maxLength?: number;
}) {
  const c = useColors();
  return (
    <View style={s.field}>
      <Text nativeID={testID} style={[s.fieldLabel, { color: c.mutedForeground }]}>{label}</Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={hint}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.mutedForeground}
        keyboardType={keyboardType}
        multiline={multiline}
        maxLength={maxLength}
        returnKeyType={multiline ? 'default' : 'done'}
        style={[s.input, multiline && { minHeight: 70, textAlignVertical: 'top' },
          { backgroundColor: c.input, color: c.foreground, borderColor: error ? c.destructive : c.border }]}
      />
      {error ? <Text style={[s.small, { color: c.destructive }]}>{error}</Text>
        : hint ? <Text style={[s.small, { color: c.mutedForeground }]}>{hint}</Text> : null}
    </View>
  );
}

export function Toggle({ label, value, onChange, testID, description }: {
  label: string; value: boolean; onChange: (v: boolean) => void; testID?: string; description?: string;
}) {
  const c = useColors();
  return (
    <Pressable testID={testID} onPress={() => onChange(!value)} accessibilityRole="checkbox"
      accessibilityState={{ checked: value }} style={s.toggle}>
      <View style={[s.box, { borderColor: value ? c.primary : c.border, backgroundColor: value ? c.primary : 'transparent' }]}>
        {value ? <Feather name="check" size={12} color={c.primaryForeground} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.toggleLabel, { color: c.foreground }]}>{label}</Text>
        {description ? <Text style={[s.small, { color: c.mutedForeground }]}>{description}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Chips<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string;
}) {
  const c = useColors();
  return (
    <View style={s.field}>
      <Text style={[s.fieldLabel, { color: c.mutedForeground }]}>{label}</Text>
      <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={String(o.value)} onPress={() => onChange(o.value)} accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[s.chip, { borderColor: on ? c.primary : c.border, backgroundColor: on ? c.accent : 'transparent' }]}>
              <Text style={[s.chipText, { color: on ? c.primary : c.mutedForeground }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SkeletonBlock({ height = 120 }: { height?: number }) {
  const c = useColors();
  return <View style={[s.skeleton, { height, backgroundColor: c.card, borderColor: c.border }]} />;
}

export const s = StyleSheet.create({
  section: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  kicker: { fontSize: 10, letterSpacing: 1.4, fontFamily: 'Inter_600SemiBold', textTransform: 'uppercase', marginBottom: 3 },
  title: { fontSize: 16, fontFamily: 'Inter_700Bold' },
  notice: { flexDirection: 'row', gap: 8, borderLeftWidth: 2, borderRadius: 6, padding: 10 },
  noticeText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: 'Inter_400Regular' },
  meter: { gap: 6 },
  meterRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  meterLabel: { fontSize: 12, fontFamily: 'Inter_500Medium' },
  mono: { fontSize: 12.5, fontFamily: 'Inter_600SemiBold', fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, width: '100%', transformOrigin: 'left' },
  small: { fontSize: 11.5, lineHeight: 16, fontFamily: 'Inter_400Regular' },
  stat: { flexGrow: 1, flexBasis: 140, borderWidth: 1, borderRadius: 8, padding: 10, gap: 4 },
  statValue: { fontSize: 18, fontFamily: 'Inter_700Bold', fontVariant: ['tabular-nums'] },
  field: { gap: 5, flexGrow: 1, flexBasis: 150 },
  fieldLabel: { fontSize: 11.5, fontFamily: 'Inter_500Medium' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 9, fontSize: 14, fontFamily: 'Inter_400Regular' },
  toggle: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 4 },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  toggleLabel: { fontSize: 13.5, fontFamily: 'Inter_600SemiBold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  skeleton: { borderWidth: 1, borderRadius: 12, opacity: 0.6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  body: { fontSize: 13, lineHeight: 19, fontFamily: 'Inter_400Regular' },
});
