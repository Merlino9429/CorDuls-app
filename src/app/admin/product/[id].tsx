import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { ImagePickerField } from '@/components/ImagePickerField';
import { Button, Field, Loading, Muted, Row, Screen, ToggleRow, styles } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { centsToInput, parsePrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Category, Product } from '@/lib/types';
import { showAlert } from '@/lib/alert';

export default function EditProduct() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const navigation = useNavigation();
  const [loaded, setLoaded] = useState(isNew);
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [allergens, setAllergens] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [sortOrder, setSortOrder] = useState('0');
  const [stock, setStock] = useState('');
  const [stockLoaded, setStockLoaded] = useState('');
  const [bonusEvery, setBonusEvery] = useState('');
  const [badge, setBadge] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    navigation.setOptions({ title: isNew ? 'Nuovo prodotto' : 'Modifica prodotto' });
    supabase.from('categories').select('*').order('sort_order').then(({ data }) => setCategories((data as Category[]) ?? []));
    if (!isNew) {
      supabase.from('products').select('*').eq('id', id).single().then(({ data }) => {
        const p = data as Product;
        if (p) {
          setName(p.name); setDescription(p.description ?? ''); setPrice(centsToInput(p.price_cents));
          setAllergens(p.allergens ?? ''); setCategoryId(p.category_id); setImageUrl(p.image_url);
          setAvailable(p.available); setFeatured(p.featured); setSortOrder(String(p.sort_order));
          setStock(p.stock != null ? String(p.stock) : ''); setStockLoaded(p.stock != null ? String(p.stock) : ''); setBonusEvery(p.bonus_every ? String(p.bonus_every) : ''); setBadge(p.badge ?? '');
        }
        setLoaded(true);
      });
    }
  }, [id, isNew, navigation]);

  if (!loaded) return <Loading />;

  const save = async () => {
    const cents = parsePrice(price);
    if (!name.trim() || cents == null) { showAlert('Attenzione', 'Nome e prezzo sono obbligatori.'); return; }
    setSaving(true);
    const row = {
      name: name.trim(), description: description.trim() || null, price_cents: cents,
      allergens: allergens.trim() || null, category_id: categoryId, image_url: imageUrl,
      available, featured, sort_order: parseInt(sortOrder, 10) || 0,
      badge: badge.trim().slice(0, 30) || null,
      bonus_every: parseInt(bonusEvery, 10) > 0 ? parseInt(bonusEvery, 10) : null,
      // il magazzino si salva solo se l'hai cambiato (intanto gli ordini lo fanno scendere)
      ...(stock.trim() !== stockLoaded ? { stock: stock.trim() === '' ? null : Math.max(0, parseInt(stock, 10) || 0) } : {}),
    };
    if ('stock' in row && row.stock != null && row.stock > 0 && !available) {
      // rifornito: torna disponibile
      Object.assign(row, { available: true });
    }
    const { error } = isNew
      ? await supabase.from('products').insert(row)
      : await supabase.from('products').update(row).eq('id', id);
    setSaving(false);
    if (error) showAlert('Errore', error.message);
    else router.back();
  };

  const remove = () => showAlert('Eliminare il prodotto?', 'Verrà rimosso anche dalle combo.', [
    { text: 'Annulla', style: 'cancel' },
    {
      text: 'Elimina', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (error) showAlert('Errore', error.message); else router.back();
      },
    },
  ]);

  return (
    <Screen>
      <ImagePickerField value={imageUrl} onChange={setImageUrl} folder="products" />
      <Field label="Nome *" value={name} onChangeText={setName} />
      <Field label="Prezzo (€) *" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="4,50" />
      <Field label="Descrizione" value={description} onChangeText={setDescription} multiline />
      <Field label="Allergeni" value={allergens} onChangeText={setAllergens} placeholder="Glutine, latte, uova…" />

      <Text style={styles.label}>Categoria</Text>
      <Row style={{ flexWrap: 'wrap', marginBottom: Spacing.md }}>
        {[{ id: null, name: 'Nessuna' } as { id: string | null; name: string }, ...categories].map((c) => (
          <Pressable key={c.id ?? 'none'} onPress={() => setCategoryId(c.id)}
            style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: categoryId === c.id ? Colors.primary : Colors.primarySoft }}>
            <Text style={{ color: categoryId === c.id ? '#fff' : Colors.primary, fontWeight: '600' }}>{c.name}</Text>
          </Pressable>
        ))}
      </Row>

      <Field label="Etichetta" value={badge} onChangeText={setBadge} placeholder="Es. Limited edition (vuoto = nessuna)" maxLength={30} />
      <Field label="Pezzi a magazzino" value={stock} onChangeText={setStock} keyboardType="number-pad" placeholder="Vuoto = illimitati" />
      {stockLoaded !== '' ? <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Scendono da soli a ogni ordine (omaggi compresi). A 0 il prodotto sparisce dal menu.</Muted> : null}
      <Field label="Omaggio: 1 ogni … pezzi" value={bonusEvery} onChangeText={setBonusEvery} keyboardType="number-pad" placeholder="Vuoto = nessun omaggio" />
      <Field label="Ordine di visualizzazione" value={sortOrder} onChangeText={setSortOrder} keyboardType="number-pad" />
      <ToggleRow label="Disponibile" hint="Se disattivato non compare nel menu" value={available} onChange={setAvailable} />
      <ToggleRow label="In evidenza" value={featured} onChange={setFeatured} />

      <Button title="Salva" onPress={save} loading={saving} style={{ marginTop: Spacing.lg }} />
      {!isNew ? <Button title="Elimina prodotto" variant="ghost" onPress={remove} style={{ marginTop: Spacing.sm }} /> : null}
    </Screen>
  );
}
