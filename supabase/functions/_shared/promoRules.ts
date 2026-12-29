// Calcolo degli sconti delle promo, uguale nell'app (anteprima) e sul server (che decide).
// Lo stesso file è copiato in supabase/functions/_shared/promoRules.ts: tenerli uguali.

export interface PromoLike {
  discount_type: string;
  discount_value: number;
  min_order_cents: number;
  rule?: { product_id?: string; option_names?: string[] } | null;
  free_delivery?: boolean;
}
/** un articolo del carrello: prodotto (o combo), gusti scelti, prezzo unitario, quantità */
export interface RuleLine { product_id: string | null; option_names: string[]; unit_cents: number; qty: number }

/** l'articolo fa scattare la promo "secondo a metà"? (es. Cornetto con gusto Raffaello) */
export function qualifies(p: PromoLike, l: RuleLine) {
  const r = p.rule ?? {};
  if (!r.product_id || l.product_id !== r.product_id) return false;
  const names = (r.option_names ?? []).map((n) => n.toLowerCase());
  return !names.length || l.option_names.some((n) => names.includes(n.toLowerCase()));
}

/**
 * Sconto in centesimi.
 * second_half: con almeno 1 articolo "in promo", il meno caro degli altri articoli costa la metà (una volta per ordine).
 */
export function promoDiscount(p: PromoLike, lines: RuleLine[], subtotal: number) {
  if (subtotal < p.min_order_cents) return 0;
  if (p.discount_type === 'percent') return Math.round((subtotal * Math.min(p.discount_value, 100)) / 100);
  if (p.discount_type === 'fixed') return Math.min(p.discount_value, subtotal);
  if (p.discount_type === 'second_half') {
    const units: { cents: number; ok: boolean }[] = [];
    for (const l of lines) {
      if (l.unit_cents <= 0) continue;
      const ok = qualifies(p, l);
      for (let i = 0; i < Math.min(l.qty, 50); i++) units.push({ cents: l.unit_cents, ok });
    }
    const first = units.findIndex((u) => u.ok);
    if (first < 0 || units.length < 2) return 0;
    const others = units.filter((_, i) => i !== first).map((u) => u.cents);
    return Math.round((Math.min(...others) * Math.min(p.discount_value, 100)) / 100);
  }
  return 0;
}

/** testo breve dello sconto, per chat ed email */
export function promoValueText(p: PromoLike) {
  if (p.free_delivery) return 'consegna gratis';
  if (p.discount_type === 'percent') return `-${p.discount_value}%`;
  if (p.discount_type === 'second_half') return 'il secondo a metà prezzo';
  return `-${(p.discount_value / 100).toFixed(2).replace('.', ',')} €`;
}
