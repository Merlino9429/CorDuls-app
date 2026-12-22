// Annuncio di prova su Alexa, dal pannello admin.
import { requireAdmin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { announce, listDevices } from '../_shared/alexa.ts';

Deno.serve(handler(async (req) => {
  // admin dall'app, oppure il job interno (x-cron-secret) per le verifiche
  const cron = Deno.env.get('CRON_SECRET');
  if (!(cron && req.headers.get('x-cron-secret') === cron)) await requireAdmin(req);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.list) return json({ devices: (await listDevices()).map((d) => ({ id: d.id, name: d.name, capability: d.capability })) });
    const device = String(body.device ?? '').trim() || undefined;
    const used = await announce('Ciao! Da adesso ti avviso qui quando arriva un nuovo ordine di Cor Duls.', device);
    return json({ ok: true, device: used });
  } catch (e) {
    console.error('alexa-test', (e as Error).message);
    throw new HttpError((e as Error).message, 400);
  }
}));
