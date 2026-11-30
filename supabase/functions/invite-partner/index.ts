// Solo admin: invia al locale Collab l'email di benvenuto.
// - Se l'email non ha ancora un account: lo crea (invito) e il link porta a "Crea la tua password".
// - Se l'account esiste già: lo collega al locale e il link porta alla sua Area Collab.
// Invio tramite Resend (segreto RESEND_API_KEY), mittente info@corduls.it.
import { admin, requireAdmin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';

const SITE = (Deno.env.get('APP_WEB_URL') ?? 'https://corduls.it').replace(/\/$/, '');
const FROM = Deno.env.get('WELCOME_FROM') ?? 'Cor Duls <info@corduls.it>';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function html(o: { name: string; code: string; rate: number; link: string; button: string; newAccount: boolean; email: string }) {
  const share = `${SITE}/?collab=${encodeURIComponent(o.code)}`;
  return `<div style="background:#FBF8F2;padding:32px 16px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;padding:32px 24px;border:1px solid #EADFD6">
    <img src="${SITE}/icons/icon-192.png" width="96" height="96" alt="Cor Duls" style="display:block;margin:0 auto 16px">
    <h1 style="margin:0 0 8px;font-size:24px;text-align:center">Benvenuti nel programma Collab, ${esc(o.name)}! 🤝</h1>
    <p style="font-size:15px;line-height:1.5;color:#76605A;text-align:center;margin:0 0 24px">Da oggi i vostri clienti possono ordinare i dolci di Cor Duls con il vostro codice, e voi guadagnate il <b>${o.rate}%</b> su ogni ordine completato, liquidato a fine mese.</p>
    <div style="background:#A9458F;border-radius:16px;padding:20px;color:#ffffff;margin:0 0 24px;text-align:center">
      <div style="font-size:12px;letter-spacing:1px;opacity:.85">IL VOSTRO CODICE COLLAB</div>
      <div style="font-size:28px;font-weight:bold;letter-spacing:3px;margin:6px 0">${esc(o.code)}</div>
      <div style="font-size:14px;opacity:.9">Link per i vostri clienti:<br><a href="${share}" style="color:#ffffff">${share.replace('https://', '')}</a></div>
    </div>
    <p style="font-size:15px;line-height:1.5;margin:0 0 16px">${o.newAccount
      ? `Abbiamo creato il vostro account <b>${esc(o.email)}</b>. Scegliete una password per accedere alla vostra <b>Area Collab</b>, dove vedete gli ordini fatti con il vostro codice, il fatturato e l'importo da riscuotere a fine mese.`
      : `Il vostro account <b>${esc(o.email)}</b> è stato collegato al locale: accedendo a Cor Duls trovate la nuova sezione <b>Collab</b> con ordini, fatturato e importo da riscuotere a fine mese.`}</p>
    <p style="text-align:center;margin:0 0 24px"><a href="${o.link}" style="background:#A9458F;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 32px;border-radius:999px;display:inline-block">${o.button}</a></p>
    ${o.newAccount ? '<p style="font-size:13px;color:#76605A;text-align:center;margin:0 0 16px">Il link vale una sola volta. Se è scaduto, scriveteci e ve ne mandiamo uno nuovo.</p>' : ''}
    <p style="font-size:14px;line-height:1.5;margin:0">Come funziona: i clienti inseriscono il codice <b>${esc(o.code)}</b> al checkout oppure aprono il vostro link (potete trasformarlo in un QR da mettere sui tavoli). Contano gli ordini completati, sul totale dei prodotti esclusa la consegna.</p>
    <p style="font-size:14px;line-height:1.5;margin:16px 0 0">A presto,<br>lo staff di Cor Duls</p>
  </div>
</div>`;
}

Deno.serve(handler(async (req) => {
  await requireAdmin(req);
  const { partner_id } = await req.json();
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new HttpError('Email non configurata: manca RESEND_API_KEY', 500);

  const { data: p } = await admin.from('partners').select('*').eq('id', partner_id).maybeSingle();
  if (!p) throw new HttpError('Locale non trovato', 404);
  if (!p.email) throw new HttpError('Inserisci prima l\'email dell\'account del locale');
  const email = String(p.email).trim().toLowerCase();

  // esiste già un account con questa email?
  const { data: prof } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
  let link: string;
  let newAccount = false;
  if (prof) {
    if (p.user_id !== prof.id) {
      const { error } = await admin.from('partners').update({ user_id: prof.id }).eq('id', p.id);
      if (error) throw new HttpError('Questo account è già collegato a un altro locale');
    }
    link = `${SITE}/collab`;
  } else {
    // crea l'account (invito): il profilo si collega al locale tramite il trigger sull'email
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'invite', email, options: { data: { full_name: p.name, phone: p.phone ?? undefined } },
    });
    if (error || !data?.properties?.hashed_token) throw new HttpError(`Impossibile creare l'account: ${error?.message ?? 'errore'}`, 500);
    // il locale riceve questa email al posto di quella di benvenuto per i clienti
    if (data.user?.id) await admin.from('profiles').update({ welcome_sent_at: new Date().toISOString() }).eq('id', data.user.id);
    link = `${SITE}/auth/confirm?token_hash=${data.properties.hashed_token}&type=invite`;
    newAccount = true;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM, to: [email],
      subject: `Benvenuti nel programma Collab di Cor Duls, ${p.name}!`,
      html: html({ name: p.name, code: p.code, rate: Number(p.commission_rate), link, newAccount, email,
        button: newAccount ? 'Crea la tua password' : 'Apri la tua Area Collab' }),
    }),
  });
  if (!res.ok) {
    console.error('Resend', res.status, await res.text());
    throw new HttpError('Invio dell\'email non riuscito. Riprova tra poco.', 502);
  }
  await admin.from('partners').update({ welcome_sent_at: new Date().toISOString() }).eq('id', p.id);
  return json({ ok: true, new_account: newAccount });
}));

