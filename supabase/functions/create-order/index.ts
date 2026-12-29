// Crea un ordine. I prezzi vengono SEMPRE ricalcolati qui dal database:
// il client invia solo id e quantità.
import { admin, env, requireUser } from '../_shared/clients.ts';
import type { User } from 'npm:@supabase/supabase-js@2';
import { guestOrderToken } from '../_shared/orderEmail.ts';
import { distanceM, parsePoint } from '../_shared/geo.ts';
import { normEmail, validEmail } from '../_shared/marketing.ts';
import { type Hours, currentOrNext, hasHours, isOpenAt, validSlot, whenLabel } from '../_shared/hours.ts';
import { promoDiscount, type RuleLine } from '../_shared/promoRules.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { notifyCustomer, notifyNewOrder } from '../_shared/orders.ts';
import { createCheckout } from '../_shared/sumup.ts';
import { balanceOf, refundRedemption } from '../_shared/loyalty.ts';
import { type ComboRule, findBestCombos, groupIntoCombos } from '../_shared/combos.ts';

interface CartLine {
  type: 'product' | 'combo';
  id: string;
  quantity: number;
  notes?: string;
  /** id delle aggiunte scelte (solo prodotti) */
  options?: string[];
  /** combo a scelta: prodotto e aggiunte scelti per ogni scelta */
  slots?: { slot_id: string; product_id: string; options?: string[] }[];
}

interface OptionSnapshot { group: string; name: string; price_cents: number }

interface Body {
  items: CartLine[];
  fulfillment: 'pickup' | 'delivery';
  payment_method: 'sumup' | 'cash';
  customer_name: string;
  phone: string;
  address?: string;
  scheduled_for?: string | null;
  notes?: string;
  promo_code?: string;
  reward_id?: string | null;
  /** codice del locale partner (programma Collab) */
  partner_code?: string;
  /** modalità bar: ordine dal QR del locale, anche senza account, consegnato al locale */
  guest_bar?: boolean;
  /** ordine senza account (menu aperto a tutti): serve l'email, si paga con carta */
  guest?: boolean;
  email?: string;
  /** consenso a offerte e promemoria (solo per chi ordina senza account) */
  marketing_consent?: boolean;
  /** coordinate dell'indirizzo di consegna, cercate dall'app (per il raggio massimo) */
  delivery_point?: { lat: number; lng: number } | null;
  /** 'web' per la web app: dopo il pagamento si torna sul sito invece che nell'app */
  client?: 'web' | 'native';
}

const clean = (s: unknown, max = 500) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

Deno.serve(handler(async (req) => {
  const body = (await req.json()) as Body;

  // ---- modalità bar (QR di un locale Collab): niente registrazione, consegna gratis al locale, solo carta ----
  let bar: { id: string; code: string; commission_rate: number; name: string; address: string; phone: string | null } | null = null;
  if (body.guest_bar) {
    const code = clean(body.partner_code, 20).toUpperCase();
    const { data: pr } = code
      ? await admin.from('partners').select('id, code, name, address, phone, commission_rate, active, guest_orders').eq('code', code).maybeSingle()
      : { data: null };
    if (!pr || !pr.active || !pr.guest_orders || !pr.address) throw new HttpError('Questo locale non accetta ordini dal QR');
    bar = { id: pr.id, code: pr.code, commission_rate: Number(pr.commission_rate), name: pr.name, address: pr.address, phone: pr.phone ?? null };
    body.fulfillment = 'delivery';
    body.payment_method = 'sumup';
    body.address = `${pr.name}, ${pr.address}`;
    body.phone = clean(body.phone, 40) || pr.phone || '-';
    body.reward_id = null;
  }
  // senza account solo in modalità bar; se il cliente ha fatto l'accesso l'ordine resta suo (punti, storico)
  let user: User | null = null;
  try { user = await requireUser(req); } catch (e) { if (!bar && !body.guest) throw e; }
  // ospite (senza account, fuori dalla modalità bar): email obbligatoria, solo carta
  const guestEmail = !user && !bar ? normEmail(body.email) : '';
  if (!user && !bar) {
    if (!validEmail(guestEmail)) throw new HttpError('Inserisci un\'email valida: ti mandiamo la conferma dell\'ordine');
    if (body.payment_method !== 'sumup') throw new HttpError('Senza account si può pagare solo con carta. Accedi per pagare in contanti.');
    body.reward_id = null;
  }

  // ---- validazione input ----
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
    throw new HttpError('Il carrello è vuoto');
  }
  for (const l of body.items) {
    if (!['product', 'combo'].includes(l.type) || typeof l.id !== 'string' ||
        !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 50 ||
        (l.options !== undefined && (!Array.isArray(l.options) || l.options.length > 20 || l.options.some((o) => typeof o !== 'string'))) ||
        (l.slots !== undefined && (!Array.isArray(l.slots) || l.slots.length > 10 || l.slots.some((x) =>
          !x || typeof x.slot_id !== 'string' || typeof x.product_id !== 'string' ||
          (x.options !== undefined && (!Array.isArray(x.options) || x.options.length > 20 || x.options.some((o) => typeof o !== 'string'))))))) {
      throw new HttpError('Carrello non valido');
    }
  }
  if (!['pickup', 'delivery'].includes(body.fulfillment)) throw new HttpError('Modalità non valida');
  if (!['sumup', 'cash'].includes(body.payment_method)) throw new HttpError('Metodo di pagamento non valido');
  const customerName = clean(body.customer_name, 120);
  const phone = clean(body.phone, 40);
  const address = clean(body.address, 300);
  if (!customerName || !phone) throw new HttpError(bar ? 'Inserisci il tuo nome' : 'Inserisci nome e telefono');
  if (!address) throw new HttpError('Inserisci il tuo indirizzo');

  let scheduledFor: string | null = null;
  if (body.scheduled_for) {
    const d = new Date(body.scheduled_for);
    if (isNaN(d.getTime()) || d.getTime() < Date.now() - 5 * 60_000) throw new HttpError('Orario non valido');
    scheduledFor = d.toISOString();
  }

  // ---- impostazioni negozio ----
  const { data: settings } = await admin.from('store_settings').select('*').eq('id', 1).single();
  if (!settings?.accepting_orders) throw new HttpError('Al momento non accettiamo ordini');
  if (settings.orders_resume_at && new Date(settings.orders_resume_at).getTime() > Date.now()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(settings.orders_resume_at)).map((x) => [x.type, x.value]));
    const when = `${p.weekday} ${p.day} ${p.month} alle ${p.hour}:${p.minute}`;
    throw new HttpError(`Gli ordini riprenderanno ${when}`);
  }
  // ---- orari: aperto adesso, oppure preordine per un orario in cui siamo aperti ----
  const hours = settings.hours as Hours | null;
  if (hasHours(hours)) {
    const now = Date.now();
    const maxDays = settings.preorder_days ?? 5;
    if (scheduledFor) {
      if (!validSlot(hours, new Date(scheduledFor).getTime(), now, settings.prep_time_minutes ?? 0, maxDays)) {
        throw new HttpError(`L'orario scelto non è più disponibile: scegline un altro (puoi ordinare fino a ${maxDays} giorni prima).`);
      }
    } else if (!isOpenAt(hours, now)) {
      const next = currentOrNext(hours, now);
      throw new HttpError(next
        ? `Ora siamo chiusi: riapriamo ${whenLabel(next.start, now)}. Scegli un orario per preordinare.`
        : 'Al momento siamo chiusi.');
    }
  }
  if (body.fulfillment === 'pickup' && !settings.pickup_enabled) throw new HttpError('Il ritiro non è disponibile');
  if (body.fulfillment === 'delivery' && !bar && !settings.delivery_enabled) throw new HttpError('La consegna non è disponibile');
  if (body.payment_method === 'cash' && !settings.cash_enabled) throw new HttpError('Il pagamento alla consegna non è disponibile');
  if (body.payment_method === 'sumup' && !settings.card_payments_enabled) throw new HttpError('Il pagamento con carta non è ancora attivo');

  // ---- prezzi dal DB ----
  const productIds = body.items.filter((l) => l.type === 'product').map((l) => l.id);
  const comboIds = body.items.filter((l) => l.type === 'combo').map((l) => l.id);
  const [{ data: products }, { data: combos }] = await Promise.all([
    productIds.length
      ? admin.from('products').select('id,name,price_cents,available,stock,bonus_every').in('id', productIds)
      : Promise.resolve({ data: [] as { id: string; name: string; price_cents: number; available: boolean; stock: number | null; bonus_every: number | null }[] }),
    comboIds.length
      ? admin.from('combos').select('id,name,price_cents,available').in('id', comboIds)
      : Promise.resolve({ data: [] as { id: string; name: string; price_cents: number; available: boolean }[] }),
  ]);
  const catalog = new Map<string, { name: string; price_cents: number; available: boolean }>();
  for (const p of products ?? []) catalog.set(`product:${p.id}`, p);
  for (const c of combos ?? []) catalog.set(`combo:${c.id}`, c);

  // ---- aggiunte: gruppi collegati ai prodotti nel carrello, con prezzi e regole dal DB ----
  const slotProductIds = body.items.flatMap((l) => (l.slots ?? []).map((x) => x.product_id));
  const linkProductIds = [...new Set([...productIds, ...slotProductIds])];
  const { data: links } = linkProductIds.length
    ? await admin.from('product_modifier_groups')
      .select('product_id, modifier_groups(id, name, min_select, max_select, price_cents, active, modifier_options(id, name, price_cents, available, only_products))')
      .in('product_id', linkProductIds)
    : { data: [] };
  type Group = { id: string; name: string; min_select: number; max_select: number | null; price_cents: number; active: boolean;
    modifier_options: { id: string; name: string; price_cents: number; available: boolean; only_products?: string[] | null }[] };
  const groupsByProduct = new Map<string, Group[]>();
  for (const link of (links ?? []) as unknown as { product_id: string; modifier_groups: Group | null }[]) {
    if (!link.modifier_groups?.active) continue;
    // gusti riservati ad altri prodotti (es. solo per il cornetto) non valgono per questo prodotto
    const g = { ...link.modifier_groups, modifier_options: link.modifier_groups.modifier_options.filter((o) => !o.only_products?.length || o.only_products.includes(link.product_id)) };
    groupsByProduct.set(link.product_id, [...(groupsByProduct.get(link.product_id) ?? []), g]);
  }

  // ---- combo a scelta: scelte, prodotti ammessi e regole sulle aggiunte ----
  type Slot = { id: string; combo_id: string; name: string; sort_order: number;
    combo_slot_products: { product_id: string; products: { id: string; name: string; available: boolean } | null }[];
    combo_slot_modifier_rules: { group_id: string; mode: 'included' | 'paid' | 'hidden'; max_select: number | null }[] };
  const { data: slotRows } = comboIds.length
    ? await admin.from('combo_slots')
      .select('id, combo_id, name, sort_order, combo_slot_products(product_id, products(id, name, available)), combo_slot_modifier_rules(group_id, mode, max_select)')
      .in('combo_id', comboIds)
    : { data: [] };
  const slotsByCombo = new Map<string, Slot[]>();
  for (const sl of (slotRows ?? []) as unknown as Slot[]) {
    slotsByCombo.set(sl.combo_id, [...(slotsByCombo.get(sl.combo_id) ?? []), sl].sort((a, b) => a.sort_order - b.sort_order));
  }

  function priceComboChoices(comboName: string, slots: Slot[], sel: NonNullable<CartLine['slots']>) {
    const picked: OptionSnapshot[] = [];
    let extra = 0;
    if (sel.length !== slots.length) throw new HttpError(`Completa tutte le scelte della combo "${comboName}"`);
    for (const slot of slots) {
      const s = sel.find((x) => x.slot_id === slot.id);
      const prod = s && slot.combo_slot_products.find((p) => p.product_id === s.product_id)?.products;
      if (!s || !prod) throw new HttpError(`Scelta non valida in "${slot.name}". Aggiorna il carrello.`);
      if (!prod.available) throw new HttpError(`"${prod.name}" non è più disponibile. Aggiorna il carrello.`);
      picked.push({ group: slot.name, name: prod.name, price_cents: 0 });
      const chosen = new Set(s.options ?? []);
      for (const g of groupsByProduct.get(prod.id) ?? []) {
        const rule = slot.combo_slot_modifier_rules.find((r) => r.group_id === g.id);
        const mode = rule?.mode ?? 'paid';
        const opts = g.modifier_options.filter((o) => chosen.has(o.id));
        if (mode === 'hidden' && opts.length) throw new HttpError(`"${g.name}" non è disponibile in questa combo`);
        const max = mode === 'included' ? (rule?.max_select ?? g.max_select) : g.max_select;
        if (max != null && opts.length > max) throw new HttpError(`In "${slot.name}" puoi scegliere al massimo ${max} in "${g.name}"`);
        if (mode === 'paid' && opts.length < g.min_select) throw new HttpError(`In "${slot.name}" scegli almeno ${g.min_select} in "${g.name}"`);
        for (const [i, o] of opts.entries()) {
          if (!o.available) throw new HttpError(`L'aggiunta "${o.name}" non è più disponibile. Aggiorna il carrello.`);
          chosen.delete(o.id);
          const p = mode === 'included' ? 0 : o.price_cents + (i === 0 ? (g.price_cents ?? 0) : 0);
          picked.push({ group: g.name, name: o.name, price_cents: p });
          extra += p;
        }
      }
      if (chosen.size) throw new HttpError('Alcune aggiunte non sono più disponibili. Aggiorna il carrello.');
    }
    return { picked, extra };
  }

  const lines = body.items.map((l) => {
    const item = catalog.get(`${l.type}:${l.id}`);
    if (!item || !item.available) throw new HttpError('Alcuni articoli non sono più disponibili. Aggiorna il carrello.');
    const comboSlots = l.type === 'combo' ? slotsByCombo.get(l.id) ?? [] : [];
    if (comboSlots.length) {
      const { picked, extra } = priceComboChoices(item.name, comboSlots, l.slots ?? []);
      return {
        item_type: l.type, product_id: null, combo_id: l.id, name: item.name,
        unit_price_cents: item.price_cents + extra, quantity: l.quantity,
        notes: clean(l.notes, 200) || null, options: picked as OptionSnapshot[] | null,
      };
    }
    let extra = 0;
    let options: OptionSnapshot[] | null = null;
    const groups = l.type === 'product' ? groupsByProduct.get(l.id) ?? [] : [];
    const chosen = new Set(l.options ?? []);
    if (chosen.size && l.type !== 'product') throw new HttpError('Carrello non valido');
    const picked: OptionSnapshot[] = [];
    for (const g of groups) {
      const sel = g.modifier_options.filter((o) => chosen.has(o.id));
      for (const [i, o] of sel.entries()) {
        if (!o.available) throw new HttpError(`L'aggiunta "${o.name}" non è più disponibile. Aggiorna il carrello.`);
        chosen.delete(o.id);
        // il prezzo fisso del gruppo si paga una volta: lo attribuiamo alla prima opzione scelta
        const fee = i === 0 ? (g.price_cents ?? 0) : 0;
        picked.push({ group: g.name, name: o.name, price_cents: o.price_cents + fee });
        extra += o.price_cents + fee;
      }
      if (sel.length < g.min_select) throw new HttpError(`Per "${item.name}" scegli almeno ${g.min_select} in "${g.name}"`);
      if (g.max_select != null && sel.length > g.max_select) throw new HttpError(`Per "${item.name}" puoi scegliere al massimo ${g.max_select} in "${g.name}"`);
    }
    if (chosen.size) throw new HttpError('Alcune aggiunte non sono più disponibili. Aggiorna il carrello.');
    if (picked.length) options = picked;
    return {
      item_type: l.type,
      product_id: l.type === 'product' ? l.id : null,
      combo_id: l.type === 'combo' ? l.id : null,
      name: item.name,
      unit_price_cents: item.price_cents + extra,
      quantity: l.quantity,
      notes: clean(l.notes, 200) || null,
      options,
    };
  });

  // ---- combo automatiche: i prodotti che formano una combo più conveniente vengono raggruppati ----
  const { data: comboRows } = await admin
    .from('combos')
    .select('id,name,price_cents,combo_items(product_id,quantity)')
    .eq('available', true);
  const rules: ComboRule[] = (comboRows ?? []).map((c) => ({
    id: c.id, name: c.name, price_cents: c.price_cents,
    items: (c.combo_items ?? []) as { product_id: string; quantity: number }[],
  }));
  // i prodotti con aggiunte restano fuori dalle combo automatiche
  const productLines = lines.filter((l) => l.item_type === 'product' && !l.options) as (typeof lines[number] & { product_id: string })[];
  const counts: Record<string, number> = {};
  const prices: Record<string, number> = {};
  for (const l of productLines) {
    counts[l.product_id] = (counts[l.product_id] ?? 0) + l.quantity;
    prices[l.product_id] = l.unit_price_cents;
  }
  const matches = findBestCombos(counts, prices, rules);
  const grouped = groupIntoCombos(productLines, matches);
  const finalLines = [
    ...grouped.comboLines.map((c) => ({
      item_type: 'combo' as const, product_id: null, combo_id: c.combo.id, name: c.combo.name,
      unit_price_cents: c.combo.price_cents, quantity: c.quantity, notes: c.notes, options: null,
    })),
    ...grouped.rest,
    ...lines.filter((l) => l.item_type === 'combo' || l.options),
  ];

  // ---- omaggi "ogni N, 1 in regalo" e pezzi a magazzino ----
  const bonusLines: typeof finalLines = [];
  for (const p of products ?? []) {
    const own = lines.filter((l) => l.item_type === 'product' && l.product_id === p.id);
    const paid = own.reduce((n, l) => n + l.quantity, 0);
    const free = p.bonus_every && p.bonus_every > 0 ? Math.floor(paid / p.bonus_every) : 0;
    if (p.stock != null && paid + free > p.stock) {
      let max = 0;
      while ((max + 1) + Math.floor((max + 1) / (p.bonus_every || Infinity)) <= p.stock) max++;
      throw new HttpError(p.stock <= 0
        ? `${p.name}: esauriti! Toglili dal carrello per continuare.`
        : `${p.name}: ne restano solo ${p.stock}${free ? ' (omaggi compresi)' : ''}. Puoi ordinarne al massimo ${max}.`);
    }
    if (free > 0) {
      // l'omaggio prende il gusto della riga con più pezzi
      const main = [...own].sort((a, b) => b.quantity - a.quantity)[0];
      bonusLines.push({
        item_type: 'product', product_id: p.id, combo_id: null, name: `${p.name} in omaggio 🎁`,
        unit_price_cents: 0, quantity: free, notes: `1 in regalo ogni ${p.bonus_every}`, options: main?.options ?? null,
      } as typeof finalLines[number]);
    }
  }
  finalLines.push(...bonusLines);

  const subtotal = finalLines.reduce((s, l) => s + l.unit_price_cents * l.quantity, 0);

  // ---- promozioni ----
  const now = new Date().toISOString();
  const promoCode = clean(body.promo_code, 40).toUpperCase();
  let promoQuery = admin.from('promotions').select('*').eq('active', true).neq('discount_type', 'none')
    .or(`starts_at.is.null,starts_at.lte.${now}`)
    .or(`ends_at.is.null,ends_at.gte.${now}`);
  promoQuery = promoCode ? promoQuery.eq('code', promoCode) : promoQuery.is('code', null);
  // promo personali: solo per il cliente a cui sono riservate
  promoQuery = user ? promoQuery.or(`user_id.is.null,user_id.eq.${user.id}`) : promoQuery.is('user_id', null);
  const { data: found } = await promoQuery;
  // promo "una sola volta": escluse se il cliente le ha già usate in un ordine valido
  let promos = found ?? [];
  const once = promos.filter((p) => p.single_use).map((p) => p.id);
  if (once.length && user) {
    const { data: used } = await admin.from('orders').select('promotion_id').eq('user_id', user.id).in('promotion_id', once)
      .not('status', 'in', '(pending_payment,payment_failed,cancelled)');
    const usedIds = new Set((used ?? []).map((o) => o.promotion_id));
    promos = promos.filter((p) => !usedIds.has(p.id));
  }
  if (promoCode && !promos.length) throw new HttpError('Codice promozionale non valido o scaduto');

  const ruleLines: RuleLine[] = finalLines.map((l) => ({
    product_id: l.product_id ?? l.combo_id ?? null,
    option_names: (l.options ?? []).map((o) => o.name),
    unit_cents: l.unit_price_cents, qty: l.quantity,
  }));
  let best: { id: string; discount: number } | null = null;
  for (const p of promos) {
    if (subtotal < p.min_order_cents) continue;
    const d = promoDiscount(p, ruleLines, subtotal);
    if (d <= 0) continue;
    if (!best || d > best.discount) best = { id: p.id, discount: d };
  }
  if (promoCode && !best) {
    const p = promos[0];
    if (p?.discount_type === 'second_half') throw new HttpError('Il codice vale solo con i prodotti della promo nel carrello');
    throw new HttpError('Il codice richiede un ordine minimo più alto');
  }
  const discount = best?.discount ?? 0;

  // promo "consegna gratis" (es. regalo personale): si somma agli altri sconti, anche con un codice
  let freeDeliveryPromo: string | null = null;
  {
    // per tutti (anche senza account) oppure personale per il cliente
    let fdq = admin.from('promotions').select('id, single_use, min_order_cents').eq('active', true).eq('free_delivery', true)
      .is('code', null).or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gte.${now}`);
    fdq = user ? fdq.or(`user_id.is.null,user_id.eq.${user.id}`) : fdq.is('user_id', null);
    const { data: fd } = await fdq;
    for (const p of fd ?? []) {
      if (subtotal < p.min_order_cents) continue;
      if (p.single_use) {
        if (!user) continue;
        const { count } = await admin.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
          .eq('free_delivery_promo_id', p.id).not('status', 'in', '(pending_payment,payment_failed,cancelled)');
        if (count) continue;
      }
      freeDeliveryPromo = p.id; break;
    }
  }

  // ---- consegna ----
  let deliveryFee = 0;
  if (body.fulfillment === 'delivery' && !bar) {
    if (subtotal < settings.delivery_min_order_cents) {
      throw new HttpError(`Ordine minimo per la consegna: € ${(settings.delivery_min_order_cents / 100).toFixed(2)}`);
    }
    const free = settings.delivery_free_over_cents != null && subtotal >= settings.delivery_free_over_cents;
    deliveryFee = free || freeDeliveryPromo ? 0 : settings.delivery_fee_cents;
    if (free) freeDeliveryPromo = null; // gratis comunque: il regalo resta per la prossima volta
  }

  // ---- raggio massimo di consegna (non mostrato prima: si controlla solo qui, all'invio) ----
  let distance: number | null = null;
  if (body.fulfillment === 'delivery' && !bar && address) {
    const shop = settings.store_lat != null && settings.store_lng != null ? { lat: settings.store_lat, lng: settings.store_lng } : null;
    const dest = parsePoint(body.delivery_point);
    if (shop && dest) distance = distanceM(shop, dest);
    const maxKm = Number(settings.delivery_max_km);
    // zona estesa riservata: oltre il raggio normale (o in certi paesi) solo con un ordine minimo più alto
    const { data: ext } = await admin.from('delivery_private').select('ext_km, ext_min_order_cents, ext_places').eq('id', 1).maybeSingle();
    const extKm = Number(ext?.ext_km ?? 0);
    const extMin = Number(ext?.ext_min_order_cents ?? 0);
    const inPlace = (ext?.ext_places ?? []).some((pl: string) => pl && address.toLowerCase().includes(pl.toLowerCase().split(' ')[0]));
    const beyond = distance != null && maxKm > 0 && distance > maxKm * 1000;
    const inExt = beyond && extKm > maxKm && distance! <= extKm * 1000;
    if ((inExt || inPlace) && extMin > 0 && subtotal < extMin) {
      throw new HttpError(`Per consegnare al tuo indirizzo serve un ordine di almeno € ${(extMin / 100).toFixed(2).replace('.', ',')}. Aggiungi qualcosa al carrello e ci vediamo presto!`);
    }
    if (beyond && !inExt) {
      const km = (distance! / 1000).toFixed(1).replace('.', ',');
      throw new HttpError(`Ci dispiace, consegniamo entro ${String(maxKm).replace('.', ',')} km da Cor Duls (${settings.address ?? 'Lodi'}). Il tuo indirizzo risulta a circa ${km} km. Se pensi sia un errore, controlla di aver scritto via, numero civico e città.`);
    }
    if (distance == null) console.warn('Distanza non verificata per', address);
  }

  // ---- tessera punti: premio scelto dal cliente ----
  let reward: { id: string; title: string; points_cost: number; discount_cents: number } | null = null;
  let rewardDiscount = 0;
  if (body.reward_id && user) {
    if (!settings.loyalty_enabled) throw new HttpError('La tessera punti non è attiva');
    const { data: r } = await admin.from('loyalty_rewards').select('id,title,points_cost,discount_cents,active')
      .eq('id', body.reward_id).maybeSingle();
    if (!r || !r.active) throw new HttpError('Premio non disponibile');
    const balance = await balanceOf(user.id);
    if (balance < r.points_cost) throw new HttpError(`Ti servono ${r.points_cost} punti, ne hai ${balance}`);
    reward = r;
    rewardDiscount = Math.min(r.discount_cents, subtotal - discount);
  }

  const total = subtotal - discount - rewardDiscount + deliveryFee;

  // ---- programma Collab: il locale matura una commissione sui prodotti (esclusa la consegna) ----
  let partner: { id: string; code: string; commission_rate: number } | null = null;
  const partnerCode = clean(body.partner_code, 20).toUpperCase();
  if (bar) {
    partner = { id: bar.id, code: bar.code, commission_rate: bar.commission_rate };
  } else if (partnerCode) {
    const { data: pr } = await admin.from('partners').select('id, code, commission_rate, active').eq('code', partnerCode).maybeSingle();
    if (!pr || !pr.active) throw new HttpError('Codice collab non valido');
    partner = { id: pr.id, code: pr.code, commission_rate: Number(pr.commission_rate) };
  }
  const partnerCommission = partner ? Math.round(((total - deliveryFee) * partner.commission_rate) / 100) : 0;
  if (body.payment_method === 'sumup' && total < 100) throw new HttpError('Importo minimo per il pagamento con carta: € 1,00');

  // ---- salvataggio ----
  const { data: order, error: orderErr } = await admin.from('orders').insert({
    user_id: user?.id ?? null,
    status: body.payment_method === 'cash' ? 'received' : 'pending_payment',
    fulfillment: body.fulfillment,
    payment_method: body.payment_method,
    subtotal_cents: subtotal,
    discount_cents: discount,
    delivery_fee_cents: deliveryFee,
    total_cents: total,
    promotion_id: best?.id ?? null,
    free_delivery_promo_id: body.fulfillment === 'delivery' ? freeDeliveryPromo : null,
    promo_code: promoCode || null,
    reward_id: reward?.id ?? null,
    reward_title: reward?.title ?? null,
    points_redeemed: reward?.points_cost ?? 0,
    reward_discount_cents: rewardDiscount,
    customer_name: customerName,
    phone,
    address,
    guest_email: guestEmail || null,
    delivery_distance_m: distance,
    partner_id: partner?.id ?? null,
    partner_code: partner?.code ?? null,
    partner_rate: partner?.commission_rate ?? null,
    partner_commission_cents: partnerCommission,
    scheduled_for: scheduledFor,
    notes: clean(body.notes, 500) || null,
  }).select().single();
  if (orderErr || !order) throw orderErr ?? new Error('Ordine non creato');

  const { error: itemsErr } = await admin.from('order_items').insert(finalLines.map((l) => ({ ...l, order_id: order.id })));
  if (itemsErr) {
    await admin.from('orders').delete().eq('id', order.id);
    throw itemsErr;
  }
  // scala i pezzi a magazzino (restituiti se l'ordine viene annullato o non pagato)
  const { error: stockErr } = await admin.rpc('reserve_order_stock', { p_order: order.id });
  if (stockErr) {
    await admin.from('orders').delete().eq('id', order.id);
    const m = /STOCK\|(.+)\|(-?\d+)/.exec(stockErr.message ?? '');
    if (m) throw new HttpError(Number(m[2]) > 0 ? `${m[1]}: ne restano solo ${m[2]}. Aggiorna il carrello.` : `${m[1]}: esauriti! Toglili dal carrello per continuare.`);
    throw stockErr;
  }

  // scala subito i punti del premio (restituiti se l'ordine viene annullato o non pagato)
  if (reward && user) {
    const { error: txErr } = await admin.from('loyalty_transactions').insert({
      user_id: user.id, points: -reward.points_cost, reason: 'redeem', order_id: order.id, note: reward.title,
    });
    if (txErr) {
      await admin.from('orders').delete().eq('id', order.id);
      throw txErr;
    }
  }

  // aggiorna i dati del profilo per i prossimi ordini
  // ospite: ricordiamo il contatto e, se l'ha dato, il consenso a offerte e promemoria
  if (guestEmail) {
    const contact: Record<string, unknown> = { email: guestEmail, name: customerName };
    if (body.marketing_consent === true) Object.assign(contact, { marketing_consent: true, consent_at: new Date().toISOString(), unsubscribed_at: null });
    await admin.from('guest_contacts').upsert(contact, { onConflict: 'email' });
  }
  // (in modalità bar l'indirizzo è quello del locale: non lo salviamo nel profilo)
  if (user) {
    await admin.from('profiles').update({
      full_name: customerName, ...(bar ? {} : { phone, ...(address ? { address } : {}) }),
    }).eq('id', user.id);
  }

  if (body.payment_method === 'cash') {
    await Promise.all([notifyNewOrder(order), notifyCustomer(order, 'received')]);
    return json({ order_id: order.id });
  }

  // ---- pagamento SumUp ----
  const fnBase = `${env('SUPABASE_URL')}/functions/v1`;
  try {
    const checkout = await createCheckout({
      reference: order.id,
      amountCents: total,
      description: `Cor Duls - Ordine #${order.number}`,
      webhookUrl: `${fnBase}/sumup-webhook`,
      redirectUrl: `${fnBase}/payment-return?order=${order.id}${body.client === 'web' || !user ? '&web=1' : ''}`,
    });
    await admin.from('orders').update({ sumup_checkout_id: checkout.id }).eq('id', order.id);
    if (!checkout.hosted_checkout_url) throw new Error('hosted_checkout_url mancante');
    return json({
      order_id: order.id, checkout_url: checkout.hosted_checkout_url,
      ...(user ? {} : { guest_token: await guestOrderToken(order.id) }),
    });
  } catch (e) {
    console.error(e);
    await admin.from('orders').update({ status: 'payment_failed' }).eq('id', order.id);
    await refundRedemption(order);
    throw new HttpError('Impossibile avviare il pagamento. Riprova.', 502);
  }
}));
