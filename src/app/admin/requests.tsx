// Richieste dalla sezione "Ordini speciali" del menu: da richiamare.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Linking, Text, View } from 'react-native';
import { Badge, Button, Card, Empty, Muted, Row, Segmented } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type Req = { id: string; name: string; phone: string; kind: 'fuori_orario' | 'dedica'; status: 'new' | 'done'; created_at: string };
const LABEL = { fuori_orario: '🌙 Ordine fuori orario', dedica: '💌 Dedica speciale' };

export default function RequestsScreen() {
  const [rows, setRows] = useState<Req[]>([]);
  const [filter, setFilter] = useState<'new' | 'done'>('new');

  const load = useCallback(async () => {
    const { data } = await supabase.from('special_requests').select('*').eq('status', filter).order('created_at', { ascending: false }).limit(200);
    setRows((data as Req[]) ?? []);
  }, [filter]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    const ch = supabase.channel('admin-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'special_requests' }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const setStatus = async (id: string, status: 'new' | 'done') => {
    await supabase.from('special_requests').update({ status }).eq('id', id);
    load();
  };

  return (
    <FlatList
      style={{ backgroundColor: Colors.background }}
      contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 60 }}
      data={rows}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={
        <View style={{ marginBottom: Spacing.md }}>
          <Segmented options={[{ value: 'new', label: 'Da richiamare' }, { value: 'done', label: 'Fatte' }]} value={filter} onChange={setFilter} />
        </View>
      }
      ListEmptyComponent={<Empty emoji="✨" text={filter === 'new' ? 'Nessuna richiesta da richiamare' : 'Nessuna richiesta gestita'} />}
      renderItem={({ item: r }) => (
        <Card style={r.status === 'new' ? { borderColor: Colors.primary, borderWidth: 2 } : undefined}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text, flex: 1 }}>{LABEL[r.kind]}</Text>
            {r.status === 'new' ? <Badge label="Nuova" /> : <Badge label="Fatta" color={Colors.success} />}
          </Row>
          <Text style={{ fontSize: 17, fontWeight: '700', color: Colors.text, marginTop: 6 }}>👤 {r.name}</Text>
          <Muted>📞 {r.phone} · {formatDateTime(r.created_at)}</Muted>
          <Row style={{ marginTop: Spacing.sm, gap: Spacing.sm }}>
            <Button title="📞 Chiama" onPress={() => Linking.openURL(`tel:${r.phone.replace(/[^\d+]/g, '')}`)} style={{ flex: 1 }} />
            <Button title="💬 WhatsApp" variant="secondary" onPress={() => {
              const d = r.phone.replace(/\D/g, '');
              Linking.openURL(`https://wa.me/${d.length === 10 ? `39${d}` : d}`);
            }} style={{ flex: 1 }} />
          </Row>
          <Button title={r.status === 'new' ? '✅ Segna come fatta' : 'Rimetti da richiamare'} variant={r.status === 'new' ? 'success' : 'secondary'}
            onPress={() => setStatus(r.id, r.status === 'new' ? 'done' : 'new')} style={{ marginTop: Spacing.sm }} />
        </Card>
      )}
    />
  );
}
