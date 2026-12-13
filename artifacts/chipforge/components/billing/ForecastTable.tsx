import React from 'react';
import { Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { fmtInt, type ForecastRow } from '@/lib/billing';
import { Notice, Section, s } from './ui';

export function ForecastTable({ rows }: { rows: ForecastRow[] }) {
  const c = useColors();
  return (
    <Section kicker="Hypothetical" title="Forecasts from the server model">
      <Notice tone="warn">Estimates from your scenario, not observed results. No profit is guaranteed; real membership and hosting bills are not available here.</Notice>
      <Text style={[s.small, { color: c.mutedForeground }]}>
        No-purchase rows stop at the remaining included input (zero after the 50,000 quarterly allowance is used, e.g. month 2 at default demand). Purchase rows buy enough complete packs for required extra input plus 1,000 extra tokens, extra builds and processing. Unspent pack balances remain owed to customers, so cash remaining is not fully earned profit. Prices use U.S. base amounts; localized proceeds and taxes vary. Shared costs are scenario inputs; manual invoices below are not subtracted from them, so do not count both.
      </Text>
      {rows.length === 0 ? <Text style={[s.small, { color: c.mutedForeground }]}>No forecasts returned.</Text> : null}
      <View style={s.grid}>
        {rows.map((r, i) => {
          const negative = r.remaining.startsWith('-');
          return (
            <View key={i} style={[s.stat, { borderColor: c.border, flexBasis: 260 }]} testID={`card-forecast-${i}`}>
              <Text style={[s.mono, { color: c.primary }]}>{fmtInt(r.users)} user{r.users === 1 ? '' : 's'} · month {r.cycleMonth}</Text>
              <Text style={[s.small, { color: c.mutedForeground }]}>{r.scenario}</Text>
              {([['Revenue', r.revenue], ['App Store', r.apple], ['AI', r.ai], ['FPGA / storage', r.fpga], ['Replit after credit', r.replit]] as const).map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[s.small, { color: c.mutedForeground }]}>{k}</Text>
                  <Text style={[s.mono, { color: c.foreground }]}>USD {v}</Text>
                </View>
              ))}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderColor: c.border, paddingTop: 4 }}>
                <Text style={[s.small, { color: c.foreground }]}>Estimated remainder</Text>
                <Text style={[s.mono, { color: negative ? c.destructive : c.accentForeground }]}>USD {r.remaining}</Text>
              </View>
              <Text style={[s.small, { color: c.mutedForeground }]}>
                {fmtInt(r.inputTokens)} in · {fmtInt(r.outputTokens)} out · {fmtInt(r.paidInputTokens)} paid · {fmtInt(r.builds)} builds
              </Text>
            </View>
          );
        })}
      </View>
    </Section>
  );
}
