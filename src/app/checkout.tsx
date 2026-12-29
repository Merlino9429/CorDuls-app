import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, Row, Screen, Segmented, Subtitle, ToggleRow } from '@/components/ui';
import { AFTER_LOGIN_KEY, track } from '@/lib/track';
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
import { clearPromoCode, getPromoCode } from '@/lib/promoLink';
import { freeItems, useCurrentBonus } from '@/lib/bonus';
import { isLive } from '@/lib/autoPromo';
import { promoDiscount, type RuleLine } from '@/lib/promoRules';
import { hasHours, nextDates, romeTime, slotDays, whenLabel } from '@/lib/hours';
import { nextOpenText, storeStatus } from '@/lib/storeStatus';
import { getGuestName, saveGuestName, useGuestBar } from '@/lib/guestBar';

type Fulfillment = 'pickup' | 'delivery';
type Payment = 'sumup' | 'cash';

const SLOT_MINUTES = 15;

/** Senza orari impostati: fasce da "adesso + preparazione" per le prossime ~4 ore. */
function buildSlots(prepMinutes: number) {
  const start = new Date(Date.now() + prepMinutes * 60_000);
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil(start.getMinutes() / SLOT_MINUTES) * SLOT_MINUTES);
  return [{ date: '', times: Array.from({ length: 16 }, (_, i) => start.getTime() + i * SLOT_MINUTES * 60_000) }];
}

export default function CheckoutScreen() {
  const { session, profile } = useAuth();
  const { lines, subtotal: productsTotal, clear } = useCart();
  const bonusLines = useCurrentBonus(lines);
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
  const [gifts, setGifts] = useState<Promotion[]>([]);
  const { bar } = useGuestBar();
  // ordine senza account (fuori dalla modalità bar): email obbligatoria, solo carta
  const isGuest = !session && !bar;
  const [email, setEmail] = useState('');
  const [marketing, setMarketing] = useState(false);
  const [showPromo, setShowPromo] = useState(false);
  const [showSlots, setShowSlots] = useState(false);
  const [slotDay, setSlotDay] = useState<string | null>(null);
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim());

  useEffect(() => { track('checkout_view', { guest: !session }, true); }, [session]);

  // carrello salvato per il promemoria via email (solo con il consenso: lo verifica il server)
  const cartItems = JSON.stringify(lines.map((l) => ({ type: l.type, id: l.id, quantity: l.quantity, options: l.type === 'product' ? l.options?.map((o) => o.id) : undefined })));
  useEffect(() => {
    if (bar || lines.length === 0) return;
    if (!session && !(emailOk && marketing)) return;
    const t = setTimeout(() => {
      callFunction('save-cart', {
        items: JSON.parse(cartItems),
        ...(session ? {} : { email: email.trim(), name: name.trim(), marketing_consent: true }),
      }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [cartItems, session, bar, emailOk, marketing, email, name, lines.length]);

  // modalità bar senza account: ricordiamo il nome per il prossimo ordine
  useEffect(() => {
    if (bar && !session) getGuestName().then((n) => { if (n) setName(n); });
  }, [bar, session]);

  // promo personale (es. sconto regalato dal negozio): applicata in automatico se non si usa un codice
  useEffect(() => {
    const uid = session?.user.id;
    (async () => {
      // personali (solo per chi ha l'account) + quelle per tutti senza codice (es. Natale -20%)
      const { data } = await supabase.from('promotions').select('*').eq('active', true).is('code', null).neq('discount_type', 'none')
        .or(uid ? `user_id.is.null,user_id.eq.${uid}` : 'user_id.is.null');
      const list = ((data as Promotion[]) ?? []).filter((p) => isLive(p) && (!p.user_id || p.user_id === uid));
      const once = list.filter((p) => p.single_use).map((p) => p.id);
      let usedIds = new Set<string>();
      if (once.length && uid) {
        const { data: used } = await supabase.from('orders').select('promotion_id').eq('user_id', uid).in('promotion_id', once)
          .not('status', 'in', '(pending_payment,payment_failed,cancelled)');
        usedIds = new Set((used ?? []).map((o) => o.promotion_id as string));
      }
      setGifts(list.filter((p) => !usedIds.has(p.id)));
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

  useEffect(() => { getSavedCollabCode().then((c) => { if (c) setCollab(c); }); }, []);
  // codice sconto arrivato da un link (es. email): già inserito
  useEffect(() => { getPromoCode().then((c) => { if (c) setPromoCode((cur) => cur || c); }); }, []);
  // anteprima dello sconto del codice (il calcolo vero lo fa il server alla conferma)
  const [codePromo, setCodePromo] = useState<{ title: string; discount_type: string; discount_value: number; min_order_cents: number } | null>(null);
  useEffect(() => {
    const c = promoCode.trim();
    if (c.length < 3) { setCodePromo(null); return; }
    const t = setTimeout(() => {
      supabase.rpc('check_promo_code', { p_code: c }).then(({ data }) => setCodePromo((data as typeof codePromo[])?.[0] ?? null), () => setCodePromo(null));
    }, 400);
    return () => clearTimeout(t);
  }, [promoCode]);

  if (!settings) return <Loading />;

  // regalo "consegna gratis" (promo personale): si somma agli altri sconti
  const freeDeliveryGift = gifts.find((p) => p.free_delivery && subtotal >= p.min_order_cents) ?? null;
  const deliveryFee = fulfillment === 'delivery'
    ? (freeDeliveryGift || (settings.delivery_free_over_cents != null && subtotal >= settings.delivery_free_over_cents) ? 0 : settings.delivery_fee_cents)
    : 0;
  const belowMinimum = fulfillment === 'delivery' && subtotal < settings.delivery_min_order_cents;
  const status = storeStatus(settings);
  // giorni e orari prenotabili (oggi + fino a N giorni)
  const days = hasHours(settings.hours)
    ? slotDays(settings.hours, Date.now(), settings.prep_time_minutes, settings.preorder_days ?? 5)
    : buildSlots(settings.prep_time_minutes);
  const mustSchedule = !status.open; // chiusi adesso: si può solo preordinare
  const activeDay = days.find((d) => d.date === slotDay) ?? days[0];
  // "prima possibile" quando siamo chiusi = primo orario disponibile
  const firstSlot = days[0]?.times[0] ?? null;
  const preDays = settings.preorder_days ?? 5;
  const calendar = hasHours(settings.hours) ? nextDates(Date.now(), preDays) : [];
  const what = fulfillment === 'delivery' ? 'consegna' : 'ritiro';
  const reward = settings.loyalty_enabled ? rewards.find((r) => r.id === rewardId && balance >= r.points_cost) ?? null : null;
  const rewardDiscount = reward ? Math.min(reward.discount_cents, subtotal) : 0;
  const codeDiscount = codePromo && subtotal >= codePromo.min_order_cents
    ? (codePromo.discount_type === 'percent' ? Math.round((subtotal * Math.min(codePromo.discount_value, 100)) / 100) : Math.min(codePromo.discount_value, subtotal))
    : 0;
  // come il server: tra le promo automatiche vince lo sconto più alto (anche "il secondo a metà")
  const ruleLines: RuleLine[] = lines.map((l) => ({ product_id: l.id, option_names: (l.options ?? []).map((o) => o.name), unit_cents: l.price_cents, qty: l.quantity }));
  const giftBest = gifts.map((p) => ({ p, d: promoDiscount(p, ruleLines, subtotal) })).sort((a, b) => b.d - a.d)[0];
  const gift = giftBest && giftBest.d > 0 ? giftBest.p : null;
  const giftDiscount = gift && !promoCode.trim()
    ? giftBest!.d
    : 0;

  const submit = async () => {
    if (mustSchedule && !slot && !firstSlot) {
      showAlert('Siamo chiusi', `${nextOpenText(status.nextOpen)}.`);
      return;
    }
    const missing = !name.trim() ? 'nome' : !phone.trim() ? 'telefono' : isGuest && !emailOk ? 'email' : !address.trim() ? 'indirizzo' : null;
    if (missing) {
      track('checkout_error', { field: missing });
      const msg: Record<string, string> = {
        nome: 'Scrivi il tuo nome.', telefono: 'Scrivi il tuo numero di telefono: ti chiamiamo se serve per la consegna.',
        email: 'Scrivi un\'email valida: ti mandiamo la conferma dell\'ordine.', indirizzo: 'Scrivi l\'indirizzo (via, numero civico, città).',
      };
      showAlert('Manca un dato', msg[missing]);
      return;
    }
    track('order_submit', { guest: isGuest, payment: isGuest ? 'sumup' : payment });
    setSubmitting(true);
    try {
      // raggio massimo di consegna: la distanza la verifica il server, qui cerchiamo solo le coordinate
      const shop = settings.store_lat != null && settings.store_lng != null ? { lat: settings.store_lat, lng: settings.store_lng } : null;
      const deliveryPoint = fulfillment === 'delivery' && shop && settings.delivery_max_km
        ? await geocodeAddress(address, shop, Number(settings.delivery_max_km)).catch(() => null)
        : null;
      const res = await callFunction<{ order_id: string; checkout_url?: string; guest_token?: string }>('create-order', {
        items: lines.map((l) => ({ type: l.type, id: l.id, quantity: l.quantity, notes: l.notes, options: l.type === 'product' ? l.options?.map((o) => o.id) : undefined, slots: l.slots })),
        fulfillment,
        payment_method: isGuest ? 'sumup' : payment,
        ...(isGuest ? { guest: true, email: email.trim(), marketing_consent: marketing } : {}),
        customer_name: name,
        phone,
        address: address.trim(),
        delivery_point: deliveryPoint,
        scheduled_for: slot ?? (mustSchedule && firstSlot ? new Date(firstSlot).toISOString() : null),
        notes,
        promo_code: promoCode.trim() || undefined,
        reward_id: reward?.id ?? null,
        client: Platform.OS === 'web' ? 'web' : 'native',
        partner_code: normalizeCollabCode(collab) || undefined,
      });
      await saveCollabCode(collab);
      if (promoCode.trim()) await clearPromoCode();
      track('order_created', { guest: isGuest });

      if (res.checkout_url && Platform.OS === 'web') {
        // web app: si va sulla pagina SumUp, che al termine riporta su /order/<id>
        await AsyncStorage.setItem(PENDING_PAYMENT_KEY, res.order_id);
        window.location.assign(res.checkout_url);
        return;
      }
      if (res.checkout_url && res.guest_token) {
        await WebBrowser.openAuthSessionAsync(res.checkout_url, Linking.createURL('/'));
        router.replace(`/ordine-bar?o=${res.order_id}&t=${res.guest_token}`);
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
      track('order_failed', { reason: (e as Error).message.slice(0, 80) });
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
        {lines.length > 0 ? (
          <Card>
            <Text style={{ fontWeight: '800', color: Colors.text, marginBottom: 4 }}>🛒 Il tuo carrello è pronto</Text>
            {lines.map((l) => <Muted key={l.key}>{l.quantity}× {l.name}{l.options?.length ? ` (${l.options.map((x) => x.name).join(', ')})` : ''}</Muted>)}
            {promoCode ? <Text style={{ color: Colors.success, fontWeight: '700', marginTop: 6 }}>🏷️ Codice {promoCode} salvato: lo trovi già inserito quando riapriamo.</Text> : null}
          </Card>
        ) : null}
        <Button title="Torna al menu" variant="secondary" onPress={() => router.replace('/')} />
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

  if (bar && mustSchedule) {
    return (
      <Screen>
        <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
          <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>🌙 Ora siamo chiusi</Text>
          <Muted>{nextOpenText(status.nextOpen)}: il carrello resta salvato.</Muted>
          {status.text ? <Muted style={{ marginTop: 4 }}>🕒 {status.text}</Muted> : null}
        </Card>
        <Button title="Torna al menu" variant="secondary" onPress={() => router.replace('/')} />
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
          {giftDiscount > 0 ? (
            <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>🎁 {gift!.title}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(giftDiscount)}</Text></Row>
          ) : null}
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>Consegna al bar</Muted><Text style={{ color: Colors.success }}>Gratis</Text></Row>
          <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>Totale</Text>
            <Text style={{ fontWeight: '800', fontSize: 18, color: Colors.primary }}>{formatPrice(subtotal - giftDiscount)}</Text>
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
    ...(settings.cash_enabled && !isGuest ? [{ value: 'cash' as const, label: fulfillment === 'delivery' ? '💶 Alla consegna' : '💶 Al ritiro' }] : []),
  ];

  return (
    <Screen>
      <Subtitle>{'Come vuoi ricevere l\'ordine?'}</Subtitle>
      <Segmented options={fulfillmentOptions} value={fulfillment} onChange={setFulfillment} />

      {isGuest ? (
        <Card style={{ backgroundColor: Colors.primarySoft }}>
          <Text style={{ fontWeight: '700', color: Colors.text }}>Ordini senza account: ti serve solo l&apos;email per la conferma.</Text>
          <Pressable onPress={() => { track('login_prompt', { from: 'checkout' }); AsyncStorage.setItem(AFTER_LOGIN_KEY, 'checkout').catch(() => {}); router.push('/login?next=checkout'); }} style={{ marginTop: 6 }}>
            <Text style={{ color: Colors.primary, fontWeight: '700' }}>Hai un account? Accedi per la tessera punti →</Text>
          </Pressable>
        </Card>
      ) : null}

      <Subtitle>Quando?</Subtitle>
      {mustSchedule ? (
        <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 1 }}>
          <Text style={{ fontWeight: '800', color: Colors.primaryDark }}>🌙 Ora siamo chiusi · {nextOpenText(status.nextOpen).replace('Riapriamo', 'riapriamo')}</Text>
          <Muted>Puoi già ordinare: lo prepariamo per il primo orario disponibile o per quando vuoi tu.</Muted>
        </Card>
      ) : null}
      <Row style={{ flexWrap: 'wrap', marginBottom: Spacing.sm }}>
        <Button
          title={mustSchedule && firstSlot ? `⚡ Prima possibile · ${whenLabel(firstSlot)}` : '⚡ Prima possibile'}
          variant={slot === null ? 'primary' : 'secondary'}
          onPress={() => { setSlot(null); setShowSlots(false); }}
          style={{ paddingVertical: 8, minHeight: 38 }} />
        <Button
          title={slot ? `📅 ${days[0]?.date ? whenLabel(new Date(slot).getTime()) : `Ore ${romeTime(new Date(slot).getTime())}`}` : `📅 Programma ${what}`}
          variant={slot ? 'primary' : 'secondary'}
          onPress={() => setShowSlots((v) => !v)}
          style={{ paddingVertical: 8, minHeight: 38 }} />
      </Row>
      {showSlots ? (
        <Card>
          {calendar.length ? (
            <Row style={{ gap: 6, marginBottom: Spacing.md }}>
              {calendar.map((c, i) => {
                const has = days.some((d) => d.date === c.date && d.times.length > 0);
                const on = activeDay?.date === c.date;
                return (
                  <Pressable key={c.date} disabled={!has} onPress={() => setSlotDay(c.date)}
                    accessibilityRole="button" accessibilityState={{ selected: on, disabled: !has }}
                    style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 12, borderWidth: 1,
                      borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary : has ? Colors.card : '#F1ECE7', opacity: has ? 1 : 0.6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: on ? '#fff' : Colors.textMuted, textTransform: 'uppercase' }}>{i === 0 ? 'Oggi' : c.dow}</Text>
                    <Text style={{ fontSize: 20, fontWeight: '900', color: on ? '#fff' : has ? Colors.text : Colors.textMuted }}>{c.day}</Text>
                    <Text style={{ fontSize: 10, color: on ? '#fff' : Colors.textMuted }}>{has ? ' ' : 'chiuso'}</Text>
                  </Pressable>
                );
              })}
            </Row>
          ) : null}
          {days.length === 0 ? <Muted>Nessun orario disponibile nei prossimi giorni.</Muted> : null}
          {activeDay?.date ? <Text style={{ fontWeight: '800', color: Colors.text, marginBottom: 6 }}>Orari di {whenLabel(activeDay.times[0]).replace(/ alle .*/, '')}</Text> : null}
          <Row style={{ flexWrap: 'wrap', gap: 6 }}>
            {(activeDay?.times ?? []).map((t) => {
              const iso = new Date(t).toISOString();
              return (
                <Button key={t} title={romeTime(t)} variant={slot === iso ? 'primary' : 'secondary'}
                  onPress={() => { setSlot(iso); setShowSlots(false); }}
                  style={{ paddingVertical: 6, paddingHorizontal: 12, minHeight: 34 }} />
              );
            })}
          </Row>
        </Card>
      ) : null}
      {slot && days[0]?.date ? <Muted style={{ marginBottom: Spacing.md }}>{fulfillment === 'delivery' ? 'Consegna' : 'Ritiro'} {whenLabel(new Date(slot).getTime())}</Muted> : null}

      <Subtitle>I tuoi dati</Subtitle>
      <Field label="Nome" value={name} onChangeText={setName} />
      <Field label="Telefono" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      {isGuest ? <Field label="Email (per la conferma)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /> : null}
      <Field
        label={fulfillment === 'delivery' ? 'Indirizzo di consegna *' : 'Il tuo indirizzo *'}
        value={address}
        onChangeText={setAddress}
        placeholder={fulfillment === 'delivery' ? 'Via, numero civico, città, citofono' : 'Via, numero civico, città'}
        autoComplete="street-address"
      />
      <Field label="Note per il negozio" value={notes} onChangeText={setNotes} multiline maxLength={500} />
      {/* il codice collab arriva dal link del locale: niente campo da compilare */}
      {showPromo || promoCode ? (
        <>
          <Field label="Codice sconto" value={promoCode} onChangeText={(t) => setPromoCode(t.toUpperCase())} autoCapitalize="characters" />
          {codePromo ? <Muted style={{ color: Colors.success, marginTop: -Spacing.sm, marginBottom: Spacing.md }}>✓ {codePromo.discount_type === 'percent' ? `Sconto del ${codePromo.discount_value}%` : `Sconto di ${formatPrice(codePromo.discount_value)}`} applicato{subtotal < codePromo.min_order_cents ? ` da ${formatPrice(codePromo.min_order_cents)} di spesa` : ''}</Muted> : null}
        </>
      ) : (
        <Pressable onPress={() => setShowPromo(true)} style={{ marginBottom: Spacing.md }}>
          <Text style={{ color: Colors.primary, fontWeight: '700' }}>Hai un codice sconto?</Text>
        </Pressable>
      )}
      {isGuest ? (
        <ToggleRow
          label="Offerte e promemoria"
          hint="Voglio ricevere sconti, novità e promemoria via email. Puoi disiscriverti quando vuoi."
          value={marketing}
          onChange={setMarketing}
        />
      ) : null}

      {settings.loyalty_enabled && rewards.length > 0 && !isGuest ? (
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
        ? <Segmented options={paymentOptions} value={isGuest ? 'sumup' : payment} onChange={setPayment} />
        : <Muted style={{ color: Colors.danger, marginBottom: Spacing.md }}>{isGuest ? 'Senza account al momento non si può pagare: accedi per pagare in contanti.' : 'Nessun metodo di pagamento attivo: contatta il negozio.'}</Muted>}
      {isGuest && paymentOptions.length > 0 && settings.cash_enabled ? <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Senza account si paga con carta, Apple Pay o Google Pay. Per i contanti accedi.</Muted> : null}

      <Card>
        {comboSaving > 0 ? (
          <Row style={{ justifyContent: 'space-between' }}><Muted>Risparmio combo</Muted><Text style={{ color: Colors.success }}>-{formatPrice(comboSaving)}</Text></Row>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginTop: comboSaving > 0 ? 4 : 0 }}><Muted>Subtotale</Muted><Text style={{ color: Colors.text }}>{formatPrice(subtotal)}</Text></Row>
        {giftDiscount > 0 ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>🎁 {gift!.title}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(giftDiscount)}</Text></Row>
        ) : null}
        {freeItems(bonusLines).filter((f) => f.free > 0).map((f) => (
          <Row key={f.id} style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>🎁 {f.free}× {f.name} in omaggio</Muted><Text style={{ color: Colors.success }}>Gratis</Text></Row>
        ))}
        {codeDiscount > 0 ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>🏷️ Codice {promoCode.trim()}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(codeDiscount)}</Text></Row>
        ) : null}
        {reward ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>{reward.title}</Muted><Text style={{ color: Colors.success }}>-{formatPrice(rewardDiscount)}</Text></Row>
        ) : null}
        {fulfillment === 'delivery' ? (
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><Muted>Consegna{freeDeliveryGift && deliveryFee === 0 ? (freeDeliveryGift.user_id ? ' 🎁 regalo per te' : ' 🛵 promo') : ''}</Muted><Text style={{ color: deliveryFee === 0 ? Colors.success : Colors.text, fontWeight: deliveryFee === 0 ? '700' : '400' }}>{deliveryFee === 0 ? 'Gratis' : formatPrice(deliveryFee)}</Text></Row>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>Totale stimato</Text>
          <Text style={{ fontWeight: '800', fontSize: 18, color: Colors.primary }}>{formatPrice(Math.max(0, subtotal - codeDiscount - giftDiscount - rewardDiscount) + deliveryFee)}</Text>
        </Row>
        <Muted style={{ marginTop: 4 }}>Eventuali sconti vengono applicati alla conferma.</Muted>
      </Card>

      {belowMinimum ? <Muted style={{ color: Colors.danger, marginBottom: Spacing.md }}>Ordine minimo per la consegna: {formatPrice(settings.delivery_min_order_cents)}</Muted> : null}

      <Button
        title={(isGuest || payment === 'sumup' ? 'Paga con carta' : 'Conferma ordine') + (mustSchedule || slot ? ' · preordine' : '')}
        onPress={submit}
        loading={submitting}
        disabled={lines.length === 0 || belowMinimum || fulfillmentOptions.length === 0 || paymentOptions.length === 0}
      />
    </Screen>
  );
}
