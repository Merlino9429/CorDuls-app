// Email al negozio per ogni nuovo ordine, con il pulsante "In preparazione".
// Il pulsante apre corduls.it/ordine-rapido con un token firmato (HMAC) valido solo per quell'ordine:
// funziona anche senza aver fatto l'accesso, ma serve comunque premere il pulsante nella pagina
// (così le anteprime automatiche dei link nelle email non cambiano lo stato dell'ordine).
import { admin } from './clients.ts';

const SITE = (Deno.env.get('APP_WEB_URL') ?? 'https://corduls.it').replace(/\/$/, '');
const FROM = Deno.env.get('WELCOME_FROM') ?? 'Cor Duls <info@corduls.it>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const navigationUrl = (address: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address.trim())}&travelmode=driving`;
const eur = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;

async function hmacKey() {
  const secret = Deno.env.get('ORDER_ACTION_SECRET');
  if (!secret) throw new Error('ORDER_ACTION_SECRET mancante');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sign(purpose: string, orderId: string) {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(), new TextEncoder().encode(`${purpose}:${orderId}`)));
}
async function verify(purpose: string, orderId: string, token: string) {
  const expected = await sign(purpose, orderId);
  if (expected.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export { sign as signToken, verify as verifyToken, SITE, esc, eur, FROM };

/** Token per le azioni rapide su un ordine (non scade: vale solo per quell'ordine). */
export const orderActionToken = (orderId: string) => sign('order-action', orderId);
export const verifyOrderActionToken = (orderId: string, token: string) => verify('order-action', orderId, token);

/** Token del cliente senza account (modalità bar): permette solo di vedere lo stato del proprio ordine. */
export const guestOrderToken = (orderId: string) => sign('guest-order', orderId);
export const verifyGuestOrderToken = (orderId: string, token: string) => verify('guest-order', orderId, token);
export const guestOrderLink = async (orderId: string) =>
  `${SITE}/ordine-bar?o=${orderId}&t=${await guestOrderToken(orderId)}`;

export const quickLink = async (orderId: string) =>
  `${SITE}/ordine-rapido?o=${orderId}&t=${await orderActionToken(orderId)}`;

/**
 * Destinatari degli avvisi al negozio (nuovi ordini, nuovi iscritti):
 * Admin → Impostazioni → "Email per i nuovi ordini" (anche più indirizzi separati da virgola);
 * se vuoto, le email degli account admin.
 */
export async function shopRecipients(): Promise<string[]> {
  const { data: st } = await admin.from('store_settings').select('orders_email').eq('id', 1).single();
  let to = String(st?.orders_email ?? '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  if (!to.length) {
    const { data: admins } = await admin.from('profiles').select('email').eq('role', 'admin').not('email', 'is', null);
    to = (admins ?? []).map((a) => String(a.email).toLowerCase());
  }
  return [...new Set(to)];
}

type Item = { quantity: number; name: string; item_type: string; unit_price_cents: number; notes: string | null; options: { name: string; price_cents: number }[] | null };

export async function emailNewOrder(orderId: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) return;
  const [{ data: o }, to] = await Promise.all([
    admin.from('orders').select('*, order_items(quantity, name, item_type, unit_price_cents, notes, options)').eq('id', orderId).single(),
    shopRecipients(),
  ]);
  if (!o || !to.length) return;

  const link = await quickLink(o.id);
  const delivery = o.fulfillment === 'delivery';
  const when = o.scheduled_for
    ? new Date(o.scheduled_for).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })
    : 'prima possibile';
  const items = ((o.order_items ?? []) as Item[]).map((it) => `
      <tr><td style="padding:6px 0;font-size:15px"><b>${it.quantity}× ${esc(it.name)}</b>${it.item_type === 'combo' ? ' ⭐' : ''}
        ${it.options?.length ? `<br><span style="color:#76605A;font-size:13px">+ ${it.options.map((x) => esc(x.name)).join(', ')}</span>` : ''}
        ${it.notes ? `<br><span style="color:#76605A;font-size:13px">📝 ${esc(it.notes)}</span>` : ''}</td>
        <td style="padding:6px 0;text-align:right;font-size:15px;white-space:nowrap">${eur(it.unit_price_cents * it.quantity)}</td></tr>`).join('');
  const row = (k: string, v: string) => `<tr><td style="padding:3px 0;color:#76605A;font-size:14px;width:110px">${k}</td><td style="padding:3px 0;font-size:14px">${v}</td></tr>`;

  const html = `<div style="background:#FBF8F2;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;padding:24px 20px;border:1px solid #EADFD6">
    <div style="font-size:13px;letter-spacing:1px;color:#A9458F;font-weight:bold">NUOVO ORDINE DALL'APP</div>
    <h1 style="margin:4px 0 4px;font-size:30px">#${o.number} · ${delivery ? '🛵 Consegna' : '🛍️ Ritiro'}</h1>
    <p style="margin:0 0 16px;font-size:16px">Per le <b>${when}</b> · <b>${eur(o.total_cents)}</b> · ${o.paid ? '💳 <b style="color:#2E8B57">già pagato</b>' : '💶 <b>da incassare</b>'}</p>
    <p style="text-align:center;margin:0 0 20px"><a href="${link}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 36px;border-radius:999px;display:inline-block">👩‍🍳 In preparazione</a></p>
    ${delivery && o.address ? `<p style="text-align:center;margin:-8px 0 20px"><a href="${esc(navigationUrl(o.address))}" style="background:#ffffff;color:#A9458F;border:2px solid #A9458F;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 28px;border-radius:999px;display:inline-block">🧭 Naviga verso l'indirizzo</a></p>` : ''}
    <table style="width:100%;border-collapse:collapse;border-top:1px solid #EADFD6;border-bottom:1px solid #EADFD6;margin:0 0 16px">${items}</table>
    <table style="width:100%;border-collapse:collapse;margin:0 0 8px">
      ${row('Cliente', esc(o.customer_name))}
      ${row('Telefono', `<a href="tel:${esc(o.phone)}" style="color:#A9458F">${esc(o.phone)}</a>`)}
      ${o.address ? row(delivery ? 'Consegna a' : 'Indirizzo', `<a href="${esc(navigationUrl(o.address))}" style="color:#A9458F">📍 ${esc(o.address)}</a>`) : ''}
      ${delivery && !o.partner_code ? row('Distanza', o.delivery_distance_m != null ? `${(o.delivery_distance_m / 1000).toFixed(1).replace('.', ',')} km in linea d'aria` : '⚠️ non verificata (indirizzo non trovato sulla mappa)') : ''}
      ${o.notes ? row('Note', esc(o.notes)) : ''}
      ${o.discount_cents || o.reward_discount_cents ? row('Sconti', `-${eur(o.discount_cents + o.reward_discount_cents)}`) : ''}
      ${o.partner_code ? row('Collab', esc(o.partner_code)) : ''}
    </table>
    <p style="font-size:13px;color:#76605A;margin:12px 0 0">Il pulsante apre una pagina di conferma: premi di nuovo "In preparazione" e il cliente riceve la notifica. Per gli altri stati apri l'ordine in <a href="${SITE}/order/${o.id}" style="color:#A9458F">Admin → Ordini</a>.</p>
  </div>
</div>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM, to,
      subject: `🔔 Nuovo ordine #${o.number} · ${delivery ? 'Consegna' : 'Ritiro'} ${when} · ${eur(o.total_cents)}`,
      html,
    }),
  });
  if (!res.ok) console.error('Email nuovo ordine', res.status, await res.text());
}
