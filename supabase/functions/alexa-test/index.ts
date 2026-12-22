// Annuncio di prova su Alexa, dal pannello admin.
import { requireAdmin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { announce } from '../_shared/alexa.ts';

Deno.serve(handler(async (req) => {
  // admin dall'app, oppure il job interno (x-cron-secret) per le verifiche
  const cron = Deno.env.get('CRON_SECRET');
  if (!(cron && req.headers.get('x-cron-secret') === cron)) await requireAdmin(req);
  const body = await req.json().catch(() => ({}));
  if (body.variants) {
    // prova diversi modi di passare il token (diagnosi): restituisce solo stato e messaggio
    const t = (Deno.env.get('VOICEMONKEY_TOKEN') ?? Deno.env.get('Voicemonkey_token') ?? '').trim();
    const dev = String(body.device ?? 'Laboratorio');
    const text = 'Prova Cor Duls';
    const out: Record<string, string> = {};
    const run = async (k: string, url: string, init?: RequestInit) => {
      try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) }); out[k] = `${r.status} ${(await r.text()).replace(/\s+/g, ' ').slice(0, 160)}`; }
      catch (e) { out[k] = 'ERR ' + (e as Error).message; }
    };
    const q = (base: string, extra: Record<string, string>) => { const u = new URL(base); for (const [a, b] of Object.entries(extra)) u.searchParams.set(a, b); return u.toString(); };
    await run('v2_bearer_get', q('https://api-v2.voicemonkey.io/announcement', { device: dev, text }), { headers: { Authorization: `Bearer ${t}` } });
    await run('v2_post_json', 'https://api-v2.voicemonkey.io/announcement', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ token: t, device: dev, text }) });
    await run('v2_trigger_get', q('https://api-v2.voicemonkey.io/trigger', { token: t, device: dev }));
    await run('v2_list_devices', q('https://api-v2.voicemonkey.io/devices', { token: t }));
    return json(out);
  }
  if (body.shape) {
    // solo la forma del token (mai il valore) per capire se è stato incollato bene
    const t = Deno.env.get('VOICEMONKEY_TOKEN') ?? Deno.env.get('Voicemonkey_token') ?? '';
    return json({ len: t.length, trimmed_len: t.trim().length, has_space: /\s/.test(t.trim()), has_quote: /["'`]/.test(t), charset: [...new Set(t.replace(/[a-z]/g, 'a').replace(/[A-Z]/g, 'A').replace(/[0-9]/g, '9'))].join(''), parts_by_dash: t.trim().split('-').length, parts_by_underscore: t.trim().split('_').length });
  }
  const device = String(body.device ?? '').trim() || undefined;
  try {
    const r = await announce('Ciao! Da adesso ti avviso qui quando arriva un nuovo ordine di Cor Duls.', device);
    return json({ ok: true, response: r });
  } catch (e) {
    console.error('alexa-test', (e as Error).message);
    throw new HttpError((e as Error).message, 400);
  }
}));
