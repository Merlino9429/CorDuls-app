// Form "Ordini speciali" del menu: ordine fuori orario o dedica speciale.
// Salva la richiesta e avvisa il negozio (notifica + email) per richiamare il cliente.
import { admin, requireUser } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { sendToAdmins } from '../_shared/push.ts';
import { shopRecipients } from '../_shared/orderEmail.ts';
import { sendEmail } from '../_shared/marketing.ts';

const KINDS: Record<string, string> = { fuori_orario: 'Ordine fuori orario', dedica: 'Dedica speciale' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

Deno.serve(handler(async (req) => {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? '').trim().replace(/\s+/g, ' ');
  const phone = String(body.phone ?? '').trim();
  const kind = String(body.kind ?? '');
  if (name.length < 2 || name.length > 80) throw new HttpError('Scrivi il tuo nome');
  const digits = phone.replace(/\D/g, '');
  if (!/^[+\d\s().-]{6,25}$/.test(phone) || digits.length < 8 || digits.length > 15) throw new HttpError('Controlla il numero di telefono');
  if (!KINDS[kind]) throw new HttpError('Scegli il tipo di richiesta');

  // anti-spam: poche richieste dallo stesso numero e in tutto
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [{ count: mine }, { count: all }] = await Promise.all([
    admin.from('special_requests').select('id', { count: 'exact', head: true }).eq('phone', phone).gte('created_at', since),
    admin.from('special_requests').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 3600_000).toISOString()),
  ]);
  if ((mine ?? 0) >= 3) throw new HttpError('Abbiamo già ricevuto la tua richiesta: ti richiamiamo al più presto!', 429);
  if ((all ?? 0) >= 30) throw new HttpError('Troppe richieste in questo momento, riprova tra poco', 429);

  const user = await requireUser(req).catch(() => null);
  const { data: row, error } = await admin.from('special_requests')
    .insert({ name, phone, kind, user_id: user?.id ?? null }).select('id').single();
  if (error) throw error;

  const label = KINDS[kind];
  await Promise.all([
    sendToAdmins({ title: `✨ ${label}`, body: `${name} · ${phone} · da richiamare`, data: { url: '/admin/requests' } }).catch(() => 0),
    shopRecipients().then((to) => Promise.all(to.map((t) => sendEmail(t, `✨ ${label}: ${name} (${phone})`,
      `<div style="font-family:Helvetica,Arial,sans-serif;color:#2B1611;max-width:480px;margin:0 auto;padding:20px">
        <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold">ORDINI SPECIALI</div>
        <h2 style="margin:8px 0">${esc(label)}</h2>
        <p style="font-size:16px;line-height:1.6;margin:0">👤 <b>${esc(name)}</b><br>📞 <a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}" style="color:#A9458F;font-weight:bold">${esc(phone)}</a></p>
        <p style="color:#76605A;font-size:14px">Richiamalo per accordarvi. La trovi anche nell'app: Admin → Ordini speciali.</p>
      </div>`)))).catch(() => null),
  ]);
  return json({ ok: true, id: row.id });
}));
