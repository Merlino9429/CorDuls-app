// Chat in app. Il cliente (anche senza account) scrive qui; l'assistente automatico (Claude) risponde
// con le informazioni vere del negozio (menu, prezzi, orari, consegna, promo). Se non sa rispondere,
// se il cliente lo chiede o se c'è un problema con un ordine, passa la conversazione a Raffaella:
// la conversazione compare in Admin → Chat e arriva una notifica.
//
// Azioni: { action: 'send', id?, token?, body, page?, visit? }  e  { action: 'poll', id, token, after }
import Anthropic from 'npm:@anthropic-ai/sdk';
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { currentOrNext, hoursText, isOpenAt, whenLabel, type Hours } from '../_shared/hours.ts';
import { sendToAdmins } from '../_shared/push.ts';
import { faqReply } from './faq.ts';
import { promoValueText } from '../_shared/promoRules.ts';

const GREETING = 'Ciao, sono Raffaella di Cor Duls 👋 Se hai bisogno di informazioni puoi scrivermi qui in chat!';
const HANDOFF = 'Ti passo subito Raffaella: ti risponde qui in chat appena possibile 🙂';
const MAX_USER_MESSAGES = 40;
const MODEL = 'claude-opus-5-6';

type Msg = { id: number; sender: 'user' | 'bot' | 'admin'; body: string; created_at: string };

const eur = (c: number) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function userFrom(req: Request) {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || jwt.split('.').length !== 3) return null;
  const { data } = await admin.auth.getUser(jwt).catch(() => ({ data: { user: null } }));
  return data.user ?? null;
}

async function messages(convId: string, after = 0) {
  const { data } = await admin.from('chat_messages').select('id, sender, body, created_at')
    .eq('conversation_id', convId).gt('id', after).order('id').limit(200);
  return (data ?? []) as Msg[];
}

async function loadConv(id: unknown, token: unknown) {
  if (typeof id !== 'string' || typeof token !== 'string') throw new HttpError('Chat non trovata', 404);
  const { data } = await admin.from('chat_conversations').select('*').eq('id', id).eq('token', token).maybeSingle();
  if (!data) throw new HttpError('Chat non trovata', 404);
  return data;
}

/** Tutto quello che l'assistente deve sapere, letto adesso dal database. */
async function shopContext(userId: string | null) {
  const [s, cats, prods, links, groups, opts, combos, promos] = await Promise.all([
    admin.from('store_settings').select('*').eq('id', 1).single(),
    admin.from('categories').select('id, name').eq('active', true).order('sort_order'),
    admin.from('products').select('id, name, description, price_cents, category_id, stock, badge').eq('available', true).order('sort_order'),
    admin.from('product_modifier_groups').select('product_id, group_id'),
    admin.from('modifier_groups').select('id, name, min_select, max_select').eq('active', true),
    admin.from('modifier_options').select('group_id, name, description, price_cents, only_products').eq('available', true).order('sort_order'),
    admin.from('combos').select('name, description, price_cents').eq('available', true).order('sort_order'),
    admin.from('promotions').select('title, description, code, discount_type, discount_value, min_order_cents, starts_at, ends_at, show_in_app, free_delivery')
      .eq('active', true).is('user_id', null).neq('discount_type', 'none'),
  ]);
  const st = s.data!;
  const now = Date.now();
  const hours = st.hours as Hours | null;
  const open = hours ? isOpenAt(hours, now) && st.accepting_orders : st.accepting_orders;
  const w = hours ? currentOrNext(hours, now) : null;
  const status = open
    ? `APERTO adesso${w ? `, si chiude ${whenLabel(w.end, now)}` : ''}.`
    : `CHIUSO adesso${w ? `, riapre ${whenLabel(w.start, now)}` : ''}. Si può già preordinare scegliendo giorno e ora (fino a ${st.preorder_days ?? 5} giorni, oggi compreso).`;
  const special = (hours?.special ?? []).map((d) => `${d.date}: ${d.ranges.length ? d.ranges.map((r) => r.join('–')).join(', ') : 'chiuso'}`).join('; ');

  // gusti del gruppo validi per quel prodotto (alcuni sono riservati, es. solo per il cornetto)
  const optsFor = (groupId: string, productId: string) => (opts.data ?? [])
    .filter((o) => o.group_id === groupId && (!o.only_products?.length || o.only_products.includes(productId)))
    .map((o) => `${o.name}${o.description ? ` (${o.description})` : ''}${o.price_cents ? ` +${eur(o.price_cents)}` : ''}`);
  const groupBy = new Map((groups.data ?? []).map((g) => [g.id, g]));
  const menu = (cats.data ?? []).map((c) => {
    const items = (prods.data ?? []).filter((p) => p.category_id === c.id).map((p) => {
      const gs = (links.data ?? []).filter((l) => l.product_id === p.id).map((l) => groupBy.get(l.group_id)).filter(Boolean)
        .map((g) => `    · ${g!.name}${g!.max_select > 1 ? ` (fino a ${g!.max_select})` : ''}: ${optsFor(g!.id, p.id).join(', ')}`);
      return `  - ${p.name} — ${eur(p.price_cents)}${p.badge ? ` [${p.badge}]` : ''}${p.stock != null ? ` (ne restano ${p.stock})` : ''}${p.description ? `: ${p.description}` : ''}${gs.length ? '\n' + gs.join('\n') : ''}`;
    });
    return items.length ? `${c.name}:\n${items.join('\n')}` : '';
  }).filter(Boolean).join('\n');
  const comboText = (combos.data ?? []).map((c) => `  - ${c.name} — ${eur(c.price_cents)}${c.description ? `: ${c.description}` : ''}`).join('\n');
  // solo le promo pubbliche: i codici riservati (es. quelli delle email) non vanno dati in chat
  const live = (promos.data ?? []).filter((p) => p.show_in_app && (!p.starts_at || Date.parse(p.starts_at) <= now) && (!p.ends_at || Date.parse(p.ends_at) > now));
  const promoText = live.map((p) => {
    const value = promoValueText(p);
    const how = p.code ? `con il codice ${p.code}` : 'automatico al checkout, senza codice';
    return `  - ${p.title}${p.description ? ` (${p.description})` : ''}: ${value}, ${how}${p.min_order_cents ? `, minimo ${eur(p.min_order_cents)}` : ''}${p.ends_at ? `, fino a ${whenLabel(Date.parse(p.ends_at), now)}` : ''}`;
  }).join('\n');

  let ordersText = 'Il cliente non ha fatto l\'accesso: non vedi i suoi ordini.';
  if (userId) {
    const { data: orders } = await admin.from('orders').select('number, status, fulfillment, total_cents, created_at, scheduled_for')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(3);
    ordersText = orders?.length
      ? 'Ultimi ordini del cliente:\n' + orders.map((o) => `  - #${o.number}: stato "${o.status}", ${o.fulfillment === 'delivery' ? 'consegna' : 'ritiro'}, ${eur(o.total_cents)}, fatto ${whenLabel(Date.parse(o.created_at), now)}${o.scheduled_for ? `, programmato per ${whenLabel(Date.parse(o.scheduled_for), now)}` : ''}`).join('\n')
      : 'Il cliente ha l\'accesso ma non ha ancora ordini.';
  }

  return `NEGOZIO: ${st.store_name ?? 'Cor Duls'}, ${st.address ?? 'Via Volturno 31, Lodi'}${st.phone ? `, tel. ${st.phone}` : ''}. Sito e app: corduls.it
STATO: ${status}
ORARI: ${hours ? hoursText(hours) : st.opening_hours}${special ? `\nGIORNI SPECIALI: ${special}` : ''}
CONSEGNA: ${st.delivery_enabled ? `sì, entro ${st.delivery_max_km ?? 12} km da Lodi; costo ${eur(st.delivery_fee_cents)}${st.delivery_free_over_cents != null ? `, gratis sopra ${eur(st.delivery_free_over_cents)}` : ''}; ordine minimo per la consegna ${eur(st.delivery_min_order_cents)}` : 'no'}. Ritiro in negozio: ${st.pickup_enabled ? 'sì' : 'no'}.
PAGAMENTO: ${st.card_payments_enabled ? 'carta, Apple Pay, Google Pay nell\'app' : ''}${st.cash_enabled ? '; contanti (solo per chi ha l\'account)' : ''}.
TESSERA PUNTI: ${st.loyalty_enabled ? `sì, ${st.points_per_euro} punti per euro con l'account; i premi si vedono nella sezione Tessera` : 'no'}.
PROMO ATTIVE:\n${promoText || '  nessuna'}
MENU (prezzi attuali):\n${menu}${comboText ? `\nCOMBO:\n${comboText}` : ''}
ORDINI: ${ordersText}
ORA ATTUALE (Roma): ${whenLabel(now, now)}`;
}

const SYSTEM = `Sei l'assistente della chat dell'app di Cor Duls, laboratorio di dolci a Lodi (bubble waffle, cornetti ischitani, panettoncini e altro) che consegna a domicilio e fa asporto. La titolare è Raffaella.

Obiettivo: aiutare il cliente a scegliere e a ordinare dall'app, rispondendo con precisione.
- Rispondi in italiano (o nella lingua del cliente), con tono caldo e semplice, in 1–3 frasi brevi. Niente elenchi lunghi, niente markdown: al massimo qualche emoji.
- Usa SOLO le informazioni qui sotto. Non inventare prezzi, gusti, ingredienti, allergeni, tempi o sconti. Se un dato non c'è, passa la conversazione a Raffaella.
- Quando ha senso, invita a ordinare dall'app (menu → scegli → carrello → checkout). Se siamo chiusi, ricorda che si può preordinare.
- Non sei Raffaella: se ti chiedono se sei una persona, rispondi che sei l'assistente automatico e che puoi passare la chat a Raffaella.
- Usa lo strumento passa_a_raffaella quando: il cliente vuole parlare con una persona; c'è un problema con un ordine (ritardo, errore, rimborso, annullamento, pagamento); domande su allergie/intolleranze/ingredienti precisi; ordini grandi, eventi, torte personalizzate, collaborazioni; reclami; qualsiasi cosa non presente qui sotto. Prima di usarlo puoi scrivere una frase breve.
- Non chiedere dati di pagamento. Non promettere sconti che non sono nell'elenco.`;

const TOOLS: Anthropic.Beta.BetaTool[] = [{
  name: 'passa_a_raffaella',
  description: 'Passa la conversazione a Raffaella (la titolare), che risponderà di persona nella stessa chat. Usalo quando non puoi rispondere con le informazioni che hai o quando serve una persona.',
  input_schema: {
    type: 'object',
    properties: { motivo: { type: 'string', description: 'In poche parole, cosa chiede il cliente (per Raffaella).' } },
    required: ['motivo'],
    additionalProperties: false,
  },
}];

async function handoff(conv: { id: string; name: string | null }, reason: string, text: string) {
  await admin.from('chat_conversations').update({ status: 'human', handoff_reason: reason.slice(0, 300) }).eq('id', conv.id);
  await admin.from('chat_messages').insert({ conversation_id: conv.id, sender: 'bot', body: text });
  await sendToAdmins({ title: `💬 ${conv.name ?? 'Un cliente'} chiede di te in chat`, body: reason.slice(0, 140), data: { chatId: conv.id } }).catch(() => 0);
}

async function botReply(conv: { id: string; name: string | null; user_id: string | null }) {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  const history = await messages(conv.id);
  const lastUser = [...history].reverse().find((m) => m.sender === 'user')?.body ?? '';
  // senza chiave di Claude: risponditore automatico gratuito sulle domande più comuni
  if (!key) {
    const r = await faqReply(lastUser, conv.user_id).catch(() => ({ text: '', handoff: lastUser }));
    if (r.handoff) return handoff(conv, r.handoff, HANDOFF);
    await admin.from('chat_messages').insert({ conversation_id: conv.id, sender: 'bot', body: r.text });
    return;
  }

  // la storia per Claude: deve cominciare dal cliente
  const turns = history.slice(history.findIndex((m) => m.sender === 'user')).map((m) => ({
    role: m.sender === 'user' ? 'user' as const : 'assistant' as const,
    content: m.sender === 'admin' ? `[Raffaella] ${m.body}` : m.body,
  }));
  const client = new Anthropic({ apiKey: key });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 1500,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: [
        { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: await shopContext(conv.user_id) },
      ],
      tools: TOOLS,
      tool_choice: { type: 'auto' },
      messages: turns,
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);

    const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join(' ').trim();
    if (res.stop_reason === 'tool_use') {
      const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === 'passa_a_raffaella');
      const reason = clean((call?.input as { motivo?: string } | undefined)?.motivo, 300) || lastUser;
      return handoff(conv, reason, text ? `${text}\n\n${HANDOFF}` : HANDOFF);
    }
    if (res.stop_reason === 'refusal' || !text) return handoff(conv, lastUser, HANDOFF);
    await admin.from('chat_messages').insert({ conversation_id: conv.id, sender: 'bot', body: text.slice(0, 2000) });
  } catch (e) {
    console.error('chat bot', e);
    await handoff(conv, lastUser, 'Grazie! Ti rispondo qui in chat appena possibile 🙂');
  }
}

Deno.serve(handler(async (req) => {
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? '');

  // controllo interno: cosa sa l'assistente in questo momento
  if (action === 'context') {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) throw new HttpError('Non autorizzato', 401);
    if (body.question) return json(await faqReply(String(body.question), null));
    return json({ key: !!Deno.env.get('ANTHROPIC_API_KEY'), system: SYSTEM, context: await shopContext(null) });
  }

  if (action === 'poll') {
    const conv = await loadConv(body.id, body.token);
    return json({ status: conv.status, messages: await messages(conv.id, Number(body.after) || 0) });
  }

  if (action === 'send') {
    const text = String(body.body ?? '').trim().slice(0, 1000);
    if (!text) throw new HttpError('Scrivi un messaggio');
    const user = await userFrom(req);
    let conv;
    if (body.id) {
      conv = await loadConv(body.id, body.token);
    } else {
      const { data: s } = await admin.from('store_settings').select('chat_enabled').eq('id', 1).single();
      if (s && s.chat_enabled === false) throw new HttpError('Chat non disponibile');
      let name: string | null = clean(body.name, 60) || null;
      if (user) {
        const { data: p } = await admin.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
        name = p?.full_name ?? name;
      }
      const { data, error } = await admin.from('chat_conversations')
        .insert({ user_id: user?.id ?? null, visit_id: clean(body.visit, 40) || null, name, page: clean(body.page, 120) || null })
        .select('*').single();
      if (error) throw error;
      conv = data;
      await admin.from('chat_messages').insert({ conversation_id: conv.id, sender: 'bot', body: GREETING });
    }
    if (conv.user_messages >= MAX_USER_MESSAGES) throw new HttpError('Hai scritto molti messaggi: scrivici a cordulslodi@gmail.com');
    if (!conv.user_id && user) await admin.from('chat_conversations').update({ user_id: user.id }).eq('id', conv.id);

    const before = Number(body.after) || 0;
    await admin.from('chat_messages').insert({ conversation_id: conv.id, sender: 'user', body: text });
    if (conv.status === 'closed') {
      await admin.from('chat_conversations').update({ status: 'bot' }).eq('id', conv.id);
      conv.status = 'bot';
    }
    if (conv.status === 'bot') {
      await botReply({ id: conv.id, name: conv.name, user_id: conv.user_id ?? user?.id ?? null });
    } else {
      // la chat è già con Raffaella: le arriva la notifica del messaggio
      await sendToAdmins({ title: `💬 ${conv.name ?? 'Cliente'}`, body: text.slice(0, 140), data: { chatId: conv.id } }).catch(() => 0);
    }
    const { data: fresh } = await admin.from('chat_conversations').select('status').eq('id', conv.id).single();
    return json({ id: conv.id, token: conv.token, status: fresh?.status ?? conv.status, messages: await messages(conv.id, before) });
  }

  throw new HttpError('Azione non valida');
}));
