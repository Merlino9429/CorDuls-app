// Azione rapida dall'email del nuovo ordine (pagina corduls.it/ordine-rapido).
// Non serve l'accesso: vale il token firmato dell'ordine.
//   { order_id, token }                       -> riepilogo dell'ordine
//   { order_id, token, action: 'preparing' }  -> segna "In preparazione" e avvisa il cliente
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { notifyCustomer } from '../_shared/orders.ts';
import { verifyOrderActionToken } from '../_shared/orderEmail.ts';

Deno.serve(handler(async (req) => {
  const { order_id, token, action } = await req.json();
  if (typeof order_id !== 'string' || typeof token !== 'string' || !(await verifyOrderActionToken(order_id, token))) {
    throw new HttpError('Link non valido', 403);
  }

  if (action === 'preparing') {
    // solo da "Ricevuto": non riporta indietro un ordine già pronto, consegnato o annullato
    const { data: updated } = await admin.from('orders').update({ status: 'preparing' })
      .eq('id', order_id).eq('status', 'received').select().maybeSingle();
    if (updated) await notifyCustomer(updated, 'preparing');
  } else if (action !== undefined) {
    throw new HttpError('Azione non valida');
  }

  const { data: o } = await admin.from('orders')
    .select('id, number, status, fulfillment, paid, total_cents, customer_name, phone, address, scheduled_for, notes, order_items(quantity, name, item_type, options, notes)')
    .eq('id', order_id).maybeSingle();
  if (!o) throw new HttpError('Ordine non trovato', 404);
  return json({ order: o });
}));
