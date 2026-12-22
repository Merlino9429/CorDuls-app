// Annuncio vocale dei nuovi ordini sull'Echo del negozio tramite Voice Monkey.
// Token nel secret VOICEMONKEY_TOKEN; dispositivo e interruttore in store_settings.
import { admin } from './clients.ts';
import { whenLabel } from './hours.ts';

export async function announce(text: string, deviceOverride?: string) {
  const token = (Deno.env.get('VOICEMONKEY_TOKEN') ?? Deno.env.get('Voicemonkey_token') ?? '').trim();
  if (!token) throw new Error('Token di Voice Monkey non impostato (secret VOICEMONKEY_TOKEN).');
  let device = deviceOverride;
  if (!device) {
    const { data: s } = await admin.from('store_settings').select('alexa_device').eq('id', 1).single();
    device = s?.alexa_device ?? '';
  }
  if (!device) throw new Error('Nome del dispositivo Voice Monkey mancante.');
  const url = new URL('https://api-v2.voicemonkey.io/announcement');
  url.searchParams.set('token', token);
  url.searchParams.set('device', device);
  url.searchParams.set('text', text);
  url.searchParams.set('language', 'it-IT');
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const body = await res.text();
  if (!res.ok || /"success"\s*:\s*false/.test(body)) throw new Error(`Voice Monkey ${res.status}: ${body.slice(0, 200)}`);
  return body.slice(0, 200);
}

const euro = (c: number) => {
  const e = Math.floor(c / 100), ct = c % 100;
  return ct ? `${e} euro e ${ct}` : `${e} euro`;
};

/** "Nuovo ordine numero 12 di Giulia: consegna, 25 euro, per giovedì 24 dicembre alle 19:30." */
export async function announceOrder(orderId: string) {
  const { data: s } = await admin.from('store_settings').select('alexa_enabled, alexa_device').eq('id', 1).single();
  if (!s?.alexa_enabled || !s.alexa_device) return;
  const { data: o } = await admin.from('orders').select('number, customer_name, fulfillment, total_cents, scheduled_for').eq('id', orderId).single();
  if (!o) return;
  const first = String(o.customer_name ?? '').trim().split(/\s+/)[0];
  const when = o.scheduled_for ? `, per ${whenLabel(new Date(o.scheduled_for).getTime())}` : ', prima possibile';
  const text = `Nuovo ordine numero ${o.number}${first ? ` di ${first}` : ''}: ${o.fulfillment === 'delivery' ? 'consegna' : 'ritiro'}, ${euro(o.total_cents)}${when}.`;
  await announce(text, s.alexa_device);
}
