import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { Badge, Button, Card, Empty, Muted, Row } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ModifierGroup } from '@/lib/types';

type GroupRow = ModifierGroup & { product_modifier_groups?: { product_id: string }[] };

export default function AdminModifiers() {
  const [groups, setGroups] = useState<GroupRow[]>([]);

  useFocusEffect(useCallback(() => {
    supabase.from('modifier_groups').select('*, modifier_options(*), product_modifier_groups(product_id)').order('sort_order').order('name')
      .then(({ data }) => setGroups((data as GroupRow[]) ?? []));
  }, []));

  return (
    <FlatList
      style={{ backgroundColor: Colors.background }}
      contentContainerStyle={{ padding: Spacing.lg }}
      data={groups}
      keyExtractor={(g) => g.id}
      ListHeaderComponent={
        <View style={{ marginBottom: Spacing.lg }}>
          <Muted style={{ marginBottom: Spacing.md }}>Le aggiunte (es. Creme, Panna, Snack) si scelgono nella scheda del prodotto e il loro prezzo si somma al prodotto. Collega i gruppi ai prodotti da Admin → Prodotti.</Muted>
          <Button title="+ Nuovo gruppo di aggiunte" onPress={() => router.push('/admin/modifier/new')} />
        </View>
      }
      ListEmptyComponent={<Empty emoji="🍫" text="Nessuna aggiunta. Crea il primo gruppo, es. 'Creme'." />}
      renderItem={({ item: g }) => (
        <Card onPress={() => router.push(`/admin/modifier/${g.id}`)}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>{g.name}{g.price_cents ? ` · ${formatPrice(g.price_cents)}` : ''}{g.max_select ? ` · max ${g.max_select}` : ''}</Text>
            {!g.active ? <Badge label="Nascosto" color={Colors.textMuted} /> : <Muted>{g.product_modifier_groups?.length ?? 0} prodotti</Muted>}
          </Row>
          <Muted numberOfLines={2} style={{ marginTop: 4 }}>
            {(g.modifier_options ?? []).length
              ? [...(g.modifier_options ?? [])].sort((a, b) => a.sort_order - b.sort_order).map((o) => `${o.name}${o.price_cents ? ` +${formatPrice(o.price_cents)}` : ''}`).join(' · ')
              : 'Nessuna opzione: non compare ai clienti'}
          </Muted>
        </Card>
      )}
    />
  );
}
