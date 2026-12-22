// Annuncio di prova su Alexa, dal pannello admin.
import { requireAdmin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { announce } from '../_shared/alexa.ts';

Deno.serve(handler(async (req) => {
  await requireAdmin(req);
  const body = await req.json().catch(() => ({}));
  const device = String(body.device ?? '').trim() || undefined;
  try {
    const r = await announce('Ciao! Da adesso ti avviso qui quando arriva un nuovo ordine di Cor Duls.', device);
    return json({ ok: true, response: r });
  } catch (e) {
    throw new HttpError((e as Error).message, 400);
  }
}));
