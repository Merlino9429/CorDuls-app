// Promemoria del carrello: lanciata ogni 15 minuti dal database (pg_cron).
// Un'email a chi ha lasciato il carrello al checkout da almeno 1 ora (e da meno di 24),
// solo con il consenso a offerte e promemoria, al massimo una ogni 7 giorni, e solo se il negozio accetta ordini.
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { button, hasMarketingConsent, layout, sendEmail, unsubscribeLink } from '../_shared/marketing.ts';
import { esc, eur, SITE } from '../_shared/orderEmail.ts';

const PROMO = 'CORDULS10';

Deno.serve(handler(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) throw new HttpError('Non autorizzato', 401);

  const { data: s } = await admin.from('store_settings').select('accepting_orders, orders_resume_at').eq('id', 1).single();
  const open = s?.accepting_orders && !(s.orders_resume_at && new Date(s.orders_resume_at).getTime() > Date.now());
  if (!open) return json({ sent: 0, skipped: 'negozio chiuso o in pausa' });

  const now = Date.now();
  const { data: carts } = await admin.from('abandoned_carts').select('*')
    .is('reminded_at', null).is('converted_at', null)
    .lte('updated_at', new Date(now - 60 * 60_000).toISOString())
    .gte('updated_at', new Date(now - 24 * 3600_000).toISOString())
    .limit(50);

  // il codice sconto viene citato solo se è ancora attivo
  // (rispettando le date: es. sospeso per un giorno)
  const { data: codeRows } = await admin.rpc('check_promo_code', { p_code: PROMO });
  const promo = (codeRows as unknown[] | null)?.[0] ?? null;
  // promo automatica per tutti in corso (es. Natale -20%): la citiamo al posto del codice
  const nowIso = new Date().toISOString();
  const { data: autoList } = await admin.from('promotions').select('title, discount_type, discount_value')
    .eq('active', true).is('code', null).is('user_id', null).eq('discount_type', 'percent').eq('min_order_cents', 0)
    .or(`starts_at.is.null,starts_at.lte.${nowIso}`).or(`ends_at.is.null,ends_at.gte.${nowIso}`)
    .order('discount_value', { ascending: false }).limit(1);
  const auto = autoList?.[0] ?? null;

  let sent = 0;
  for (const c of carts ?? []) {
    // ha ordinato dopo aver lasciato il carrello? allora non è abbandonato
    let q = admin.from('orders').select('id', { count: 'exact', head: true })
      .gte('created_at', new Date(new Date(c.updated_at).getTime() - 30 * 60_000).toISOString())
      .not('status', 'in', '(pending_payment,payment_failed,cancelled)');
    q = c.user_id ? q.eq('user_id', c.user_id) : q.eq('guest_email', c.email);
    const { count } = await q;
    if (count) { await admin.from('abandoned_carts').update({ converted_at: new Date().toISOString() }).eq('email', c.email); continue; }
    if (!(await hasMarketingConsent(c.email, c.user_id))) { await admin.from('abandoned_carts').delete().eq('email', c.email); continue; }

    let name = c.name as string | null;
    if (c.user_id) {
      const { data: p } = await admin.from('profiles').select('full_name').eq('id', c.user_id).maybeSingle();
      name = p?.full_name ?? null;
    }
    const first = (name ?? '').trim().split(/\s+/)[0];
    const items = (c.items as { name: string; options: string[]; quantity: number; total_cents: number }[]).map((i) =>
      `<tr><td style="padding:6px 0;font-size:15px"><b>${i.quantity}× ${esc(i.name)}</b>${i.options?.length ? `<br><span style="color:#76605A;font-size:13px">${esc(i.options.join(', '))}</span>` : ''}</td>
       <td style="padding:6px 0;text-align:right;font-size:15px;white-space:nowrap">${eur(i.total_cents)}</td></tr>`).join('');
    const unsub = await unsubscribeLink(c.email);
    const html = layout(`
      <h1 style="margin:6px 0 8px;font-size:26px">${first ? `${esc(first)}, il` : 'Il'} tuo carrello ti aspetta 🧇</h1>
      <p style="font-size:16px;margin:0 0 14px">Hai lasciato qualcosa di buono nel carrello. Lo prepariamo al momento e te lo portiamo a casa.</p>
      <table style="width:100%;border-collapse:collapse;border-top:1px solid #EADFD6;border-bottom:1px solid #EADFD6">${items}</table>
      ${auto ? `<p style="font-size:15px;margin:14px 0 0;text-align:center"><b style="color:#A9458F">${esc(auto.title)}</b><br>Lo sconto del ${auto.discount_value}% si applica da solo al checkout.</p>`
        : promo ? `<p style="font-size:15px;margin:14px 0 0;text-align:center">Per te il <b>10% di sconto</b> con il codice <b style="color:#A9458F;font-size:17px">${PROMO}</b></p>` : ''}
      ${button(`${SITE}/cart`, 'Completa l\'ordine')}
      <p style="font-size:13px;color:#76605A;margin:0">Se apri il link dallo stesso telefono ritrovi il carrello com'era.</p>`,
      `Ricevi questa email perché hai acconsentito a offerte e promemoria di Cor Duls. <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>.`);
    const ok = await sendEmail(c.email, first ? `${first}, hai dimenticato qualcosa nel carrello 🧇` : 'Hai dimenticato qualcosa nel carrello 🧇', html);
    if (ok) { sent++; await admin.from('abandoned_carts').update({ reminded_at: new Date().toISOString() }).eq('email', c.email); }
  }
  return json({ sent, checked: carts?.length ?? 0 });
}));
