// Promo automatica per tutti (es. "Natale -20% su tutto"): senza codice, senza minimo, in corso adesso.
// Serve per mostrare i prezzi scontati; il calcolo vero lo fa il server all'invio dell'ordine.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Promotion } from './types';

export function isLive(p: { starts_at?: string | null; ends_at?: string | null }, now = Date.now()) {
  return (!p.starts_at || new Date(p.starts_at).getTime() <= now) && (!p.ends_at || new Date(p.ends_at).getTime() > now);
}

let cache: { at: number; promo: Promotion | null } | null = null;

export async function loadAutoPromo(): Promise<Promotion | null> {
  if (cache && Date.now() - cache.at < 60_000) return cache.promo;
  const { data } = await supabase.from('promotions').select('*').eq('active', true).is('code', null).is('user_id', null)
    .eq('discount_type', 'percent').eq('min_order_cents', 0).order('discount_value', { ascending: false });
  const promo = ((data as Promotion[]) ?? []).find((p) => isLive(p)) ?? null;
  cache = { at: Date.now(), promo };
  return promo;
}

/** percentuale di sconto automatico in corso (0 se nessuno) */
export function useAutoPercent() {
  const [pct, setPct] = useState(0);
  useEffect(() => { loadAutoPromo().then((p) => setPct(p ? Math.min(p.discount_value, 100) : 0)).catch(() => {}); }, []);
  return pct;
}

export const discounted = (cents: number, pct: number) => Math.round(cents * (100 - pct) / 100);
