import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { Badge, Button, Card, Empty, Muted, Row } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatPrice } from '@/lib/format';
import { currentMonthKey, monthLabel } from '@/lib/partners';
import { loadPartners, loadPartnerStats, type MonthStats } from '@/lib/partnerStats';
import type { Partner } from '@/lib/types';

type RowData = { partner: Partner; months: MonthStats[] };

export default function AdminPartners() {
  const [rows, setRows] = useState<RowData[] | null>(null);

  useFocusEffect(useCallback(() => {
    (async () => {
      const partners = await loadPartners();
      const { byPartner } = await loadPartnerStats();
      setRows(partners.map((p) => ({ partner: p, months: byPartner(p.id) })));
    })();
  }, []));

  const cur = currentMonthKey();
  const totalDue = (rows ?? []).reduce((s, r) => s + r.months.filter((m) => m.month !== cur && !m.payout).reduce((x, m) => x + m.commission_cents, 0), 0);

  return (
    <FlatList
      style={{ backgroundColor: Colors.background }}
      contentContainerStyle={{ padding: Spacing.lg }}
      data={rows ?? []}
      keyExtractor={(r) => r.partner.id}
      ListHeaderComponent={
        <View style={{ marginBottom: Spacing.lg, gap: Spacing.md }}>
          <Muted>I locali partner hanno un codice: gli ordini fatti con quel codice maturano per il locale una commissione sui prodotti, da liquidare a fine mese.</Muted>
          {totalDue > 0 ? (
            <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primarySoft, marginBottom: 0 }}>
              <Muted>Da liquidare (mesi chiusi)</Muted>
              <Text style={{ fontSize: 24, fontWeight: '900', color: Colors.primary }}>{formatPrice(totalDue)}</Text>
            </Card>
          ) : null}
          <Button title="+ Nuovo locale" onPress={() => router.push('/admin/partner/new')} />
        </View>
      }
      ListEmptyComponent={rows ? <Empty emoji="🤝" text="Nessun locale. Crea il primo partner Collab." /> : undefined}
      renderItem={({ item: { partner: p, months } }) => {
        const m = months.find((x) => x.month === cur);
        const due = months.filter((x) => x.month !== cur && !x.payout).reduce((s, x) => s + x.commission_cents, 0);
        return (
          <Card onPress={() => router.push(`/admin/partner/${p.id}`)}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>{p.name}</Text>
                <Muted>Codice {p.code} · {Number(p.commission_rate)}% · {p.user_id ? 'account collegato' : p.email ? 'in attesa di registrazione' : 'nessun account'}</Muted>
              </View>
              {!p.active ? <Badge label="Sospeso" color={Colors.textMuted} /> : null}
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
              <Muted>{monthLabel(cur)}: {m?.completed ?? 0} ordini · netto {formatPrice(m?.net_cents ?? 0)}</Muted>
              <Text style={{ fontWeight: '800', color: Colors.primary }}>{formatPrice(m?.commission_cents ?? 0)}</Text>
            </Row>
            {due > 0 ? <Muted style={{ color: Colors.warning, marginTop: 2 }}>Da liquidare (mesi precedenti): {formatPrice(due)}</Muted> : null}
          </Card>
        );
      }}
    />
  );
}
