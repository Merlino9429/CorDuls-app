// Email ai clienti: conferme per chi ordina senza account, promemoria del carrello, disiscrizione.
import { admin } from './clients.ts';
import { esc, eur, FROM, guestOrderLink, SITE, signToken, verifyToken } from './orderEmail.ts';

export const normEmail = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase().slice(0, 200) : '');
export const validEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(s);

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** Link per smettere di ricevere offerte e promemoria (firmato, vale solo per quell'email). */
export async function unsubscribeLink(email: string) {
  return `${SITE}/disiscriviti?e=${b64(email)}&t=${await signToken('unsubscribe', email)}`;
}
export const verifyUnsubscribe = (email: string, token: string) => verifyToken('unsubscribe', email, token);

export async function sendEmail(to: string, subject: string, html: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!res.ok) console.error('Email', res.status, await res.text());
  return res.ok;
}

export const layout = (body: string, footer = '') => `<div style="background:#FBF8F2;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;padding:24px 20px;border:1px solid #EADFD6">
    <div style="font-size:13px;letter-spacing:1px;color:#A9458F;font-weight:bold">COR DULS · LODI</div>
    ${body}
  </div>
  ${footer ? `<p style="max-width:520px;margin:12px auto 0;font-size:12px;color:#76605A;text-align:center">${footer}</p>` : ''}
</div>`;
export const button = (href: string, label: string) =>
  `<p style="text-align:center;margin:20px 0"><a href="${esc(href)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:17px;padding:14px 32px;border-radius:999px;display:inline-block">${label}</a></p>`;

const GUEST_TEXT: Record<string, string> = {
  received: 'Abbiamo ricevuto il tuo ordine e il pagamento. Tra poco iniziamo a prepararlo.',
  preparing: 'Stiamo preparando il tuo ordine 👩‍🍳',
  ready: 'Il tuo ordine è pronto!',
  out_for_delivery: 'Il tuo ordine è in consegna 🛵 Apri il link per vedere sulla mappa dove si trova.',
  completed: 'Ordine consegnato. Buon appetito! 💛',
  cancelled: 'Il tuo ordine è stato annullato. Per informazioni rispondi a questa email o chiamaci.',
};

/** Aggiornamento di stato per chi ha ordinato senza account (non riceve notifiche push). */
export async function emailGuestStatus(order: { id: string; number: number; guest_email?: string | null; total_cents: number }, status: string) {
  const to = normEmail(order.guest_email);
  const text = GUEST_TEXT[status];
  if (!to || !text) return;
  const link = await guestOrderLink(order.id);
  const html = layout(`
    <h1 style="margin:6px 0 8px;font-size:26px">Ordine #${order.number}</h1>
    <p style="font-size:16px;margin:0 0 6px">${text}</p>
    <p style="font-size:14px;color:#76605A;margin:0">Totale ${eur(order.total_cents)}</p>
    ${button(link, 'Segui il tuo ordine')}`);
  await sendEmail(to, `Cor Duls · ordine #${order.number}: ${text.replace(/[^\p{L}\p{N} .,!']/gu, '').trim()}`, html);
}

/** Il cliente può ricevere promemoria e offerte? (iscritti: profilo; ospiti: contatti) */
export async function hasMarketingConsent(email: string, userId?: string | null) {
  if (userId) {
    const { data } = await admin.from('profiles').select('marketing_consent').eq('id', userId).maybeSingle();
    return !!data?.marketing_consent;
  }
  const { data } = await admin.from('guest_contacts').select('marketing_consent, unsubscribed_at').eq('email', email).maybeSingle();
  return !!data?.marketing_consent && !data.unsubscribed_at;
}
