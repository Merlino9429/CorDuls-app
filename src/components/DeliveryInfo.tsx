import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Colors } from '@/constants/theme';
import { formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { StoreSettings } from '@/lib/types';

let cache: Promise<StoreSettings | null> | null = null;
const loadSettings = () => (cache ??= Promise.resolve(supabase.from('store_settings').select('*').eq('id', 1).maybeSingle()).then(({ data }) => data as StoreSettings | null));

/** Costi chiari prima del checkout: consegna, soglia gratis, ordine minimo, ritiro. */
export function deliveryText(s: StoreSettings) {
  const parts: string[] = [];
  if (s.delivery_enabled) {
    parts.push(s.delivery_fee_cents ? `🛵 Consegna ${formatPrice(s.delivery_fee_cents)}` : '🛵 Consegna gratuita');
    if (s.delivery_fee_cents && s.delivery_free_over_cents != null) parts.push(`gratis sopra ${formatPrice(s.delivery_free_over_cents)}`);
    if (s.delivery_min_order_cents) parts.push(`minimo ${formatPrice(s.delivery_min_order_cents)}`);
  }
  if (s.pickup_enabled) parts.push('🛍️ ritiro in negozio gratuito');
  return parts.join(' · ');
}

export function DeliveryInfo({ style }: { style?: object }) {
  const [s, setS] = useState<StoreSettings | null>(null);
  useEffect(() => { loadSettings().then(setS); }, []);
  if (!s) return null;
  const text = deliveryText(s);
  return text ? <Text style={[{ color: Colors.textMuted, fontSize: 13, fontWeight: '600' }, style]}>{text}</Text> : null;
}
