import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, Field, Loading, Muted, Row, Screen, Segmented, Subtitle, ToggleRow, styles } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { centsToInput, parsePrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ModifierGroup, ModifierOption, Product } from '@/lib/types';

type Rule = 'free' | 'max1' | 'req1';
type DraftOption = { id?: string; name: string; description: string; price: string; available: boolean };

export default function EditModifierGroup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const navigation = useNavigation();
  const [loaded, setLoaded] = useState(isNew);
  const [name, setName] = useState('');
  const [rule, setRule] = useState<Rule>('free');
  const [active, setActive] = useState(true);
  const [groupPrice, setGroupPrice] = useState('');
  const [maxCustom, setMaxCustom] = useState('');
  const [options, setOptions] = useState<DraftOption[]>([{ name: '', description: '', price: '', available: true }]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [linked, setLinked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    navigation.setOptions({ title: isNew ? 'Nuove aggiunte' : 'Modifica aggiunte' });
    (async () => {
      const { data: p } = await supabase.from('products').select('*').order('sort_order');
      setProducts((p as Product[]) ?? []);
      if (isNew) return;
      const { data } = await supabase.from('modifier_groups').select('*, modifier_options(*), product_modifier_groups(product_id)').eq('id', id).single();
      const g = data as ModifierGroup & { product_modifier_groups: { product_id: string }[] };
      if (g) {
        setName(g.name);
        setActive(g.active);
        setGroupPrice(g.price_cents ? centsToInput(g.price_cents) : '');
        setRule(g.min_select >= 1 ? 'req1' : g.max_select === 1 ? 'max1' : 'free');
        setMaxCustom(g.max_select && g.max_select > 1 ? String(g.max_select) : '');
        const opts = [...(g.modifier_options ?? [])].sort((a, b) => a.sort_order - b.sort_order);
        setOptions(opts.length ? opts.map((o: ModifierOption) => ({ id: o.id, name: o.name, description: o.description ?? '', price: centsToInput(o.price_cents), available: o.available })) : [{ name: '', description: '', price: '', available: true }]);
        setLinked(g.product_modifier_groups.map((l) => l.product_id));
      }
      setLoaded(true);
    })();
  }, [id, isNew, navigation]);

  if (!loaded) return <Loading />;

  const setOpt = (i: number, patch: Partial<DraftOption>) => setOptions((prev) => prev.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const removeOpt = (i: number) => {
    const o = options[i];
    if (o.id) setRemoved((r) => [...r, o.id!]);
    setOptions((prev) => prev.filter((_, j) => j !== i));
  };

  const save = async () => {
    if (!name.trim()) { showAlert('Attenzione', 'Dai un nome al gruppo, es. "Creme".'); return; }
    const clean = options.filter((o) => o.name.trim());
    for (const o of clean) {
      if (o.price.trim() && parsePrice(o.price) == null) { showAlert('Attenzione', `Prezzo non valido per "${o.name}".`); return; }
    }
    setSaving(true);
    try {
      if (groupPrice.trim() && parsePrice(groupPrice) == null) { showAlert('Attenzione', 'Prezzo del gruppo non valido.'); setSaving(false); return; }
      const maxSel = rule === 'free' ? (parseInt(maxCustom, 10) || null) : 1;
      const row = { name: name.trim(), active, min_select: rule === 'req1' ? 1 : 0, max_select: maxSel, price_cents: parsePrice(groupPrice) ?? 0 };
      let groupId = id;
      if (isNew) {
        const { data, error } = await supabase.from('modifier_groups').insert(row).select('id').single();
        if (error) throw error;
        groupId = data.id;
      } else {
        const { error } = await supabase.from('modifier_groups').update(row).eq('id', id);
        if (error) throw error;
      }
      if (removed.length) await supabase.from('modifier_options').delete().in('id', removed);
      for (const [i, o] of clean.entries()) {
        const data = { group_id: groupId, name: o.name.trim(), price_cents: parsePrice(o.price) ?? 0, description: o.description.trim() || null, available: o.available, sort_order: i + 1 };
        const { error } = o.id
          ? await supabase.from('modifier_options').update(data).eq('id', o.id)
          : await supabase.from('modifier_options').insert(data);
        if (error) throw error;
      }
      // prodotti collegati
      await supabase.from('product_modifier_groups').delete().eq('group_id', groupId);
      if (linked.length) {
        const { error } = await supabase.from('product_modifier_groups').insert(linked.map((product_id) => ({ product_id, group_id: groupId })));
        if (error) throw error;
      }
      router.back();
    } catch (e) {
      showAlert('Errore', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = () => showAlert('Eliminare questo gruppo di aggiunte?', 'Sparisce da tutti i prodotti. Gli ordini già fatti non cambiano.', [
    { text: 'Annulla', style: 'cancel' },
    { text: 'Elimina', style: 'destructive', onPress: async () => { await supabase.from('modifier_groups').delete().eq('id', id); router.back(); } },
  ]);

  return (
    <Screen>
      <Field label="Nome del gruppo *" value={name} onChangeText={setName} placeholder="Es. Creme, Panna, Snack" />
      <Text style={styles.label}>Scelta del cliente</Text>
      <Segmented value={rule} onChange={setRule} options={[
        { value: 'free', label: 'Più scelte' }, { value: 'max1', label: 'Massimo 1' }, { value: 'req1', label: 'Obbligatoria 1' },
      ]} />
      {rule === 'free' ? (
        <Field label="Quante opzioni al massimo" value={maxCustom} onChangeText={setMaxCustom} keyboardType="number-pad" placeholder="Senza limite" />
      ) : null}
      <Field label="Prezzo fisso del gruppo (€)" value={groupPrice} onChangeText={setGroupPrice} keyboardType="decimal-pad" placeholder="Nessuno" />
      <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Si paga una volta sola se il cliente sceglie almeno un&apos;opzione (es. Creme: 1,50 € per 1 o 2 creme). Lascia vuoto se ogni opzione ha il suo prezzo.</Muted>
      <ToggleRow label="Attivo" hint="Se spento, il gruppo non compare ai clienti" value={active} onChange={setActive} />

      <Subtitle>Opzioni e prezzi</Subtitle>
      {options.map((o, i) => (
        <Card key={o.id ?? `new-${i}`} style={{ paddingVertical: Spacing.sm }}>
          <Row>
            <TextInput value={o.name} onChangeText={(t) => setOpt(i, { name: t })} placeholder="Es. Nutella" placeholderTextColor={Colors.textMuted} style={[styles.input, { flex: 1, paddingVertical: 8 }]} />
            <TextInput value={o.price} onChangeText={(t) => setOpt(i, { price: t })} placeholder="€ 0,00" placeholderTextColor={Colors.textMuted} keyboardType="decimal-pad" style={[styles.input, { width: 90, paddingVertical: 8 }]} />
            <Pressable onPress={() => removeOpt(i)} hitSlop={8}><Text style={{ color: Colors.danger, fontSize: 18 }}>✕</Text></Pressable>
          </Row>
          <TextInput value={o.description} onChangeText={(t) => setOpt(i, { description: t })} placeholder="Descrizione / ingredienti (facoltativa)" placeholderTextColor={Colors.textMuted} multiline style={[styles.input, { paddingVertical: 8, marginTop: 6, marginBottom: 0 }]} />
          <Row style={{ marginTop: 6, justifyContent: 'space-between' }}>
            <Muted>{o.available ? 'Disponibile' : 'Esaurita'}</Muted>
            <Pressable onPress={() => setOpt(i, { available: !o.available })}><Text style={{ color: Colors.primary, fontWeight: '600' }}>{o.available ? 'Segna esaurita' : 'Rendi disponibile'}</Text></Pressable>
          </Row>
        </Card>
      ))}
      <Button title="+ Aggiungi opzione" variant="secondary" onPress={() => setOptions((p) => [...p, { name: '', description: '', price: '', available: true }])} />
      <Muted style={{ marginTop: Spacing.sm }}>
        {parsePrice(groupPrice) ? `Il cliente paga ${groupPrice} € in tutto per questo gruppo; qui metti un prezzo solo se un'opzione costa qualcosa in più.` : 'Prezzo vuoto o 0 = gratis.'}
      </Muted>

      <Subtitle>Prodotti con queste aggiunte</Subtitle>
      {products.map((p) => {
        const on = linked.includes(p.id);
        return (
          <Pressable key={p.id} onPress={() => setLinked((l) => (on ? l.filter((x) => x !== p.id) : [...l, p.id]))}
            style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 8 }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {on ? <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>✓</Text> : null}
            </View>
            <Text style={{ fontSize: 16, color: Colors.text }}>{p.name}</Text>
          </Pressable>
        );
      })}

      <Button title="Salva" onPress={save} loading={saving} style={{ marginTop: Spacing.lg }} />
      {!isNew ? <Button title="Elimina gruppo" variant="ghost" onPress={remove} style={{ marginTop: Spacing.sm }} /> : null}
    </Screen>
  );
}
