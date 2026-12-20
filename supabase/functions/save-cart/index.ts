// Salva il carrello di chi è arrivato al checkout, per il promemoria via email dopo 1 ora.
// Solo con il consenso a offerte e promemoria. I nomi e i prezzi si leggono dal database
// (il client invia solo id e quantità), così l'email non può contenere testo arbitrario.
import { admin, requireUser } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { hasMarketingConsent, normEmail, validEmail } from '../_shared/marketing.ts';
import type { User } from 'npm:@supabase/supabase-js@2';

type Line = { type: 'product' | 'combo'; id: string; quantity: number; options?: string[] };

Deno.serve(handler(async (req) => {
  const body = await req.json() as { items?: Line[]; email?: string; name?: string; marketing_consent?: boolean };
  let user: User | null = null;
  try { user = await requireUser(req); } catch { /* ospite */ }

  const email = user ? normEmail(user.email) : normEmail(body.email);
  if (!validEmail(email)) throw new HttpError('Email non valida');

  if (!user) {
    // ospite: il consenso viene dalla casella spuntata al checkout
    if (body.marketing_consent !== true) return json({ saved: false });
    await admin.from('guest_contacts').upsert({
      email, name: String(body.name ?? '').trim().slice(0, 80) || null,
      marketing_consent: true, consent_at: new Date().toISOString(), unsubscribed_at: null,
    }, { onConflict: 'email' });
  } else if (!(await hasMarketingConsent(email, user.id))) {
    return json({ saved: false });
  }

  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 30)
    .filter((l) => l && (l.type === 'product' || l.type === 'combo') && typeof l.id === 'string' && Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= 50);
  if (!items.length) {
    await admin.from('abandoned_carts').delete().eq('email', email);
    return json({ saved: false });
  }

  const ids = (t: string) => items.filter((l) => l.type === t).map((l) => l.id);
  const optIds = items.flatMap((l) => (Array.isArray(l.options) ? l.options.filter((o) => typeof o === 'string').slice(0, 20) : []));
  const [{ data: products }, { data: combos }, { data: opts }] = await Promise.all([
    ids('product').length ? admin.from('products').select('id,name,price_cents').in('id', ids('product')) : Promise.resolve({ data: [] }),
    ids('combo').length ? admin.from('combos').select('id,name,price_cents').in('id', ids('combo')) : Promise.resolve({ data: [] }),
    optIds.length ? admin.from('modifier_options').select('id,name,price_cents').in('id', optIds) : Promise.resolve({ data: [] }),
  ]);
  const cat = new Map<string, { name: string; price_cents: number }>();
  for (const p of products ?? []) cat.set(`product:${p.id}`, p);
  for (const c of combos ?? []) cat.set(`combo:${c.id}`, c);
  const optMap = new Map((opts ?? []).map((o) => [o.id, o]));

  const lines = items.flatMap((l) => {
    const it = cat.get(`${l.type}:${l.id}`);
    if (!it) return [];
    const o = (l.options ?? []).map((id) => optMap.get(id)).filter(Boolean) as { name: string; price_cents: number }[];
    const unit = it.price_cents + o.reduce((s, x) => s + x.price_cents, 0);
    return [{ name: it.name, options: o.map((x) => x.name), quantity: l.quantity, total_cents: unit * l.quantity }];
  });
  if (!lines.length) return json({ saved: false });

  // un nuovo promemoria solo se l'ultimo è di più di 7 giorni fa
  const { data: prev } = await admin.from('abandoned_carts').select('reminded_at').eq('email', email).maybeSingle();
  const recent = prev?.reminded_at && Date.now() - new Date(prev.reminded_at).getTime() < 7 * 86400_000;
  await admin.from('abandoned_carts').upsert({
    email, user_id: user?.id ?? null,
    name: user ? null : String(body.name ?? '').trim().slice(0, 80) || null,
    items: lines, subtotal_cents: lines.reduce((s, l) => s + l.total_cents, 0),
    updated_at: new Date().toISOString(), converted_at: null,
    ...(recent ? {} : { reminded_at: null }),
  }, { onConflict: 'email' });
  return json({ saved: true });
}));
