import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Muted, Row } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { formatDateTime, formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';

// Il SumUp Terminal non riceve ordini da app esterne: qui l'ordine è scritto come va battuto
// in cassa (stessi nomi del catalogo SumUp), poi si segna "Scontrino fatto".
export function ReceiptCard({ order, onChange }: { order: Order; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const done = !!order.receipt_done_at;

  const toggle = async () => {
    setBusy(true);
    const { error } = await supabase.from('orders').update({ receipt_done_at: done ? null : new Date().toISOString() }).eq('id', order.id);
    setBusy(false);
    if (error) showAlert('Errore', error.message); else onChange();
  };

  const line = (label: string, cents: number, key: string, strong = false) => (
    <Row key={key} style={{ justifyContent: 'space-between', paddingVertical: 2 }}>
      <Text style={{ color: Colors.text, flex: 1, fontWeight: strong ? '700' : '400' }}>{label}</Text>
      <Text style={{ color: Colors.text, fontWeight: strong ? '700' : '400' }}>{cents < 0 ? '-' : ''}{formatPrice(Math.abs(cents))}</Text>
    </Row>
  );

  const discount = order.discount_cents + order.reward_discount_cents;
  return (
    <Card style={done ? { borderColor: Colors.success } : { borderColor: Colors.warning, borderWidth: 2 }}>
      <Text style={{ fontWeight: '800', color: Colors.text, marginBottom: Spacing.xs }}>
        {done ? '✅ Scontrino battuto' : '🧾 Da battere sul SumUp Terminal'}
      </Text>
      {done ? <Muted>Segnato il {formatDateTime(order.receipt_done_at!)}</Muted> : (
        <Muted style={{ marginBottom: Spacing.sm }}>Batti questi articoli sul Terminal e premi &quot;Scontrino fatto&quot;.</Muted>
      )}
      {!done ? (
        <View>
          {order.order_items?.flatMap((it) => [
            line(`${it.quantity}× ${it.name}${it.item_type === 'combo' ? ' (combo)' : ''}`, it.unit_price_cents * it.quantity, it.id, true),
            ...(it.options ?? []).map((o, i) => o.price_cents
              ? line(`   + ${it.quantity > 1 ? `${it.quantity}× ` : ''}${o.group}: ${o.name}`, o.price_cents * it.quantity, `${it.id}-${i}`)
              : <Muted key={`${it.id}-${i}`} style={{ paddingLeft: 12 }}>+ {o.name} (incluso)</Muted>),
          ])}
          {discount > 0 ? line(`Sconto${order.promo_code ? ` ${order.promo_code}` : ''}${order.reward_title ? ` · ${order.reward_title}` : ''}`, -discount, 'disc') : null}
          {order.fulfillment === 'delivery' && order.delivery_fee_cents > 0 ? line('Consegna a domicilio', order.delivery_fee_cents, 'del') : null}
          <View style={{ borderTopWidth: 1, borderTopColor: Colors.border, marginTop: Spacing.xs, paddingTop: Spacing.xs }}>
            {line('Totale scontrino', order.total_cents, 'tot', true)}
          </View>
          <Muted style={{ marginTop: Spacing.sm, fontWeight: '700', color: order.paid ? Colors.success : Colors.text }}>
            {order.paid
              ? '💳 Già pagato con carta nell\'app: non incassare di nuovo. Registralo come vi ha indicato il commercialista.'
              : order.payment_method === 'sumup' ? '⏳ Pagamento online non ancora confermato.' : '💶 Da incassare al ritiro o alla consegna: batti lo scontrino quando il cliente paga.'}
          </Muted>
        </View>
      ) : null}
      <Button title={done ? 'Annulla: scontrino da rifare' : '✅ Scontrino fatto'} variant={done ? 'ghost' : 'primary'} onPress={toggle} loading={busy} style={{ marginTop: Spacing.sm }} />
    </Card>
  );
}
