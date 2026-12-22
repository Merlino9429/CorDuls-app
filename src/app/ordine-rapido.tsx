import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Logo } from '@/components/Logo';
import { OrderStatusBadge } from '@/components/OrderStatusBadge';
import { Button, Card, Loading, Muted, Row, Screen } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';
import { formatPrice, formatTime, formatWhen } from '@/lib/format';
import { navigationUrl } from '@/lib/maps';
import type { OrderStatus } from '@/lib/types';

type QuickOrder = {
  id: string; number: number; status: OrderStatus; fulfillment: 'pickup' | 'delivery'; paid: boolean; total_cents: number;
  customer_name: string; phone: string; address: string | null; scheduled_for: string | null; notes: string | null;
  order_items: { quantity: number; name: string; item_type: string; notes: string | null; options: { name: string }[] | null }[];
};

// Si apre dal pulsante "In preparazione" dell'email di nuovo ordine.
// Non serve l'accesso: il link contiene un token valido solo per quell'ordine.
export default function QuickOrderAction() {
  const { o, t } = useLocalSearchParams<{ o?: string; t?: string }>();
  const [order, setOrder] = useState<QuickOrder | null>(null);
  const [error, setError] = useState<string | null>(o && t ? null : 'Il link non è completo.');
  const [busy, setBusy] = useState(false);
  const [justDone, setJustDone] = useState(false);

  const call = useCallback(async (action?: 'preparing') => {
    const r = await callFunction<{ order: QuickOrder }>('order-action', { order_id: o, token: t, action });
    setOrder(r.order);
  }, [o, t]);

  useEffect(() => {
    if (!o || !t) return;
    callFunction<{ order: QuickOrder }>('order-action', { order_id: o, token: t })
      .then((r) => setOrder(r.order))
      .catch((e) => setError((e as Error).message));
  }, [o, t]);

  const prepare = async () => {
    setBusy(true);
    try { await call('preparing'); setJustDone(true); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (error) {
    return (
      <Screen style={{ paddingTop: 64 }}>
        <View style={{ alignItems: 'center', gap: Spacing.md }}>
          <Logo size={100} />
          <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, textAlign: 'center' }}>{error}</Text>
          <Button title="Apri Cor Duls" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
        </View>
      </Screen>
    );
  }
  if (!order) return <Loading />;

  const canPrepare = order.status === 'received';
  return (
    <Screen style={{ paddingTop: Spacing.xl }}>
      <View style={{ alignItems: 'center', marginBottom: Spacing.md }}><Logo size={72} /></View>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 28, fontWeight: '900', color: Colors.text }}>#{order.number}</Text>
        <OrderStatusBadge status={order.status} />
      </Row>
      <Text style={{ color: Colors.text, fontWeight: '700', marginBottom: Spacing.md }}>
        {order.fulfillment === 'delivery' ? '🛵 Consegna' : '🛍️ Ritiro'} · {order.scheduled_for ? formatWhen(order.scheduled_for) : 'prima possibile'} · {formatPrice(order.total_cents)} · {order.paid ? 'pagato' : 'da incassare'}
      </Text>

      {justDone ? (
        <Card style={{ backgroundColor: '#E8F5EE', borderColor: Colors.success }}>
          <Text style={{ fontWeight: '800', color: Colors.success, fontSize: 17 }}>✅ Segnato in preparazione</Text>
          <Muted>{order.customer_name} ha ricevuto la notifica.</Muted>
        </Card>
      ) : canPrepare ? (
        <Button title="👩‍🍳 In preparazione" onPress={prepare} loading={busy} style={{ marginBottom: Spacing.md, paddingVertical: 18 }} />
      ) : (
        <Card><Muted>L&apos;ordine è già oltre la fase &quot;Ricevuto&quot;: per gli altri stati aprilo in Admin → Ordini.</Muted></Card>
      )}

      <Card>
        {order.order_items.map((it, i) => (
          <View key={i} style={{ marginBottom: Spacing.xs }}>
            <Text style={{ color: Colors.text, fontWeight: '700' }}>{it.quantity}× {it.name}{it.item_type === 'combo' ? ' ⭐' : ''}</Text>
            {it.options?.length ? <Muted>+ {it.options.map((x) => x.name).join(', ')}</Muted> : null}
            {it.notes ? <Muted>📝 {it.notes}</Muted> : null}
          </View>
        ))}
      </Card>
      <Card>
        <Muted>👤 {order.customer_name} · {order.phone}</Muted>
        {order.address ? <Muted>📍 {order.address}</Muted> : null}
        {order.notes ? <Muted>📝 {order.notes}</Muted> : null}
      </Card>
      {order.address && order.fulfillment === 'delivery' ? (
        <Button title="🧭 Naviga verso l'indirizzo" variant="secondary" onPress={() => Linking.openURL(navigationUrl(order.address!))} style={{ marginBottom: Spacing.sm }} />
      ) : null}
      <Button title="Apri in Admin → Ordini" variant="secondary" onPress={() => router.push(`/order/${order.id}`)} />
    </Screen>
  );
}
