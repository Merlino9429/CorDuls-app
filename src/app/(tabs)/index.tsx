import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, Empty, Loading, Muted, Thumb } from '@/components/ui';
import { WebAppBanner } from '@/components/WebAppBanner';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { useGuestBar } from '@/lib/guestBar';
import { DeliveryInfo } from '@/components/DeliveryInfo';
import { BestSellers } from '@/components/BestSellers';
import { SpecialRequestForm } from '@/components/SpecialRequestForm';
import { savePromoCode } from '@/lib/promoLink';
import { track } from '@/lib/track';
import { storeStatus, nextOpenText } from '@/lib/storeStatus';
import { discounted, useAutoPercent } from '@/lib/autoPromo';
import { formatPrice, ordersPausedText, visiblePromos } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Category, Combo, Product, Promotion, StoreSettings } from '@/lib/types';

type Entry =
  | { kind: 'product'; item: Product }
  | { kind: 'combo'; item: Combo };

export default function MenuScreen() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [promos, setPromos] = useState<Promotion[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [selected, setSelected] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const uid = useAuth().session?.user.id;
  const pct = useAutoPercent();
  const { bar, exit } = useGuestBar();
  const load = useCallback(async () => {
    const [c, p, co, pr, s] = await Promise.all([
      supabase.from('categories').select('*').eq('active', true).order('sort_order'),
      supabase.from('products').select('*').eq('available', true).order('sort_order'),
      supabase.from('combos').select('*, combo_items(product_id, quantity, products(id, name)), combo_slots(id, name, sort_order)').eq('available', true).order('sort_order'),
      supabase.from('promotions').select('*').eq('active', true).eq('show_in_app', true).order('sort_order').limit(5),
      supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    setCategories((c.data as Category[]) ?? []);
    setProducts((p.data as Product[]) ?? []);
    setCombos((co.data as Combo[]) ?? []);
    setPromos(visiblePromos((pr.data as Promotion[]) ?? [], uid));
    setSettings((s.data as StoreSettings) ?? null);
    setLoading(false);
  }, [uid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useFocusEffect(useCallback(() => { track('menu_view', undefined, true); }, []));

  const entries = useMemo<Entry[]>(() => {
    if (selected === 'special') return [];
    if (selected === 'combo') return combos.map((item) => ({ kind: 'combo', item }));
    const list = selected === 'all' ? products : products.filter((p) => p.category_id === selected);
    const base: Entry[] = list.map((item) => ({ kind: 'product', item }));
    return selected === 'all' ? [...combos.map((item) => ({ kind: 'combo' as const, item })), ...base] : base;
  }, [selected, products, combos]);

  if (loading) return <Loading />;

  const chips = [
    { id: 'all', name: 'Tutto' },
    ...(combos.length ? [{ id: 'combo', name: '⭐ Combo' }] : []),
    ...categories.map((c) => ({ id: c.id, name: c.name })),
    { id: 'special', name: '✨ Ordini speciali' },
  ];

  return (
    <FlatList
      style={{ backgroundColor: Colors.background }}
      contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 100 }}
      data={entries}
      keyExtractor={(e) => `${e.kind}:${e.item.id}`}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View>
          {bar ? (
            <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
              <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>☕ Ordina da {bar.name}</Text>
              <Muted>Scegli, paga con carta e te lo portiamo noi al bar ({bar.address}). Consegna gratuita, nessuna registrazione.</Muted>
              {!uid ? (
                <Pressable onPress={exit} style={{ marginTop: Spacing.sm }}>
                  <Text style={{ color: Colors.primary, fontWeight: '700' }}>Non sei al bar? Accedi o registrati →</Text>
                </Pressable>
              ) : null}
            </Card>
          ) : (
            <>
              <WebAppBanner />
              {!uid ? (
                <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 1 }}>
                  <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.primaryDark }}>Ordina anche senza registrarti</Text>
                  <DeliveryInfo style={{ marginTop: 4 }} />
                  <Pressable onPress={() => { track('login_prompt', { from: 'menu' }); router.push('/login'); }} style={{ marginTop: Spacing.sm }}>
                    <Text style={{ color: Colors.primary, fontWeight: '700' }}>Hai un account? Accedi per la tessera punti →</Text>
                  </Pressable>
                </Card>
              ) : <DeliveryInfo style={{ marginBottom: Spacing.md }} />}
            </>
          )}
          {settings && settings.accepting_orders && ordersPausedText(settings) ? (
            <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
              <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>🗓️ {ordersPausedText(settings)}</Text>
              <Muted>Fino ad allora non è possibile ordinare dall&apos;app. Intanto puoi guardare il menu: ci vediamo presto!</Muted>
            </Card>
          ) : null}
          {settings && !settings.accepting_orders ? (
            <Card style={{ backgroundColor: '#FFF1E0' }}>
              <Text style={{ fontWeight: '700', color: Colors.warning }}>Ordini momentaneamente chiusi</Text>
              {settings.opening_hours ? <Muted>{settings.opening_hours}</Muted> : null}
            </Card>
          ) : null}
          {settings && settings.accepting_orders && !ordersPausedText(settings) && !storeStatus(settings).open ? (
            <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
              <Text style={{ fontWeight: '800', fontSize: 17, color: Colors.primaryDark }}>🌙 Ora siamo chiusi · {nextOpenText(storeStatus(settings).nextOpen).replace('Riapriamo', 'riapriamo')}</Text>
              <Muted>Puoi già preordinare: scegli tu giorno e ora (fino a {settings.preorder_days ?? 5} giorni prima).</Muted>
              <Muted style={{ marginTop: 4 }}>🕒 {storeStatus(settings).text}</Muted>
            </Card>
          ) : null}

          {promos.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: Spacing.lg }} contentContainerStyle={{ gap: Spacing.md }}>
              {promos.map((p) => (
                <Pressable key={p.id} onPress={() => { if (p.code) savePromoCode(p.code); router.push('/promo'); }} style={s.promo}>
                  {p.image_url ? <Thumb uri={p.image_url} size={64} /> : <Text style={{ fontSize: 34 }}>🎁</Text>}
                  <View style={{ flex: 1 }}>
                    <Text style={s.promoTitle} numberOfLines={1}>{p.title}</Text>
                    {p.description ? <Text style={s.promoText} numberOfLines={2}>{p.description}</Text> : null}
                    {p.code ? <Text style={s.promoCode}>Codice: {p.code}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          <BestSellers />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm, marginBottom: Spacing.lg }}>
            {chips.map((c) => (
              <Pressable key={c.id} onPress={() => { setSelected(c.id); if (c.id === 'special') track('special_view'); }} style={[s.chip, selected === c.id && s.chipActive]}>
                <Text style={[s.chipText, selected === c.id && { color: '#fff' }]}>{c.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={selected === 'special' ? <SpecialRequestForm /> : <Empty text="Il menu è in arrivo!" />}
      renderItem={({ item: e }) => (
        <Card onPress={() => router.push(e.kind === 'product' ? `/product/${e.item.id}` : `/combo/${e.item.id}`)}>
          <View style={{ flexDirection: 'row', gap: Spacing.md }}>
            <Thumb uri={e.item.image_url} size={84} />
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View>
                {e.kind === 'product' && e.item.badge ? (
                  <View style={s.tag}><Text style={s.tagText}>✨ {e.item.badge.toUpperCase()}</Text></View>
                ) : null}
                <Text style={s.name}>{e.kind === 'combo' ? '⭐ ' : ''}{e.item.name}</Text>
                {e.item.description ? <Muted style={{ marginTop: 2 }}>{e.item.description}</Muted> : null}
                {e.kind === 'combo' && e.item.combo_items?.length ? (
                  <Muted style={{ marginTop: 2 }}>
                    {e.item.combo_items.map((ci) => `${ci.quantity}× ${ci.products?.name ?? ''}`).join(' · ')}
                  </Muted>
                ) : null}
                {e.kind === 'combo' && e.item.combo_slots?.length ? (
                  <Muted style={{ marginTop: 2 }}>
                    Scegli: {[...e.item.combo_slots].sort((x, y) => x.sort_order - y.sort_order).map((sl) => sl.name).join(' + ')}
                  </Muted>
                ) : null}
              </View>
              {pct > 0 ? (
                <Text style={s.price}>
                  <Text style={{ color: Colors.textMuted, textDecorationLine: 'line-through', fontWeight: '500', fontSize: 14 }}>{formatPrice(e.item.price_cents)}</Text>
                  {'  '}{formatPrice(discounted(e.item.price_cents, pct))} <Text style={{ fontSize: 12, color: Colors.success }}>-{pct}%</Text>
                </Text>
              ) : <Text style={s.price}>{formatPrice(e.item.price_cents)}</Text>}
            </View>
          </View>
        </Card>
      )}
    />
  );
}

const s = StyleSheet.create({
  tag: { alignSelf: 'flex-start', backgroundColor: '#2B1611', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, marginBottom: 4 },
  tagText: { color: '#F5D27A', fontWeight: '900', fontSize: 11, letterSpacing: 1 },
  promo: { width: 300, flexDirection: 'row', alignItems: 'center', gap: Spacing.md, backgroundColor: Colors.primary, borderRadius: Radius.lg, padding: Spacing.md },
  promoTitle: { color: '#fff', fontWeight: '800', fontSize: 16 },
  promoText: { color: '#fff', opacity: 0.9, fontSize: 13 },
  promoCode: { color: '#fff', fontWeight: '700', fontSize: 12, marginTop: 2 },
  chip: { paddingHorizontal: Spacing.lg, paddingVertical: 8, borderRadius: Radius.pill, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontWeight: '600', color: Colors.text },
  name: { fontSize: 16, fontWeight: '700', color: Colors.text },
  price: { fontSize: 16, fontWeight: '800', color: Colors.primary, marginTop: Spacing.sm },
});
