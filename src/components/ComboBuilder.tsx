import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, QuantityStepper, Row, Thumb } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { type CartOption, useCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Combo, ComboSlot, ModifierGroup, SlotRuleMode } from '@/lib/types';

type SlotChoice = { productId: string | null; selected: Record<string, string[]> };

/** Combo a scelta: per ogni scelta il cliente sceglie un prodotto e le sue aggiunte. */
export function ComboBuilder({ combo }: { combo: Combo }) {
  const slots = useMemo(() => [...(combo.combo_slots ?? [])].sort((a, b) => a.sort_order - b.sort_order), [combo]);
  const [groupsByProduct, setGroupsByProduct] = useState<Record<string, ModifierGroup[]> | null>(null);
  const [choices, setChoices] = useState<Record<string, SlotChoice>>({});
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  const { add } = useCart();

  useEffect(() => {
    const ids = [...new Set(slots.flatMap((s) => (s.combo_slot_products ?? []).map((p) => p.product_id)))];
    supabase.from('product_modifier_groups')
      .select('product_id, sort_order, modifier_groups(*, modifier_options(*))')
      .in('product_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).order('sort_order')
      .then(({ data }) => {
        const map: Record<string, ModifierGroup[]> = {};
        for (const r of (data ?? []) as unknown as { product_id: string; modifier_groups: ModifierGroup | null }[]) {
          const g = r.modifier_groups;
          if (!g || !g.active) continue;
          const opts = (g.modifier_options ?? []).filter((o) => o.available && (!o.only_products?.length || o.only_products.includes(r.product_id))).sort((a, b) => a.sort_order - b.sort_order);
          if (opts.length) (map[r.product_id] ??= []).push({ ...g, modifier_options: opts });
        }
        setGroupsByProduct(map);
      });
  }, [slots]);

  if (!groupsByProduct) return <Loading />;

  const ruleFor = (slot: ComboSlot, g: ModifierGroup): { mode: SlotRuleMode; max: number | null } => {
    const r = slot.combo_slot_modifier_rules?.find((x) => x.group_id === g.id);
    const mode = r?.mode ?? 'paid';
    return { mode, max: mode === 'included' ? (r?.max_select ?? g.max_select) : g.max_select };
  };

  // prezzo: combo + aggiunte a pagamento
  let extra = 0;
  const display: CartOption[] = [];
  for (const slot of slots) {
    const c = choices[slot.id];
    const prod = slot.combo_slot_products?.find((p) => p.product_id === c?.productId)?.products;
    if (!c || !prod) continue;
    display.push({ id: `p:${prod.id}`, group: slot.name, name: prod.name, price_cents: 0 });
    for (const g of groupsByProduct[prod.id] ?? []) {
      const { mode } = ruleFor(slot, g);
      if (mode === 'hidden') continue;
      (g.modifier_options ?? []).filter((o) => c.selected[g.id]?.includes(o.id)).forEach((o, i) => {
        const p = mode === 'included' ? 0 : o.price_cents + (i === 0 ? g.price_cents ?? 0 : 0);
        extra += p;
        display.push({ id: o.id, group: g.name, name: o.name, price_cents: p });
      });
    }
  }
  const unit = combo.price_cents + extra;

  const pickProduct = (slotId: string, productId: string) =>
    setChoices((prev) => (prev[slotId]?.productId === productId ? prev : { ...prev, [slotId]: { productId, selected: {} } }));

  const toggle = (slot: ComboSlot, g: ModifierGroup, optionId: string, max: number | null) =>
    setChoices((prev) => {
      const c = prev[slot.id];
      if (!c) return prev;
      const cur = c.selected[g.id] ?? [];
      let next: string[];
      if (cur.includes(optionId)) next = cur.filter((x) => x !== optionId);
      else if (max === 1) next = [optionId];
      else if (max != null && cur.length >= max) return prev;
      else next = [...cur, optionId];
      return { ...prev, [slot.id]: { ...c, selected: { ...c.selected, [g.id]: next } } };
    });

  const addToCart = () => {
    for (const slot of slots) {
      const c = choices[slot.id];
      if (!c?.productId) { showAlert('Manca una scelta', `Scegli ${slot.name.toLowerCase()}.`); return; }
      for (const g of groupsByProduct[c.productId] ?? []) {
        const { mode } = ruleFor(slot, g);
        if (mode === 'paid' && (c.selected[g.id]?.length ?? 0) < g.min_select) {
          showAlert('Manca una scelta', `Scegli un'opzione in "${g.name}".`); return;
        }
      }
    }
    add({
      type: 'combo', id: combo.id, name: combo.name, price_cents: unit, image_url: combo.image_url,
      notes: notes.trim() || undefined, options: display,
      slots: slots.map((s) => {
        const c = choices[s.id]!;
        const allowed = new Set((groupsByProduct[c.productId!] ?? []).filter((g) => ruleFor(s, g).mode !== 'hidden').map((g) => g.id));
        return { slot_id: s.id, product_id: c.productId!, options: Object.entries(c.selected).filter(([gid]) => allowed.has(gid)).flatMap(([, ids]) => ids) };
      }),
    }, qty);
    router.back();
  };

  return (
    <>
      {slots.map((slot, idx) => {
        const c = choices[slot.id];
        const prodId = c?.productId ?? null;
        return (
          <View key={slot.id} style={{ marginBottom: Spacing.md }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: Colors.text, marginBottom: Spacing.sm }}>{idx + 1}. {slot.name}</Text>
            {(slot.combo_slot_products ?? []).filter((p) => p.products?.available).sort((a, b) => a.sort_order - b.sort_order).map((p) => {
              const on = prodId === p.product_id;
              return (
                <Card key={p.product_id} onPress={() => pickProduct(slot.id, p.product_id)} style={[{ paddingVertical: Spacing.sm }, on && { borderColor: Colors.primary, borderWidth: 2 }]}>
                  <Row style={{ gap: Spacing.md }}>
                    <Thumb uri={p.products?.image_url} size={52} />
                    <Text style={{ flex: 1, fontSize: 16, fontWeight: on ? '800' : '500', color: Colors.text }}>{p.products?.name}</Text>
                    <Text style={{ fontSize: 20, color: on ? Colors.primary : Colors.border }}>{on ? '●' : '○'}</Text>
                  </Row>
                </Card>
              );
            })}
            {prodId ? (groupsByProduct[prodId] ?? []).map((g) => {
              const { mode, max } = ruleFor(slot, g);
              if (mode === 'hidden') return null;
              const label = mode === 'included'
                ? `Incluse nella combo${max ? ` · fino a ${max}` : ''}`
                : `${g.price_cents ? `+ ${formatPrice(g.price_cents)}${g.max_select !== 1 ? ' in tutto' : ''} · ` : ''}${max ? `fino a ${max}` : 'facoltativo'}`;
              return (
                <Card key={g.id} style={{ marginLeft: Spacing.md }}>
                  <Row style={{ justifyContent: 'space-between', marginBottom: Spacing.xs }}>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text }}>{g.name}</Text>
                    <Muted style={mode === 'included' ? { color: Colors.success, fontWeight: '700' } : undefined}>{label}</Muted>
                  </Row>
                  {(g.modifier_options ?? []).map((o) => {
                    const on = c?.selected[g.id]?.includes(o.id) ?? false;
                    const price = mode === 'included' ? 'inclusa' : o.price_cents ? `+ ${formatPrice(o.price_cents)}` : g.price_cents ? 'inclusa' : 'gratis';
                    return (
                      <Pressable key={o.id} onPress={() => toggle(slot, g, o.id, max)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: Spacing.md }}>
                        <View style={{ width: 22, height: 22, borderRadius: max === 1 ? 11 : 6, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                          {on ? <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>✓</Text> : null}
                        </View>
                        <Text style={{ flex: 1, fontSize: 15, color: Colors.text }}>{o.name}</Text>
                        <Muted>{price}</Muted>
                      </Pressable>
                    );
                  })}
                </Card>
              );
            }) : null}
          </View>
        );
      })}

      <Field label="Note (facoltative)" value={notes} onChangeText={setNotes} maxLength={200} />
      <Row style={{ justifyContent: 'space-between', marginTop: Spacing.md }}>
        <QuantityStepper value={qty} onChange={setQty} min={1} />
        <View style={{ flex: 1, marginLeft: Spacing.lg }}>
          <Button title={`Aggiungi · ${formatPrice(unit * qty)}`} disabled={!combo.available} onPress={addToCart} />
        </View>
      </Row>
    </>
  );
}
