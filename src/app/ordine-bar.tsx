import { LiveMap, type Tracking } from '@/components/LiveMap';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Logo } from '@/components/Logo';
import { OrderStatusBadge } from '@/components/OrderStatusBadge';
import { Button, Card, Loading, Muted, Row, Screen } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';
import { PENDING_PAYMENT_KEY, useCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import type { OrderStatus } from '@/lib/types';

type GuestOrder = {
  id: string; number: number; status: OrderStatus; paid: boolean; payment_method?: string; total_cents: number;
  customer_name: string; address: string | null;
  order_items: { quantity: number; name: string; options: { name: string }[] | null }[];
};

const STEP_TEXT: Partial<Record<OrderStatus, string>> = {
  pending_payment: 'Stiamo aspettando la conferma del pagamento…',
  received: 'Ordine ricevuto! Tra poco iniziamo a prepararlo.',
  preparing: 'Lo stiamo preparando 👩‍🍳',
  ready: 'È pronto, sta per partire!',
  out_for_delivery: 'In consegna 🛵',
  completed: 'Consegnato. Buon appetito! 💛',
  cancelled: 'Ordine annullato. Per informazioni contattaci.',
  payment_failed: 'Il pagamento non è andato a buon fine. Puoi riprovare dal carrello.',
};

// Stato dell'ordine per chi ha ordinato senza account (anche dal QR di un bar).
// Il link (con token) arriva dal ritorno del pagamento SumUp; si aggiorna da solo.
export default function GuestOrderScreen() {
  const { o, t } = useLocalSearchParams<{ o?: string; t?: string }>();
  const { clear } = useCart();
  const [order, setOrder] = useState<GuestOrder | null>(null);
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [error, setError] = useState<string | null>(o && t ? null : 'Il link non è completo.');

  useEffect(() => {
    if (!o || !t) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await callFunction<{ order: GuestOrder; tracking?: Tracking | null }>('guest-order', { order_id: o, token: t });
        if (stop) return;
        setOrder(r.order);
        setTracking(r.tracking ?? null);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    tick();
    const id = setInterval(tick, 10_000);
    return () => { stop = true; clearInterval(id); };
  }, [o, t]);

  // pagamento andato a buon fine: svuotiamo il carrello
  const paidId = order?.paid ? order.id : null;
  useEffect(() => {
    if (!paidId) return;
    AsyncStorage.getItem(PENDING_PAYMENT_KEY).then(async (pending) => {
      if (pending !== paidId) return;
      await AsyncStorage.removeItem(PENDING_PAYMENT_KEY);
      clear();
    }).catch(() => {});
  }, [paidId, clear]);

  if (error) {
    return (
      <Screen style={{ paddingTop: 64 }}>
        <View style={{ alignItems: 'center', gap: Spacing.md }}>
          <Logo size={100} />
          <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, textAlign: 'center' }}>{error}</Text>
          <Button title="Torna al menu" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
        </View>
      </Screen>
    );
  }
  if (!order) return <Loading />;

  const done = ['completed', 'cancelled', 'payment_failed'].includes(order.status);
  return (
    <Screen style={{ paddingTop: Spacing.xl }}>
      <View style={{ alignItems: 'center', marginBottom: Spacing.md }}><Logo size={72} /></View>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 28, fontWeight: '900', color: Colors.text }}>Ordine #{order.number}</Text>
        <OrderStatusBadge status={order.status} />
      </Row>
      <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2, marginTop: Spacing.sm }}>
        <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>{STEP_TEXT[order.status] ?? ''}</Text>
        {order.address ? <Muted>🛵 Consegna a: {order.address}</Muted> : null}
        <Muted>👤 Per: {order.customer_name}</Muted>
        {!done ? <Muted style={{ marginTop: 4 }}>Questa pagina si aggiorna da sola: tienila aperta.</Muted> : null}
      </Card>
      {order.status === 'out_for_delivery' && tracking ? <LiveMap t={tracking} /> : null}

      <Card>
        {order.order_items.map((it, i) => (
          <View key={i} style={{ marginBottom: Spacing.xs }}>
            <Text style={{ color: Colors.text, fontWeight: '700' }}>{it.quantity}× {it.name}</Text>
            {it.options?.length ? <Muted>{it.options.map((x) => x.name).join(', ')}</Muted> : null}
          </View>
        ))}
        <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
          <Text style={{ fontWeight: '800', color: Colors.text }}>Totale {order.paid ? '(pagato)' : order.payment_method === 'cash' ? '(in contanti alla consegna)' : ''}</Text>
          <Text style={{ fontWeight: '800', color: Colors.primary }}>{formatPrice(order.total_cents)}</Text>
        </Row>
      </Card>

      <Button title={order.status === 'payment_failed' ? 'Torna al carrello' : 'Ordina ancora'} variant="secondary"
        onPress={() => router.replace(order.status === 'payment_failed' ? '/cart' : '/')} />
    </Screen>
  );
}
