import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { CollabQrCard } from '@/components/CollabQrCard';
import { OrderStatusBadge } from '@/components/OrderStatusBadge';
import { Card, Empty, Loading, Muted, Row, Screen, Subtitle } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatDateTime, formatPrice } from '@/lib/format';
import { currentMonthKey, monthLabel } from '@/lib/partners';
import { supabase } from '@/lib/supabase';
import type { OrderStatus } from '@/lib/types';

interface Dashboard {
  partner: { name: string; code: string; rate: number; active: boolean };
  months: { month: string; completed_orders: number; open_orders: number; net_cents: number; commission_cents: number; paid_at: string | null; paid_cents: number | null }[];
  recent: { number: number; created_at: string; status: OrderStatus; net_cents: number; partner_commission_cents: number }[];
}

export default function CollabDashboard() {
  const [data, setData] = useState<Dashboard | null | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    supabase.rpc('partner_dashboard').then(({ data: d }) => setData((d as Dashboard) ?? null));
  }, []));

  if (data === undefined) return <Loading />;
  if (data === null) return <Empty emoji="🤝" text="Questo account non è collegato a nessun locale Collab." />;

  const cur = currentMonthKey();
  const thisMonth = data.months.find((m) => m.month.slice(0, 7) === cur);
  const toCollect = data.months.filter((m) => m.month.slice(0, 7) !== cur && !m.paid_at).reduce((s, m) => s + m.commission_cents, 0);

  return (
    <Screen>
      <View style={{ backgroundColor: Colors.primary, borderRadius: Radius.lg, padding: Spacing.xl }}>
        <Text style={{ color: '#fff', opacity: 0.85, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 }}>COLLAB COR DULS</Text>
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 4 }}>{data.partner.name}</Text>
        <Text style={{ color: '#fff', opacity: 0.85, marginTop: Spacing.md }}>Il tuo codice</Text>
        <Text style={{ color: '#fff', fontSize: 30, fontWeight: '900', letterSpacing: 2 }}>{data.partner.code}</Text>
        <Text style={{ color: '#fff', opacity: 0.9, marginTop: Spacing.sm }}>Guadagni il {Number(data.partner.rate)}% su ogni ordine completato con il tuo codice (esclusa la consegna), liquidato a fine mese.</Text>
        {!data.partner.active ? <Text style={{ color: '#fff', fontWeight: '800', marginTop: Spacing.sm }}>⚠️ Codice al momento sospeso</Text> : null}
      </View>

      <Subtitle>Il tuo QR code da stampare</Subtitle>
      <Muted style={{ marginBottom: Spacing.sm }}>Mettilo su tavoli, bancone o vetrina: i tuoi clienti lo inquadrano e ordinano con il tuo codice.</Muted>
      <CollabQrCard name={data.partner.name} code={data.partner.code} />

      <Subtitle>{monthLabel(cur)} (in corso)</Subtitle>
      <Row style={{ gap: Spacing.md }}>
        <Card style={{ flex: 1 }}>
          <Muted>Ordini completati</Muted>
          <Text style={{ fontSize: 26, fontWeight: '900', color: Colors.text }}>{thisMonth?.completed_orders ?? 0}</Text>
          {thisMonth?.open_orders ? <Muted>+ {thisMonth.open_orders} in corso</Muted> : null}
        </Card>
        <Card style={{ flex: 1 }}>
          <Muted>Fatturato netto</Muted>
          <Text style={{ fontSize: 22, fontWeight: '900', color: Colors.text }}>{formatPrice(thisMonth?.net_cents ?? 0)}</Text>
        </Card>
      </Row>
      <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primarySoft }}>
        <Muted>Da riscuotere a fine mese ({Number(data.partner.rate)}%)</Muted>
        <Text style={{ fontSize: 30, fontWeight: '900', color: Colors.primary }}>{formatPrice(thisMonth?.commission_cents ?? 0)}</Text>
        {toCollect > 0 ? <Muted>Mesi precedenti ancora da liquidare: {formatPrice(toCollect)}</Muted> : null}
      </Card>

      <Subtitle>Storico mesi</Subtitle>
      {data.months.length === 0 ? <Muted>Ancora nessun ordine con il tuo codice.</Muted> : data.months.map((m) => (
        <Card key={m.month} style={{ paddingVertical: Spacing.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <Text style={{ fontWeight: '800', color: Colors.text }}>{monthLabel(m.month.slice(0, 7))}</Text>
              <Muted>{m.completed_orders} ordini · netto {formatPrice(m.net_cents)}</Muted>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontWeight: '800', color: Colors.primary }}>{formatPrice(m.commission_cents)}</Text>
              <Muted style={{ color: m.paid_at ? Colors.success : Colors.textMuted }}>
                {m.paid_at ? `Pagato il ${new Date(m.paid_at).toLocaleDateString('it-IT')}` : m.month.slice(0, 7) === cur ? 'In corso' : 'Da liquidare'}
              </Muted>
            </View>
          </Row>
        </Card>
      ))}

      <Subtitle>Ultimi ordini</Subtitle>
      {data.recent.length === 0 ? <Muted>Nessun ordine.</Muted> : data.recent.map((o) => (
        <Row key={o.number} style={{ paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.border, justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: Colors.text }}>#{o.number} · {formatPrice(o.net_cents)}</Text>
            <Muted>{formatDateTime(o.created_at)}</Muted>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <OrderStatusBadge status={o.status} />
            <Muted>{o.status === 'completed' ? `+ ${formatPrice(o.partner_commission_cents)}` : o.status === 'cancelled' ? '—' : 'in attesa'}</Muted>
          </View>
        </Row>
      ))}
    </Screen>
  );
}
