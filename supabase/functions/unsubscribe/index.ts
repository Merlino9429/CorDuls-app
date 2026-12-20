// Disiscrizione da offerte e promemoria (link in fondo alle email, pagina corduls.it/disiscriviti).
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { normEmail, unb64, verifyUnsubscribe } from '../_shared/marketing.ts';

Deno.serve(handler(async (req) => {
  const { e, t } = await req.json();
  let email = '';
  try { email = normEmail(unb64(String(e ?? ''))); } catch { /* sotto */ }
  if (!email || typeof t !== 'string' || !(await verifyUnsubscribe(email, t))) throw new HttpError('Link non valido', 403);
  const now = new Date().toISOString();
  await Promise.all([
    admin.from('profiles').update({ marketing_consent: false, marketing_consent_at: now, marketing_consent_source: 'disiscrizione_email' }).ilike('email', email),
    admin.from('guest_contacts').upsert({ email, marketing_consent: false, unsubscribed_at: now }, { onConflict: 'email' }),
    admin.from('abandoned_carts').delete().eq('email', email),
  ]);
  return json({ ok: true, email });
}));
