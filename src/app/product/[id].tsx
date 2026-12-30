import { track } from '@/lib/track';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, QuantityStepper, Row, Screen } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { type CartOption, useCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import { maxPaid } from '@/lib/bonus';
import { discounted, useAutoPercent } from '@/lib/autoPromo';
import { supabase } from '@/lib/supabase';
import type { ModifierGroup, Product, Promotion } from '@/lib/types';
import { isLive } from '@/lib/autoPromo';
import { qualifies } from '@/lib/promoRules';

export default function ProductScreen() {
  const { id, second } = useLocalSearchParams<{ id: string; second?: string }>();
  const [halfPromo, setHalfPromo] = useState<Promotion | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [groups, setGroups] = useState<ModifierGroup[]>([]);
  const [selected, setSelected] = useState<Record<string, string[]>>({}); // group_id -> option ids
  const [qty, setQty] = useState(1);
  // più gusti insieme (es. panettoncini): quanti pezzi per ogni gusto
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [combos, setCombos] = useState<{ id: string; name: string; price_cents: number }[]>([]);
  const { add, lines } = useCart();
  const pct = useAutoPercent();

  useEffect(() => { if (id) track('product_view'); }, [id]);
  useEffect(() => {
    supabase.from('products').select('*').eq('id', id).maybeSingle().then(({ data }) => setProduct(data as Product));
    supabase.from('product_modifier_groups')
      .select('sort_order, modifier_groups(*, modifier_options(*))')
      .eq('product_id', id).order('sort_order')
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { modifier_groups: ModifierGroup | null }[])
          .map((r) => r.modifier_groups)
          .filter((g): g is ModifierGroup => !!g && g.active)
          .map((g) => ({ ...g, modifier_options: (g.modifier_options ?? []).filter((o) => o.available && (!o.only_products?.length || o.only_products.includes(id))).sort((a, b) => a.sort_order - b.sort_order) }))
          .filter((g) => g.modifier_options.length > 0);
        setGroups(list);
      });
    // promo "il secondo a metà" legata a questo prodotto
    supabase.from('promotions').select('*').eq('active', true).eq('discount_type', 'second_half').is('user_id', null)
      .then(({ data }) => setHalfPromo(((data as Promotion[]) ?? []).find((p) => isLive(p) && p.rule?.product_id === id) ?? null));
    // combo a scelta che contengono questo prodotto: le proponiamo al cliente
    supabase.from('combo_slot_products').select('combo_slots(combos(id, name, price_cents, available))').eq('product_id', id)
      .then(({ data }) => {
        const found = new Map<string, { id: string; name: string; price_cents: number }>();
        for (const r of (data ?? []) as unknown as { combo_slots: { combos: { id: string; name: string; price_cents: number; available: boolean } | null } | null }[]) {
          const c = r.combo_slots?.combos;
          if (c?.available) found.set(c.id, c);
        }
        setCombos([...found.values()]);
      });
  }, [id]);

  const chosen: CartOption[] = useMemo(() => groups.flatMap((g) =>
    (g.modifier_options ?? []).filter((o) => selected[g.id]?.includes(o.id))
      // il prezzo fisso del gruppo si conta una volta, sulla prima opzione scelta
      .map((o, i) => ({ id: o.id, group: g.name, name: o.name, price_cents: o.price_cents + (i === 0 ? g.price_cents ?? 0 : 0) }))), [groups, selected]);

  // dal link dell'email (secondo a metà) si va dritti alla cassa; altrimenti si torna indietro
  const leave = () => {
    if (second) router.replace('/checkout');
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const halfNames = (halfPromo?.rule?.option_names ?? []).map((n) => n.toLowerCase());
  const inCartQualifying = halfPromo ? lines.find((l) => qualifies(halfPromo, { product_id: l.id, option_names: (l.options ?? []).map((o) => o.name), unit_cents: l.price_cents, qty: l.quantity })) : undefined;

  if (!product) return <Loading />;

  const unit = product.price_cents + chosen.reduce((s, o) => s + o.price_cents, 0);
  // pezzi a magazzino: quanti se ne possono ancora aggiungere (omaggi compresi)
  const inCart = lines.filter((l) => l.type === 'product' && l.id === product.id).reduce((n, l) => n + l.quantity, 0);
  const limit = product.stock != null ? maxPaid(product.stock, product.bonus_every) - inCart : null;
  const soldOut = product.stock != null && product.stock <= 0;
  const gallery = product.gallery ?? [];
  const flavorGroup = groups.find((g) => g.max_select === 1);
  // prodotti a pezzi (magazzino o omaggio): si sceglie il numero per ogni gusto
  const multi = !!flavorGroup && (product.bonus_every != null || product.stock != null);
  const multiTotal = Object.values(counts).reduce((n, c) => n + c, 0);
  const setCount = (optionId: string, n: number) => {
    const next = Math.max(0, n);
    if (limit != null && next > (counts[optionId] ?? 0) && multiTotal + 1 > limit) {
      showAlert('Pezzi finiti', limit <= 0 ? 'Hai già nel carrello tutti i pezzi rimasti.' : `Ne puoi prendere al massimo ${limit}.`);
      return;
    }
    setCounts((prev) => ({ ...prev, [optionId]: next }));
  };
  const freeAfter = product.bonus_every ? Math.floor((inCart + multiTotal) / product.bonus_every) - Math.floor(inCart / product.bonus_every) : 0;

  const toggle = (g: ModifierGroup, optionId: string) => {
    setSelected((prev) => {
      const cur = prev[g.id] ?? [];
      if (cur.includes(optionId)) return { ...prev, [g.id]: cur.filter((x) => x !== optionId) };
      if (g.max_select === 1) return { ...prev, [g.id]: [optionId] };
      if (g.max_select != null && cur.length >= g.max_select) return prev;
      return { ...prev, [g.id]: [...cur, optionId] };
    });
  };

  const addMulti = () => {
    if (!flavorGroup) return;
    if (multiTotal === 0) { showAlert('Scegli i gusti', 'Indica quanti pezzi vuoi per ogni gusto.'); return; }
    const missing = groups.find((g) => g.id !== flavorGroup.id && (selected[g.id]?.length ?? 0) < g.min_select);
    if (missing) { showAlert('Manca una scelta', `Scegli ${missing.min_select === 1 ? 'un\'opzione' : `almeno ${missing.min_select} opzioni`} in "${missing.name}".`); return; }
    if (limit != null && multiTotal > limit) { showAlert('Pezzi finiti', `Ne puoi prendere al massimo ${Math.max(limit, 0)}.`); return; }
    const others = chosen.filter((o) => o.group !== flavorGroup.name);
    for (const o of flavorGroup.modifier_options ?? []) {
      const n = counts[o.id] ?? 0;
      if (!n) continue;
      const opts: CartOption[] = [...others, { id: o.id, group: flavorGroup.name, name: o.name, price_cents: o.price_cents + (flavorGroup.price_cents ?? 0) }];
      add({
        type: 'product', id: product.id, name: product.name, image_url: product.image_url,
        price_cents: product.price_cents + opts.reduce((s2, x) => s2 + x.price_cents, 0),
        notes: notes.trim() || undefined, options: opts, bonus_every: product.bonus_every ?? undefined,
      }, n);
    }
    leave();
  };

  const addToCart = () => {
    if (multi) { addMulti(); return; }
    const missing = groups.find((g) => (selected[g.id]?.length ?? 0) < g.min_select);
    if (missing) { showAlert('Manca una scelta', `Scegli ${missing.min_select === 1 ? 'un\'opzione' : `almeno ${missing.min_select} opzioni`} in "${missing.name}".`); return; }
    if (limit != null && qty > limit) {
      showAlert('Pezzi finiti', limit <= 0 ? 'Hai già nel carrello tutti i pezzi rimasti.' : `Ne puoi aggiungere al massimo ${limit}.`);
      return;
    }
    add({
      type: 'product', id: product.id, name: product.name, price_cents: unit, image_url: product.image_url,
      notes: notes.trim() || undefined, options: chosen.length ? chosen : undefined, bonus_every: product.bonus_every ?? undefined,
    }, qty);
    leave();
  };

  return (
    <Screen>
      {product.image_url ? (
        <Image source={{ uri: product.image_url }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: Radius.lg, marginBottom: Spacing.lg }} contentFit="cover" />
      ) : null}
      {product.badge ? (
        <View style={{ alignSelf: 'flex-start', backgroundColor: '#2B1611', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, marginBottom: 6 }}>
          <Text style={{ color: '#F5D27A', fontWeight: '900', fontSize: 13, letterSpacing: 1.5 }}>✨ {product.badge.toUpperCase()}</Text>
        </View>
      ) : null}
      <Text style={{ fontSize: 26, fontWeight: '800', color: Colors.text }}>{product.name}</Text>
      {pct > 0 ? (
        <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.primary, marginVertical: Spacing.sm }}>
          <Text style={{ color: Colors.textMuted, textDecorationLine: 'line-through', fontWeight: '500', fontSize: 18 }}>{formatPrice(product.price_cents)}</Text>
          {'  '}{formatPrice(discounted(product.price_cents, pct))}  <Text style={{ fontSize: 14, color: Colors.success }}>-{pct}% al checkout</Text>
        </Text>
      ) : <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.primary, marginVertical: Spacing.sm }}>{formatPrice(product.price_cents)}</Text>}
      {product.description ? <Muted style={{ fontSize: 16, marginBottom: Spacing.md }}>{product.description}</Muted> : null}
      {product.allergens ? <Muted style={{ marginBottom: Spacing.md }}>Allergeni: {product.allergens}</Muted> : null}

      {halfPromo ? (
        <Card style={{ backgroundColor: '#2B1611', borderColor: '#2B1611' }}>
          {inCartQualifying ? (
            <>
              <Text style={{ color: '#F5D27A', fontWeight: '900', fontSize: 17 }}>🎉 {inCartQualifying.options?.[0]?.name ?? 'Il tuo cornetto'} è nel carrello!</Text>
              <Text style={{ color: '#fff', marginTop: 4, fontSize: 15 }}>Ora scegli il secondo: <Text style={{ fontWeight: '900', color: '#F5D27A' }}>lo paghi la metà</Text>. Scegli il gusto qui sotto, oppure un altro dolce dal menu.</Text>
              <Pressable onPress={() => router.replace('/')} style={{ marginTop: 6 }}><Text style={{ color: '#F5D27A', fontWeight: '800' }}>Scegli dal menu →</Text></Pressable>
            </>
          ) : (
            <>
              <Text style={{ color: '#F5D27A', fontWeight: '900', fontSize: 16 }}>🎉 {halfPromo.title}</Text>
              {halfPromo.description ? <Text style={{ color: '#fff', marginTop: 4 }}>{halfPromo.description}</Text> : null}
            </>
          )}
        </Card>
      ) : null}
      {combos.map((c) => (
        <Card key={c.id} onPress={() => router.replace(`/combo/${c.id}`)} style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: Colors.primary }}>⭐ Fallo in combo</Text>
              <Text style={{ color: Colors.text }}>{c.name} a {formatPrice(c.price_cents)}</Text>
            </View>
            <Text style={{ fontSize: 22, color: Colors.primary }}>›</Text>
          </Row>
        </Card>
      ))}

      {product.bonus_every ? (
        <Card style={{ backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.primaryDark }}>🎁 Ogni {product.bonus_every}, 1 te lo regaliamo noi</Text>
          <Muted>Lo aggiungiamo in automatico al tuo ordine, nel gusto che hai preso di più.</Muted>
        </Card>
      ) : null}
      {soldOut ? <Text style={{ color: Colors.danger, fontWeight: '800', fontSize: 16, marginBottom: Spacing.md }}>Esauriti! Torneranno presto.</Text>
        : product.stock != null && product.stock <= 15 ? <Text style={{ color: Colors.warning, fontWeight: '800', marginBottom: Spacing.md }}>🔥 Ne restano solo {product.stock}</Text> : null}

      {gallery.length > 0 ? (
        <View style={{ marginBottom: Spacing.md }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: Colors.text, marginBottom: Spacing.sm }}>I gusti</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.md, paddingRight: Spacing.md }}>
            {gallery.map((g) => {
              const n = g.option_id ? counts[g.option_id] ?? 0 : 0;
              const on = multi ? n > 0 : !!(g.option_id && flavorGroup && selected[flavorGroup.id]?.includes(g.option_id));
              return (
                <Pressable
                  key={g.url}
                  accessibilityRole="button"
                  accessibilityLabel={g.caption ? `Scegli ${g.caption}` : 'Foto'}
                  onPress={() => {
                    if (!g.option_id || !flavorGroup) return;
                    if (multi) setCount(g.option_id, (counts[g.option_id] ?? 0) + 1);
                    else setSelected((prev) => ({ ...prev, [flavorGroup.id]: [g.option_id!] }));
                  }}
                  style={{ width: 170, borderRadius: Radius.lg, overflow: 'hidden', borderWidth: 3, borderColor: on ? Colors.primary : 'transparent', backgroundColor: Colors.card }}>
                  <Image source={{ uri: g.url }} style={{ width: '100%', aspectRatio: 1 }} contentFit="cover" />
                  {g.caption ? (
                    <View style={{ padding: 8, backgroundColor: on ? Colors.primary : Colors.card }}>
                      <Text style={{ fontWeight: '800', color: on ? '#fff' : Colors.text }} numberOfLines={1}>{multi && n > 0 ? `${n}× ` : on ? '✓ ' : ''}{g.caption}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
          {flavorGroup ? <Muted style={{ marginTop: 6 }}>{multi ? 'Tocca una foto per aggiungerne uno di quel gusto.' : 'Tocca una foto per scegliere il gusto.'}</Muted> : null}
        </View>
      ) : null}

      {multi && flavorGroup ? (
        <Card>
          <Row style={{ justifyContent: 'space-between', marginBottom: Spacing.xs }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: Colors.text, flex: 1 }}>Quanti per gusto?</Text>
            <Muted>Puoi mixare i gusti</Muted>
          </Row>
          {(flavorGroup.modifier_options ?? []).map((o) => {
            const n = counts[o.id] ?? 0;
            return (
              <Row key={o.id} style={{ justifyContent: 'space-between', paddingVertical: 8, gap: Spacing.md }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, color: Colors.text, fontWeight: n > 0 ? '800' : '400' }}>{o.name}</Text>
                  {o.price_cents ? <Muted>+ {formatPrice(o.price_cents)}</Muted> : null}
                </View>
                <QuantityStepper value={n} onChange={(v) => setCount(o.id, v)} min={0} />
              </Row>
            );
          })}
          {multiTotal > 0 ? (
            <Text style={{ marginTop: Spacing.sm, fontWeight: '800', color: Colors.primaryDark }}>
              {multiTotal} {multiTotal === 1 ? 'pezzo' : 'pezzi'}{freeAfter > 0 ? ` + ${freeAfter} in omaggio 🎁` : product.bonus_every ? ` · ancora ${product.bonus_every - ((inCart + multiTotal) % product.bonus_every)} per l'omaggio 🎁` : ''}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {groups.filter((g) => !(multi && flavorGroup && g.id === flavorGroup.id)).map((g) => {
        const rule = g.min_select > 0
          ? (g.max_select === 1 ? 'Obbligatorio · scegline 1' : g.max_select ? `Obbligatorio · da ${g.min_select} a ${g.max_select}` : `Obbligatorio · almeno ${g.min_select}`)
          : (g.max_select === 1 ? 'Facoltativo · massimo 1' : g.max_select ? `Facoltativo · fino a ${g.max_select}` : 'Facoltativo');
        return (
          <Card key={g.id}>
            <Row style={{ justifyContent: 'space-between', marginBottom: Spacing.xs }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: Colors.text }}>{g.name}</Text>
                {g.price_cents ? <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.primary }}>+ {formatPrice(g.price_cents)}{g.max_select !== 1 ? ' in tutto' : ''}</Text> : null}
              </View>
              <Muted>{rule}</Muted>
            </Row>
            {(g.modifier_options ?? []).map((o) => {
              const on = selected[g.id]?.includes(o.id) ?? false;
              return (
                <Pressable key={o.id} onPress={() => toggle(g, o.id)} accessibilityRole={g.max_select === 1 ? 'radio' : 'checkbox'} accessibilityState={{ checked: on }}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: Spacing.md }}>
                  <View style={{ width: 24, height: 24, borderRadius: g.max_select === 1 ? 12 : 7, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>✓</Text> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, color: Colors.text, fontWeight: o.description ? '700' : '400' }}>
                      {o.name}{halfNames.includes(o.name.toLowerCase()) ? <Text style={{ color: Colors.primary, fontWeight: '900', fontSize: 12 }}>  🆕 NOVITÀ</Text> : null}
                    </Text>
                    {o.description ? <Muted style={{ marginTop: 2 }}>{o.description}</Muted> : null}
                  </View>
                  {o.price_cents ? <Text style={{ fontSize: 15, color: Colors.text }}>+ {formatPrice(o.price_cents)}</Text>
                    : g.min_select > 0 && !g.price_cents ? null
                    : <Text style={{ fontSize: 15, color: Colors.textMuted }}>{g.price_cents ? 'inclusa' : 'gratis'}</Text>}
                </Pressable>
              );
            })}
          </Card>
        );
      })}

      <Field label="Note (facoltative)" placeholder="Es. senza zucchero" value={notes} onChangeText={setNotes} maxLength={200} />

      <Row style={{ justifyContent: 'space-between', marginTop: Spacing.md }}>
        {multi ? null : <QuantityStepper value={qty} onChange={setQty} min={1} />}
        <View style={{ flex: 1, marginLeft: multi ? 0 : Spacing.lg }}>
          <Button title={soldOut ? 'Esauriti' : multi ? `Aggiungi ${multiTotal || ''} · ${formatPrice(multiTotal * unit)}` : `Aggiungi · ${formatPrice(unit * qty)}`} disabled={!product.available || soldOut || (limit != null && limit <= 0)} onPress={addToCart} />
        </View>
      </Row>
    </Screen>
  );
}
