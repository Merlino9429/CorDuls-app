import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Text, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, Row, Screen, Segmented, Subtitle } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PENDING_PAYMENT_KEY, useCart } from '@/lib/cart';
import { formatPrice, ordersPausedText } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Promotion, StoreSettings } from '@/lib/types';
import { useAutoCombos } from '@/lib/useAutoCombos';
import { getSavedCollabCode, normalizeCollabCode, saveCollabCode } from '@/lib/collab';
import { useLoyalty } from '@/lib/loyalty';
import { showAlert } from '@/lib/alert';
import { geocodeAddress } from '@/lib/geo';
import { getGuestName, saveGuestName, useGuestBar } from '@/lib/guestBar';

type Fulfillment = 'pickup' | 'delivery';
type Payment = 'sumup' | 'cash';

const SLOT_MINUTES = 15;

/** Fasce orarie a partire da "adesso + tempo di preparazione", per le prossime ~4 ore. */
function buildSlots(prepMinutes: number) {
  const start = new Date(Date.now() + prepMinutes * 60_000);
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil(start.getMinutes() / SLOT_MINUTES) * SLOT_MINUTES);
  return Array.from({ length: 16 }, (_, i) => new Date(start.getTime() + i * SLOT_MINUTES * 60_000));
}

export default function CheckoutScreen() {
  const { session, profile } = useAuth();
  const { lines, subtotal: productsTotal, clear } = useCart();
  const { saving: comboSaving } = useAutoCombos(lines);
  const subtotal = productsTotal - comboSaving;
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [fulfillment, setFulfillment] = useState<Fulfillment>('pickup');
  const [payment, setPayment] = useState<Payment>('sumup');
  const [name, setName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [notes, setNotes] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [slot, setSlot] = useState<string | null>(null); // null = prima possibile
  const [rewardId, setRewardId] = useState<string | null>(null);
  const [collab, setCollab] = useState('');
  const { balance, rewards } = useLoyalty(session?.user.id);
  const [submitting, setSubmitting] = useState(false);
  const [gift, setGift] = useState<Promotion | null>(null);
  const { bar } = useGuestBar();

  // modalità bar senza account: ricordiamo il nome per il prossimo ordine
  useEffect(() => {
    if (bar && !session) getGuestName().then((n) => { if (n) setName(n); });
  }, [bar, session]);

  // promo personale (es. sconto regalato dal negozio): applicata in automatico se non si usa un codice
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    (async () => {
      const { data } = await supabase.from('promotions').select('*').eq('user_id', uid).eq('active', true).is('code', null).neq('discount_type', 'none');
      const list = ((data as Promotion[]) ?? []).filter((p) => !p.ends_at || new Date(p.ends_at) >= new Date());
      const once = list.filter((p) => p.single_use).map((p) => p.id);
      let usedIds = new Set<string>();
      if (once.length) {
        const { data: used } = await supabase.from('orders').select('promotion_id').eq('user_id', uid).in('promotion_id', once)
          .not('status', 'in', '(pending_payment,payment_failed,cancelled)');
        usedIds = new Set((used ?? []).map((o) => o.promotion_id as string));
      }
      setGift(list.find((p) => !usedIds.has(p.id)) ?? null);
    })();
  }, [session?.user.id]);

  useEffect(() => {
    supabase.from('store_settings').select('*').eq('id', 1).maybeSingle().then(({ data }) => {
      const s = data as StoreSettings;
      setSettings(s);
      if (s && !s.pickup_enabled && s.delivery_enabled) setFulfillment('delivery');
      if (s && !s.card_payments_enabled) setPayment('cash');
    });
  }, []);

  useEffect(() => {
    if (!session && !bar) router.replace('/login');
  }, [session, bar]);

  useEffect(() => { getSavedCollabCode().then((c) => { if (c) setCollab(c); }); }, []);

  if (!settings) return <Loading />;

  const deliveryFee = fulfillment === 'delivery'
    ? (settings.delivery_free_over_cents != null && subtotal >= settings.delivery_free_over_cents ? 0 : settings.delivery_fee_cents)
    : 0;
  const belowMinimum = fulfillment === 'delivery' && subtotal < settings.delivery_min_order_cents;
  const slots = buildSlots(settings.prep_time_minutes);
  const reward = settings.loyalty_enabled ? rewards.find((r) => r.id === rewardId && balance >= r.points_cost) ?? null : null;
  const rewardDiscount = reward ? Math.min(reward.discount_cents, subtotal) : 0;
  const giftDiscount = gift && !promoCode.trim() && subtotal >= gift.min_order_cents
    ? (gift.discount_type === 'percent' ? Math.round((subtotal * Math.min(gift.discount_value, 100)) / 100) : Math.min(gift.discount_value, subtotal))
    : 0;

  const submit = async () => {
    if (!name.trim() || !phone.trim()) { showAlert('Attenzione', 'Inserisci nome e telefono.'); return; }
    if (!address.trim()) { showAlert('Attenzione', 'Inserisci il tuo indirizzo (via, numero civico, città).'); return; }
    setSubmitting(true);
    try {
      // raggio massimo di consegna: la distanza la verifica il server, qui cerchiamo solo le coordinate
      const shop = settings.store_lat != null && settings.store_lng != null ? { lat: settings.store_lat, lng: settings.store_lng } : null;
      const deliveryPoint = fulfillment === 'delivery' && shop && settings.delivery_max_km
        ? await geocodeAddress(address, shop, Number(settings.delivery_max_km)).catch(() => null)
        : null;
      const res = await callFunction<{ order_id: string; checkout_url?: string }>('create-order', {
        items: lines.map((l) => ({ type: l.type, id: l.id, quantity: l.quantity, notes: l.notes, options: l.type === 'product' ? l.options?.map((o) => o.id) : undefined, slots: l.slots })),
        fulfillment,
        payment_method: payment,
        customer_name: name,
        phone,
        address: address.trim(),
        delivery_point: deliveryPoint,
        scheduled_for: slot,
        notes,
        promo_code: promoCode.trim() || undefined,
        reward_id: reward?.id ?? null,
        client: Platform.OS === 'web' ? 'web' : 'native',
        partner_code: normalizeCollabCode(collab) || undefined,
      });
      await saveCollabCode(collab);

      if (res.checkout_url && Platform.OS === 'web') {
        // web app: si va sulla pagina SumUp, che al termine riporta su /order/<id>
        await AsyncStorage.setItem(PENDING_PAYMENT_KEY, res.order_id);
        window.location.assign(res.checkout_url);
        return;
      }
      if (res.checkout_url) {
        // pagina di pagamento SumUp; al termine SumUp ci riporta su cordulsapp://order/<id>
        await WebBrowser.openAuthSessionAsync(res.checkout_url, Linking.createURL(`order/${res.order_id}`));
        const check = await callFunction<{ status: string; paid: boolean }>('verify-payment', { order_id: res.order_id })
          .catch(() => null);
        if (!check || check.status === 'payment_failed') {
          showAlert('Pagamento non completato', 'Il pagamento non è andato a buon fine. Puoi riprovare.');
          return;
        }
        // se è ancora "in attesa" (es. webhook in ritardo) la schermata ordine si aggiorna da sola
        if (check.paid) clear();
      } else {
        clear();
      }
      router.replace(`/order/${res.order_id}`);
    } catch (e) {
      showAlert('Ordine non inviato', (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // ---- modalità bar: consegna gratuita al locale, pagamento con carta, solo il nome ----
  const submitBar = async () => {
    if (!bar) return;
    if (!name.trim()) { showAlert('Attenzione', 'Scrivi il tuo nome, così sappiamo a chi portarlo.'); return; }
    setSubmitting(true);
    try {
      const res = await callFunction<{ order_id: string; checkout_url?: string; guest_token?: string }>('create-order', {
        items: lines.map((l) => ({ type: l.type, id: l.id, quantity: l.quantity, notes: l.notes, options: l.type === 'product' ? l.options?.map((o) => o.id) : undefined, slots: l.slots })),
        guest_bar: true,
        partner_code: bar.code,
        fulfillment: 'delivery',
        payment_method: 'sumup',
        customer_name: name.trim(),
        phone: '',
        notes,
        client: Platform.OS === 'web' ? 'web' : 'native',
      });
      if (!session) await saveGuestName(name);
      await AsyncStorage.setItem(PENDING_PAYMENT_KEY, res.order_id);
      if (!res.checkout_url) throw new Error('Pagamento non disponibile. Riprova.');
      if (Platform.OS === 'web') {
        // SumUp al termine riporta su /ordine-bar (senza account) o /order/<id>
        window.location.assign(res.checkout_url);
        return;
      }
      await WebBrowser.openAuthSessionAsync(res.checkout_url, Linking.createURL('/'));
      router.replace(res.guest_token ? `/ordine-bar?o=${res.order_id}&t=${res.guest_token}` : `/order/${res.order_id}`);
    } catch (e) {
      showAlert('Ordine non inviato', (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const paused = ordersPausedText(settings);
  if (paused) {
    return (
      <Screen>
        <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
          <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>🗓️ {paused}</Text>
          <Muted>Fino ad allora non è possibile inviare ordini. Il carrello resta salvato: potrai ordinare appena riapriamo.</Muted>
        </Card>
      </Screen>
    );
  }

  if (!settings.accepting_orders) {
    return (
      <Screen>
        <Card><Text style={{ fontWeight: '700', color: Colors.warning }}>Al momento non accettiamo ordini.</Text>
          {settings.opening_hours ? <Muted>{settings.opening_hours}</Muted> : null}</Card>
      </Screen>
    );
  }

  if (bar) {
    return (
      <Screen>
        <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
          <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>☕ Te lo portiamo da {bar.name}</Text>
          <Muted>{bar.address} · consegna gratuita</Muted>
        </Card>

        <Subtitle>Come ti chiami?</Subtitle>
        <Field label="Nome *" value={name} onChangeText={setName} placeholder="Es. Giulia" autoComplete="given-name" maxLength={60} />
        <Field label="Note (facoltative)" value={notes} onChangeText={setNotes} placeholder="Es. tavolo all'aperto" multiline maxLength={300} />

        <Card>
          {comboSaving > 0 ? (
            <Row style={{ justifyContent: 'space-between' }}><Muted>Risparmio combo</Muted><Text style={{ color: Colors.success }}>-{formatPrice(comboSaving)}</Text></Row>
          ) : null}
          <Row style={{ justifyContent: 'space-between', marginTop: comboSaving > 0 ? 4 : 0 }}><Muted>Subtotale</Muted><Text style={{ color: Colors.text }}>{formatPrice(subtotal)}</Text></Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>Consegna al bar</Muted><Text style={{ color: Colors.success }}>Gratis</Text></Row>
          <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>Totale</Text>
            <Text style={{ fontWeight: '800', fontSize: 18, color: Colors.primary }}>{formatPrice(subtotal)}</Text>
          </Row>
        </Card>

        {!settings.card_payments_enabled
          ? <Muted style={{ color: Colors.danger, marginBottom: Spacing.md }}>Il pagamento con carta non è attivo al momento.</Muted>
          : null}
        <Button
          title="💳 Paga con carta"
          onPress={submitBar}
          loading={submitting}
          disabled={lines.length === 0 || !settings.card_payments_enabled}
        />
        <Muted style={{ marginTop: Spacing.sm, textAlign: 'center' }}>Pagamento sicuro con SumUp (carta, Apple Pay, Google Pay).</Muted>
      </Screen>
    );
  }

  const fulfillmentOptions = [
    ...(settings.pickup_enabled ? [{ value: 'pickup' as const, label: '🛍️ Ritiro' }] : []),
    ...(settings.delivery_enabled ? [{ value: 'delivery' as const, label: '🛵 Consegna' }] : []),
  ];
  const paymentOptions = [
    ...(settings.card_payments_enabled ? [{ value: 'sumup' as const, label: '💳 Carta' }] : []),
    ...(settings.cash_enabled ? [{ value: 'cash' as const, label: fulfillment === 'delivery' ? '💶 Alla consegna' : '💶 Al ritiro' }] : []),
  ];

  return (
    <Screen>
      <Subtitle>{'Come vuoi ricevere l\'ordine?'}</Subtitle>
      <Segmented options={fulfillmentOptions} value={fulfillment} onChange={setFulfillment} />

      <Subtitle>Quando?</Subtitle>
      <Row style={{ flexWrap: 'wrap', marginBottom: Spacing.md }}>
        <Button title="Prima possibile" variant={slot === null ? 'primary' : 'secondary'} onPress={() => setSlot(null)} style={{ paddingVertical: 8, minHeight: 38 }} />
        {slots.map((d) => (
          <Button
            key={d.toISOString()}
            title={d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
            variant={slot === d.toISOString() ? 'primary' : 'secondary'}
            onPress={() => setSlot(d.toISOString())}
            style={{ paddingVertical: 8, paddingHorizontal: 14, minHeight: 38 }}
          />
        ))}
      </Row>

      <Subtitle>I tuoi dati</Subtitle>
      <Field label="Nome" value={name} onChangeText={setName} />
      <Field label="Telefono" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field
        label={fulfillment === 'delivery' ? 'Indirizzo di consegna *' : 'Il tuo indirizzo *'}
        value={address}
        onChangeText={setAddress}
        placeholder={fulfillment === 'delivery' ? 'Via, numero civico, città, citofono' : 'Via, numero civico, città'}
        autoComplete="street-address"
      />
      <Field label="Note per il negozio" value={notes} onChangeText={setNotes} multiline maxLength={500} />
      <Field label="Codice collab del locale (se ce l'hai)" value={collab} onChangeText={(t) => setCollab(t.toUpperCase())} autoCapitalize="characters" placeholder="Es. BARCENTRALE" />
      <Field label="Codice promozionale" value={promoCode} onChangeText={(t) => setPromoCode(t.toUpperCase())} autoCapitalize="characters" />

      {settings.loyalty_enabled && rewards.length > 0 ? (
        <>
          <Subtitle>{`Tessera punti · ${balance} punti`}</Subtitle>
          {rewards.map((r) => {
            const usable = balance >= r.points_cost;
            const selected = reward?.id === r.id;
            return (
              <Card
                key={r.id}
                onPress={usable ? () => setRewardId(selected ? null : r.id) : undefined}
                style={[{ paddingVertical: Spacing.sm }, selected && { borderColor: Colors.primary, borderWidth: 2 }, !usable && { opacity: 0.5 }]}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: Colors.text }}>{selected ? '✓ ' : ''}{r.title}</Text>
                    <Muted>{usable ? `-${formatPrice(r.discount_cents)} · usa ${r.points_cost} punti` : `Servono ${r.points_cost} punti`}</Muted>
                  </View>
                </Row>
              </Card>
            );
          })}
        </>
      ) : null}

      <Subtitle>Pagamento</Subtitle>
      {paymentOptions.length > 0
        ? <Segmented options={paymentOptions} value={payment} onChange={setPayment} />
        : <Muted style={{ color: Colors.danger, marginBottom: Spacing.md }}>Nessun metodo di pagamento attivo: contatta il negozio.</Muted>}

      <Card>
        {comboSaving > 0 ? (
          <Row style={{ justifyContent: 'space-between' }}><Muted>Risparmio combo</Muted><Text style={{ color: Colors.success }}>-{formatPrice(comboSaving)}</Text></Row>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginTop: comboSaving > 0 ? 4 : 0 }}><Muted>Subtotale</Muted><Text style={{ color: Colors.text }}>{formatPrice(subtotal)}</Text></Row>
        {giftDiscount > 0 ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>🎁 {gift!.title}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(giftDiscount)}</Text></Row>
        ) : null}
        {reward ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>{reward.title}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(rewardDiscount)}</Text></Row>
        ) : null}
        {fulfillment === 'delivery' ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>Consegna</Muted><Text style={{ color: Colors.text }}>{deliveryFee === 0 ? 'Gratis' : formatPrice(deliveryFee)}</Text></Row>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>Totale stimato</Text>
          <Text style={{ fontWeight: '800', fontSize: 18, color: Colors.primary }}>{formatPrice(Math.max(0, subtotal - giftDiscount - rewardDiscount) + deliveryFee)}</Text>
        </Row>
        <Muted style={{ marginTop: 4 }}>Eventuali sconti vengono applicati alla conferma.</Muted>
      </Card>

      {belowMinimum ? <Muted style={{ color: Colors.danger, marginBottom: Spacing.md }}>Ordine minimo per la consegna: {formatPrice(settings.delivery_min_order_cents)}</Muted> : null}

      <Button
        title={payment === 'sumup' ? 'Paga con carta' : 'Conferma ordine'}
        onPress={submit}
        loading={submitting}
        disabled={lines.length === 0 || belowMinimum || fulfillmentOptions.length === 0 || paymentOptions.length === 0}
      />
    </Screen>
  );
}
