// Stato dell'ordine per chi ha ordinato senza account (modalità bar, pagina corduls.it/ordine-bar).
// Vale il token firmato restituito alla creazione dell'ordine: permette solo di leggere quell'ordine.
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { syncPayment } from '../_shared/orders.ts';
import { verifyGuestOrderToken } from '../_shared/orderEmail.ts';

Deno.serve(handler(async (req) => {
  const { order_id, token } = await req.json();
  if (typeof order_id !== 'string' || typeof token !== 'string' || !(await verifyGuestOrderToken(order_id, token))) {
    throw new HttpError('Link non valido', 403);
  }
  const { data: cur } = await admin.from('orders').select('status').eq('id', order_id).maybeSingle();
  if (!cur) throw new HttpError('Ordine non trovato', 404);
  // il webhook di SumUp può arrivare in ritardo: controlliamo noi il pagamento
  if (cur.status === 'pending_payment') { try { await syncPayment(order_id); } catch (e) { console.error(e); } }

  const { data: o } = await admin.from('orders')
    .select('id, number, status, paid, payment_method, total_cents, customer_name, address, partner_code, created_at, order_items(quantity, name, options)')
    .eq('id', order_id).maybeSingle();
  if (!o) throw new HttpError('Ordine non trovato', 404);
  // in consegna: dove si trova il fattorino
  const { data: tracking } = o.status === 'out_for_delivery'
    ? await admin.from('order_tracking').select('lat, lng, updated_at').eq('order_id', order_id).maybeSingle()
    : { data: null };
  return json({ order: o, tracking });
}));
