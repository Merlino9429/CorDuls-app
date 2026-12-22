// Omaggi "ogni N, 1 in regalo": solo per mostrarli nel carrello (li aggiunge il server all'ordine).
import type { CartLine } from './cart';

export function freeItems(lines: CartLine[]) {
  const byProduct = new Map<string, { name: string; qty: number; every: number }>();
  for (const l of lines) {
    if (l.type !== 'product' || !l.bonus_every) continue;
    const cur = byProduct.get(l.id) ?? { name: l.name, qty: 0, every: l.bonus_every };
    cur.qty += l.quantity;
    byProduct.set(l.id, cur);
  }
  return [...byProduct.entries()].map(([id, p]) => ({
    id, name: p.name, every: p.every, free: Math.floor(p.qty / p.every),
    /** quanti ne mancano al prossimo omaggio */
    missing: p.every - (p.qty % p.every),
  }));
}

/** Pezzi pagabili al massimo con `stock` rimasti, contando gli omaggi. */
export function maxPaid(stock: number, every?: number | null) {
  let n = 0;
  while ((n + 1) + (every ? Math.floor((n + 1) / every) : 0) <= stock) n++;
  return n;
}
