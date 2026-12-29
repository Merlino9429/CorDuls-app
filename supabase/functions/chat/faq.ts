// Risponditore automatico gratuito (senza intelligenza artificiale): riconosce le domande più comuni
// dalle parole usate e risponde con i dati veri dell'app. Se la domanda non è chiara o serve una persona
// restituisce handoff, e la chat passa a Raffaella.
import { admin } from '../_shared/clients.ts';
import { promoValueText } from '../_shared/promoRules.ts';
import { currentOrNext, hoursText, isOpenAt, whenLabel, type Hours } from '../_shared/hours.ts';

export type FaqResult = { text: string; handoff?: string };

const eur = (c: number) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const has = (t: string, re: RegExp) => re.test(t);

const STATUS_IT: Record<string, string> = {
  pending_payment: 'in attesa del pagamento', paid: 'ricevuto', confirmed: 'confermato', preparing: 'in preparazione',
  ready: 'pronto', out_for_delivery: 'in consegna', delivered: 'consegnato', completed: 'completato',
  cancelled: 'annullato', payment_failed: 'pagamento non riuscito',
};

export async function faqReply(raw: string, userId: string | null): Promise<FaqResult> {
  const t = norm(raw);

  // 1. serve una persona
  if (has(t, /\b(parla|parlare|persona|umano|operatore|raffaella|titolare|telefon|chiamar)/)) return { text: '', handoff: 'Vuole parlare con te' };
  if (has(t, /(non (e )?arrivat|non arriva|ritardo|in ritardo|sbagliat|manca|mancava|rimbors|annull|reclam|problema|addebit|pagato due|freddo|rotto)/)) return { text: '', handoff: 'Problema con un ordine' };
  if (has(t, /(allerg|intolleran|glutine|lattosio|vegan|celiac|ingredient|uova|frutta secca|noccio(?!la\b))/)) return { text: '', handoff: 'Domanda su allergie/ingredienti' };
  if (has(t, /(torta|eventi|evento|festa|compleanno|matrimon|battesim|ingrosso|grandi quantit|collaboraz|lavora con voi|lavoro|curriculum|fattura)/)) return { text: '', handoff: 'Richiesta speciale (torte, eventi, lavoro, fatture)' };

  const [s, prods, links, opts, promos] = await Promise.all([
    admin.from('store_settings').select('*').eq('id', 1).single(),
    admin.from('products').select('id, name, price_cents, stock').eq('available', true).order('sort_order'),
    admin.from('product_modifier_groups').select('product_id, group_id'),
    admin.from('modifier_options').select('group_id, name, description, only_products').eq('available', true).order('sort_order'),
    admin.from('promotions').select('title, description, code, discount_type, discount_value, min_order_cents, starts_at, ends_at, show_in_app, free_delivery')
      .eq('active', true).is('user_id', null).eq('show_in_app', true).neq('discount_type', 'none'),
  ]);
  const st = s.data!;
  const now = Date.now();
  const hours = st.hours as Hours | null;
  const open = (hours ? isOpenAt(hours, now) : true) && st.accepting_orders;
  const w = hours ? currentOrNext(hours, now) : null;
  const products = prods.data ?? [];

  const parts: string[] = [];

  // 2. stato del proprio ordine
  if (has(t, /(mio ordine|ordine|stato|dov e|a che punto|quando arriva)/) && !has(t, /(come (si )?ordin|posso ordinare|ordinare)/)) {
    if (!userId) return { text: '', handoff: 'Chiede dello stato del suo ordine (ospite)' };
    const { data: o } = await admin.from('orders').select('number, status, scheduled_for').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!o) return { text: '', handoff: 'Chiede di un ordine che non trovo' };
    parts.push(`Il tuo ordine #${o.number} è ${STATUS_IT[o.status] ?? o.status}${o.scheduled_for ? `, programmato per ${whenLabel(Date.parse(o.scheduled_for), now)}` : ''}. Lo segui anche da "Ordini" nell'app.`);
  }

  // 3. orari
  if (has(t, /(orari|orario|aperti|aperto|aprite|apre|chiudete|chiude|chiuso|chiusi|stasera|oggi|domani|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|che ora|fino a che)/)) {
    parts.push(open
      ? `Ora siamo aperti${w ? ` e accettiamo ordini fino ${whenLabel(w.end, now).replace(/^oggi /, '')}` : ''} 🧇`
      : `Ora siamo chiusi${w ? `: riapriamo ${whenLabel(w.start, now)}` : ''}. Puoi già preordinare dall'app scegliendo giorno e ora.`);
    if (hours) parts.push(`Orari: ${hoursText(hours)}.`);
  }

  // 4. consegna
  if (has(t, /(consegn|domicilio|portate|portare|delivery|zona|zone|km|arrivate|arrivi a|spedi)/)) {
    const nowMs = Date.now();
    const freeNow = (promos.data ?? []).some((p) => p.free_delivery && p.show_in_app && !p.code && (!p.starts_at || Date.parse(p.starts_at) <= nowMs) && (!p.ends_at || Date.parse(p.ends_at) > nowMs));
    const d = st.delivery_enabled
      ? `Consegniamo a domicilio entro ${st.delivery_max_km ?? 12} km da Lodi: consegna ${freeNow ? 'GRATIS in questo momento 🎉' : eur(st.delivery_fee_cents)}${freeNow ? '' : st.delivery_free_over_cents != null ? `, gratis sopra ${eur(st.delivery_free_over_cents)}` : ''}, ordine minimo ${eur(st.delivery_min_order_cents)}. Al checkout inserisci l'indirizzo e l'app ti dice subito se arriviamo.`
      : 'In questo momento non facciamo consegne a domicilio.';
    parts.push(d);
  }
  if (has(t, /(ritir|asporto|passare a prendere|venire a prendere|negozio|indirizzo|dove siete|dove vi trovo)/)) {
    parts.push(st.pickup_enabled
      ? `Puoi ritirare da noi in ${st.address ?? 'Via Volturno 31, Lodi'}: scegli "Ritiro" al checkout.`
      : `Siamo in ${st.address ?? 'Via Volturno 31, Lodi'}, ma per ora il ritiro non è attivo: facciamo solo consegne a domicilio.`);
  }

  // 5. gusti e prezzi (anche di un prodotto preciso)
  const named = products.filter((p) => {
    const n = norm(p.name);
    const key = n.split(' ')[0].replace(/[aeio]$/, '');
    return t.includes(n) || (key.length >= 5 && t.includes(key));
  }).filter((p, _i, arr) => !(arr.length > 1 && /solo crema/i.test(p.name) && !t.includes('crema')));
  if (named.length || has(t, /(gust|menu|prezz|costa|costano|quanto|cosa avete|cosa fate|prodott|listino|dolci)/)) {
    const list = named.length ? named : products;
    if (named.length) {
      for (const p of named.slice(0, 2)) {
        const groups = (links.data ?? []).filter((l) => l.product_id === p.id).map((l) => l.group_id);
        const flavours = (opts.data ?? []).filter((o) => groups.includes(o.group_id) && (!o.only_products?.length || o.only_products.includes(p.id))).map((o) => o.name);
        parts.push(`${p.name}: ${eur(p.price_cents)}${p.stock != null ? ` (ne restano ${p.stock})` : ''}${flavours.length ? `. Gusti: ${flavours.join(', ')}` : ''}.`);
      }
    } else {
      parts.push(`Ecco il menu: ${list.map((p) => `${p.name} ${eur(p.price_cents)}`).join(' · ')}. Tocca un prodotto nell'app per vedere tutti i gusti.`);
    }
  }

  // un gusto preciso (es. "cos'è la Chicca?")
  if (!named.length) {
    const seen = new Set<string>();
    // prima i nomi più lunghi ("Oreo White" prima di "Oreo")
    for (const o of [...(opts.data ?? [])].sort((x, y) => y.name.length - x.name.length)) {
      const n = norm(o.name);
      if (n.length < 4 || seen.has(n) || [...seen].some((m) => m.includes(n)) || !new RegExp(`\\b${n}\\b`).test(t)) continue;
      seen.add(n);
      const where = products.filter((p) => (links.data ?? []).some((l) => l.product_id === p.id && l.group_id === o.group_id) && (!o.only_products?.length || o.only_products.includes(p.id))).map((p) => p.name);
      parts.push(`${o.name}${o.description ? `: ${o.description}` : ''}. ${where.length ? `Lo trovi in: ${where.join(', ')}.` : ''}`.trim());
      if (seen.size >= 2) break;
    }
  }

  // 6. pagamenti
  if (has(t, /(pag|carta|contanti|bancomat|satispay|apple|google pay|paypal)/)) {
    parts.push(`Nell'app paghi con carta, Apple Pay o Google Pay${st.cash_enabled ? ', oppure in contanti alla consegna (anche senza account)' : ''}.`);
  }

  // 7. sconti
  if (has(t, /(scont|promo|codic|offert|coupon)/)) {
    const live = (promos.data ?? []).filter((p) => (!p.starts_at || Date.parse(p.starts_at) <= now) && (!p.ends_at || Date.parse(p.ends_at) > now));
    parts.push(live.length
      ? live.map((p) => p.discount_type === 'second_half' ? `${p.title}: ${p.description ?? ''}` : `${p.title}: ${promoValueText(p)}${p.code ? ` con il codice ${p.code}` : ' in automatico al checkout'}`).join(' · ')
      : 'In questo momento non ci sono promo attive: attiva le notifiche dell\'app per non perderti le prossime 🎁');
  }

  // 8. tessera punti
  if (has(t, /(tessera|punti|fedelta|premi)/)) {
    parts.push(st.loyalty_enabled ? `Con l'account hai la tessera punti: ${st.points_per_euro} punto per ogni euro, e i premi li trovi nella sezione Tessera.` : 'Al momento la tessera punti non è attiva.');
  }

  // 9. come si ordina
  if (has(t, /(come (si )?ordin|posso ordinare|ordinare|prenot|preordin|programm)/)) {
    parts.push('Scegli dal menu, aggiungi al carrello e vai al checkout: puoi chiedere "Prima possibile" oppure programmare giorno e ora (fino a 5 giorni). Non serve l\'account.');
  }

  if (parts.length) return { text: parts.join('\n\n').slice(0, 1900) };

  // saluti e ringraziamenti
  if (has(t, /^(ciao|salve|buongiorno|buonasera|hey|ehi|hello)\b/) && t.split(' ').length <= 4) {
    return { text: 'Ciao! 😊 Chiedimi pure di orari, consegna, gusti, prezzi o promo. Se preferisci parlare con Raffaella, scrivi "Raffaella".' };
  }
  if (has(t, /(grazie|perfetto|ok|va bene|gentilissim)/) && t.split(' ').length <= 5) {
    return { text: 'Grazie a te! Buona dolcezza 🧇' };
  }
  return { text: '', handoff: raw.slice(0, 200) };
}
