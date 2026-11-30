import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ImagePickerField } from '@/components/ImagePickerField';
import { Colors, Spacing } from '@/constants/theme';
import { centsToInput, formatPrice, parsePrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Combo, ModifierGroup, Product, SlotRuleMode } from '@/lib/types';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, QuantityStepper, Row, Screen, Segmented, Subtitle, ToggleRow, styles } from '@/components/ui';
import { showAlert } from '@/lib/alert';

export default function EditCombo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const navigation = useNavigation();
  const [loaded, setLoaded] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [sortOrder, setSortOrder] = useState('0');
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<'fixed' | 'choice'>('fixed');
  const [slots, setSlots] = useState<DraftSlot[]>([]);
  const [groups, setGroups] = useState<ModifierGroup[]>([]);

  useEffect(() => {
    navigation.setOptions({ title: isNew ? 'Nuova combo' : 'Modifica combo' });
    (async () => {
      const { data: p } = await supabase.from('products').select('*').order('sort_order');
      setProducts((p as Product[]) ?? []);
      const { data: gr } = await supabase.from('modifier_groups').select('*').order('sort_order');
      setGroups((gr as ModifierGroup[]) ?? []);
      if (!isNew) {
        const { data } = await supabase.from('combos')
          .select('*, combo_items(product_id, quantity), combo_slots(*, combo_slot_products(product_id, sort_order), combo_slot_modifier_rules(group_id, mode, max_select))')
          .eq('id', id).single();
        const c = data as Combo;
        if (c?.combo_slots?.length) {
          setKind('choice');
          setSlots([...c.combo_slots].sort((a, b) => a.sort_order - b.sort_order).map((sl) => ({
            name: sl.name,
            products: (sl.combo_slot_products ?? []).map((x) => x.product_id),
            rules: Object.fromEntries((sl.combo_slot_modifier_rules ?? []).map((r) => [r.group_id, { mode: r.mode, max: r.max_select ? String(r.max_select) : '' }])),
          })));
        }
        if (c) {
          setName(c.name); setDescription(c.description ?? ''); setPrice(centsToInput(c.price_cents));
          setImageUrl(c.image_url); setAvailable(c.available); setSortOrder(String(c.sort_order));
          setQty(Object.fromEntries((c.combo_items ?? []).map((ci) => [ci.product_id, ci.quantity])));
        }
      }
      setLoaded(true);
    })();
  }, [id, isNew, navigation]);

  if (!loaded) return <Loading />;

  const fullPrice = products.reduce((s, p) => s + (qty[p.id] ?? 0) * p.price_cents, 0);

  const save = async () => {
    const cents = parsePrice(price);
    const items = kind === 'fixed' ? Object.entries(qty).filter(([, q]) => q > 0) : [];
    if (!name.trim() || cents == null) { showAlert('Attenzione', 'Nome e prezzo sono obbligatori.'); return; }
    if (kind === 'fixed' && items.length === 0) { showAlert('Attenzione', 'Aggiungi almeno un prodotto alla combo.'); return; }
    if (kind === 'choice' && (!slots.length || slots.some((sl) => !sl.name.trim() || !sl.products.length))) {
      showAlert('Attenzione', 'Ogni scelta deve avere un nome e almeno un prodotto.'); return;
    }
    setSaving(true);
    try {
      const row = { name: name.trim(), description: description.trim() || null, price_cents: cents, image_url: imageUrl, available, sort_order: parseInt(sortOrder, 10) || 0 };
      let comboId = id;
      if (isNew) {
        const { data, error } = await supabase.from('combos').insert(row).select('id').single();
        if (error) throw error;
        comboId = data.id;
      } else {
        const { error } = await supabase.from('combos').update(row).eq('id', id);
        if (error) throw error;
        await supabase.from('combo_items').delete().eq('combo_id', id);
        await supabase.from('combo_slots').delete().eq('combo_id', id);
      }
      if (items.length) {
        const { error } = await supabase.from('combo_items').insert(items.map(([product_id, quantity]) => ({ combo_id: comboId, product_id, quantity })));
        if (error) throw error;
      }
      for (const [i, sl] of (kind === 'choice' ? slots : []).entries()) {
        const { data: created, error } = await supabase.from('combo_slots').insert({ combo_id: comboId, name: sl.name.trim(), sort_order: i + 1 }).select('id').single();
        if (error) throw error;
        const { error: e1 } = await supabase.from('combo_slot_products').insert(sl.products.map((product_id, j) => ({ slot_id: created.id, product_id, sort_order: j + 1 })));
        if (e1) throw e1;
        const rules = Object.entries(sl.rules).filter(([, r]) => r.mode !== 'paid')
          .map(([group_id, r]) => ({ slot_id: created.id, group_id, mode: r.mode, max_select: r.mode === 'included' ? parseInt(r.max, 10) || null : null }));
        if (rules.length) {
          const { error: e2 } = await supabase.from('combo_slot_modifier_rules').insert(rules);
          if (e2) throw e2;
        }
      }
      router.back();
    } catch (e) {
      showAlert('Errore', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = () => showAlert('Eliminare la combo?', '', [
    { text: 'Annulla', style: 'cancel' },
    { text: 'Elimina', style: 'destructive', onPress: async () => { await supabase.from('combos').delete().eq('id', id); router.back(); } },
  ]);

  return (
    <Screen>
      <ImagePickerField value={imageUrl} onChange={setImageUrl} folder="combos" />
      <Field label="Nome *" value={name} onChangeText={setName} />
      <Field label="Prezzo combo (€) *" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      {fullPrice > 0 ? <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Prezzo dei singoli prodotti: {formatPrice(fullPrice)}</Muted> : null}
      <Field label="Descrizione" value={description} onChangeText={setDescription} multiline />
      <Field label="Ordine di visualizzazione" value={sortOrder} onChangeText={setSortOrder} keyboardType="number-pad" />
      <ToggleRow label="Disponibile" value={available} onChange={setAvailable} />

      <Text style={styles.label}>Tipo di combo</Text>
      <Segmented value={kind} onChange={setKind} options={[{ value: 'fixed', label: 'Prodotti fissi' }, { value: 'choice', label: 'A scelta' }]} />

      {kind === 'choice' ? (
        <SlotsEditor slots={slots} setSlots={setSlots} products={products} groups={groups} />
      ) : (<>
      <Muted style={{ marginBottom: Spacing.sm }}>Se un cliente mette nel carrello tutti i prodotti della combo, la combo viene applicata in automatico (solo se costa meno dei prodotti singoli).</Muted>

      <Subtitle>Prodotti inclusi</Subtitle>
      {products.map((p) => (
        <Card key={p.id} style={{ paddingVertical: Spacing.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ flex: 1, color: Colors.text, fontWeight: (qty[p.id] ?? 0) > 0 ? '700' : '400' }}>{p.name}</Text>
            <QuantityStepper value={qty[p.id] ?? 0} onChange={(q) => setQty((prev) => ({ ...prev, [p.id]: q }))} />
          </Row>
        </Card>
      ))}
      </>)}

      <Button title="Salva" onPress={save} loading={saving} style={{ marginTop: Spacing.lg }} />
      {!isNew ? <Button title="Elimina combo" variant="ghost" onPress={remove} style={{ marginTop: Spacing.sm }} /> : null}
    </Screen>
  );
}

type DraftSlot = { name: string; products: string[]; rules: Record<string, { mode: SlotRuleMode; max: string }> };

const MODE_LABELS: { value: SlotRuleMode; label: string }[] = [
  { value: 'included', label: 'Incluse' }, { value: 'paid', label: 'A pagamento' }, { value: 'hidden', label: 'Non disponibili' },
];

function SlotsEditor({ slots, setSlots, products, groups }: {
  slots: DraftSlot[]; setSlots: (fn: (s: DraftSlot[]) => DraftSlot[]) => void; products: Product[]; groups: ModifierGroup[];
}) {
  const update = (i: number, patch: Partial<DraftSlot>) => setSlots((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <>
      <Muted style={{ marginBottom: Spacing.md }}>Il cliente sceglie un prodotto per ogni scelta (es. Dolce e Bevanda calda). Per ogni gruppo di aggiunte decidi se nella combo è incluso (gratis, fino a un massimo), a pagamento o non disponibile.</Muted>
      {slots.map((sl, i) => (
        <Card key={i}>
          <Row>
            <TextInput value={sl.name} onChangeText={(t) => update(i, { name: t })} placeholder="Es. Dolce" placeholderTextColor={Colors.textMuted} style={[styles.input, { flex: 1, paddingVertical: 8 }]} />
            <Pressable onPress={() => setSlots((prev) => prev.filter((_, j) => j !== i))} hitSlop={8}><Text style={{ color: Colors.danger, fontSize: 18 }}>✕</Text></Pressable>
          </Row>
          <Text style={[styles.label, { marginTop: Spacing.md }]}>Prodotti tra cui scegliere</Text>
          {products.map((p) => {
            const on = sl.products.includes(p.id);
            return (
              <Pressable key={p.id} onPress={() => update(i, { products: on ? sl.products.filter((x) => x !== p.id) : [...sl.products, p.id] })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 6 }}>
                <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary : 'transparent' }} />
                <Text style={{ color: Colors.text }}>{p.name}</Text>
              </Pressable>
            );
          })}
          {groups.length ? <Text style={[styles.label, { marginTop: Spacing.md }]}>Aggiunte in questa scelta</Text> : null}
          {groups.map((g) => {
            const r = sl.rules[g.id] ?? { mode: 'paid' as SlotRuleMode, max: '' };
            return (
              <View key={g.id} style={{ marginBottom: Spacing.sm }}>
                <Text style={{ fontWeight: '700', color: Colors.text, marginBottom: 4 }}>{g.name}</Text>
                <Segmented value={r.mode} onChange={(m) => update(i, { rules: { ...sl.rules, [g.id]: { ...r, mode: m } } })} options={MODE_LABELS} />
                {r.mode === 'included' ? (
                  <TextInput value={r.max} onChangeText={(t) => update(i, { rules: { ...sl.rules, [g.id]: { ...r, max: t } } })} keyboardType="number-pad"
                    placeholder="Quante al massimo (vuoto = come il gruppo)" placeholderTextColor={Colors.textMuted} style={[styles.input, { paddingVertical: 8, marginTop: -Spacing.sm }]} />
                ) : null}
              </View>
            );
          })}
        </Card>
      ))}
      <Button title="+ Aggiungi scelta" variant="secondary" onPress={() => setSlots((prev) => [...prev, { name: '', products: [], rules: {} }])} />
    </>
  );
}
