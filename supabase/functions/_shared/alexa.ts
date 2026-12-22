// Annuncio vocale dei nuovi ordini sull'Echo del negozio tramite Voice Monkey.
// Token nel secret VOICEMONKEY_TOKEN; dispositivo e interruttore in store_settings.
import { admin } from './clients.ts';
import { whenLabel } from './hours.ts';

const API = 'https://api-v3.voicemonkey.io';
const tokenOf = () => (Deno.env.get('VOICEMONKEY_TOKEN') ?? Deno.env.get('Voicemonkey_token') ?? '').trim();

async function vm(path: string, init: RequestInit = {}) {
  const token = tokenOf();
  if (!token) throw new Error('Token di Voice Monkey non impostato (secret VOICEMONKEY_TOKEN).');
  const res = await fetch(`${API}${path}`, {
    ...init, signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text); } catch { /* risposta non JSON */ }
  if (!res.ok || body.success === false) {
    const err = String(body.error ?? text).slice(0, 160);
    const it: Record<string, string> = {
      INVALID_TOKEN: 'Voice Monkey non riconosce il token: controlla di aver copiato quello giusto.',
      USER_NOT_FOUND: 'Il token non è collegato a un account Voice Monkey.',
      UNAUTHORIZED: 'Token di Voice Monkey mancante.',
    };
    throw new Error(it[err] ?? `Voice Monkey ${res.status}: ${err}`);
  }
  return body;
}

/** Dispositivi Voice Monkey dell'account (id, nome, tipo). */
export async function listDevices() {
  const body = await vm('/devices');
  return (body.data ?? []) as { id: string; name: string; capability: string }[];
}

/** Dal nome scritto in Admin (o dall'id) all'id del dispositivo "Speaker". */
async function resolveDevice(wanted: string) {
  const list = (await listDevices()).filter((d) => d.capability === 'speakers');
  const w = wanted.trim().toLowerCase();
  const hit = list.find((d) => d.id.toLowerCase() === w) ?? list.find((d) => d.name.trim().toLowerCase() === w)
    ?? (list.length === 1 ? list[0] : undefined);
  if (!hit) {
    throw new Error(list.length
      ? `Dispositivo "${wanted}" non trovato su Voice Monkey. Dispositivi disponibili: ${list.map((d) => d.name).join(', ')}.`
      : 'Su Voice Monkey non c\'è ancora nessun dispositivo "Speaker": aggiungilo dalla sezione Devices.');
  }
  return hit.id;
}

export async function announce(text: string, deviceOverride?: string) {
  let wanted = deviceOverride;
  if (!wanted) {
    const { data: s } = await admin.from('store_settings').select('alexa_device').eq('id', 1).single();
    wanted = s?.alexa_device ?? '';
  }
  const device = await resolveDevice(wanted ?? '');
  await vm('/announce', { method: 'POST', body: JSON.stringify({ token: tokenOf(), device, speech: text, language: 'it-IT' }) });
  return device;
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
