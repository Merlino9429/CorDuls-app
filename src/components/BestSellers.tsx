// "I più ordinati": scorrimento orizzontale in cima al menu. Un tocco mette il prodotto
// (con il gusto) nel carrello e apre il checkout.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatPrice } from '@/lib/format';
import { discounted, useAutoPercent } from '@/lib/autoPromo';
import { supabase } from '@/lib/supabase';

export interface BestSeller {
  product_id: string; product_name: string; option_id: string | null; option_name: string | null;
  image_url: string | null; price_cents: number; sold: number;
}

export function BestSellers() {
  const pct = useAutoPercent();
  const [items, setItems] = useState<BestSeller[]>([]);
  useEffect(() => {
    supabase.rpc('best_sellers', { p_limit: 8 }).then(({ data }) => setItems((data as BestSeller[]) ?? []), () => {});
  }, []);
  if (!items.length) return null;
  return (
    <View style={{ marginBottom: Spacing.lg }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: Colors.text, marginBottom: Spacing.sm }}>🔥 I più ordinati</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.md, paddingRight: Spacing.md }}>
        {items.map((b) => (
          <Pressable
            key={`${b.product_id}:${b.option_id}`}
            accessibilityRole="button"
            accessibilityLabel={`Ordina ${b.product_name} ${b.option_name ?? ''}`}
            onPress={() => router.push(`/ordina?p=${b.product_id}${b.option_id ? `&o=${b.option_id}` : ''}`)}
            style={({ pressed }) => [{
              width: 150, backgroundColor: Colors.card, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden',
            }, pressed && { opacity: 0.85 }]}>
            {b.image_url ? <Image source={{ uri: b.image_url }} style={{ width: '100%', height: 110 }} contentFit="cover" /> : <View style={{ height: 110, backgroundColor: Colors.primarySoft }} />}
            <View style={{ padding: Spacing.sm }}>
              <Text style={{ fontWeight: '800', color: Colors.text }} numberOfLines={1}>{b.option_name ?? b.product_name}</Text>
              {b.option_name ? <Text style={{ color: Colors.textMuted, fontSize: 12 }} numberOfLines={1}>{b.product_name}</Text> : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                <Text style={{ fontWeight: '800', color: Colors.primary }}>{formatPrice(pct ? discounted(b.price_cents, pct) : b.price_cents)}</Text>
                <View style={{ backgroundColor: Colors.primary, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Ordina</Text>
                </View>
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
