// Omaggi "ogni N, 1 in regalo": solo per mostrarli nel carrello (li aggiunge il server all'ordine).
import { useEffect, useState } from 'react';
import type { CartLine } from './cart';
import { supabase } from './supabase';

/**
 * "Ogni N, 1 in omaggio" aggiornato dal catalogo: se il negozio toglie l'omaggio,
 * i carrelli già salvati smettono di mostrarlo (decide comunque il server).
 */
export function useCurrentBonus(lines: CartLine[]) {
  const ids = [...new Set(lines.filter((l) => l.type === 'product' && l.bonus_every).map((l) => l.id))].sort().join(',');
  const [map, setMap] = useState<Record<string, number | null> | null>(null);
  useEffect(() => {
    if (!ids) { setMap({}); return; }
    supabase.from('products').select('id, bonus_every').in('id', ids.split(','))
      .then(({ data }) => setMap(Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.bonus_every as number | null) ?? null]))), () => setMap({}));
  }, [ids]);
  // finché non abbiamo il dato aggiornato non mostriamo omaggi
  return map ? lines.map((l) => (l.type === 'product' && l.bonus_every ? { ...l, bonus_every: map[l.id] ?? null } : l)) : lines.map((l) => ({ ...l, bonus_every: null }));
}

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
