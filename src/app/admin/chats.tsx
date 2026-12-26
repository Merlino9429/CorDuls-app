// Admin → Chat: le conversazioni dei clienti. In alto quelle passate a te dall'assistente.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Badge, Card, Empty, Loading, Muted, Row, Screen, Segmented, Subtitle } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export type ChatConv = {
  id: string; user_id: string | null; name: string | null; page: string | null; status: 'bot' | 'human' | 'closed';
  handoff_reason: string | null; admin_unread: number; user_messages: number; last_message: string | null; last_message_at: string;
};

const STATUS: Record<ChatConv['status'], { label: string; color: string }> = {
  human: { label: 'Da te', color: Colors.danger },
  bot: { label: 'Assistente', color: Colors.success },
  closed: { label: 'Chiusa', color: Colors.textMuted },
};

export default function AdminChats() {
  const [list, setList] = useState<ChatConv[] | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');

  const load = useCallback(async () => {
    const { data } = await supabase.from('chat_conversations').select('*').gt('user_messages', 0)
      .order('last_message_at', { ascending: false }).limit(200);
    setList((data as ChatConv[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    const ch = supabase.channel('admin-chats')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_conversations' }, () => load())
      .subscribe();
    const i = setInterval(load, 20_000);
    return () => { supabase.removeChannel(ch); clearInterval(i); };
  }, [load]);

  if (!list) return <Loading />;
  const human = list.filter((c) => c.status === 'human');
  const rest = list.filter((c) => c.status !== 'human' && (filter === 'all' || c.status === 'bot'));

  const row = (c: ChatConv) => (
    <Card key={c.id} onPress={() => router.push(`/admin/chat/${c.id}`)} style={c.admin_unread > 0 && c.status === 'human' ? { borderColor: Colors.danger, borderWidth: 2 } : undefined}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '800', fontSize: 16, color: Colors.text }}>{c.name ?? 'Cliente'}{c.user_id ? '' : ' · ospite'}</Text>
        <Badge label={STATUS[c.status].label} color={STATUS[c.status].color} />
      </Row>
      {c.status === 'human' && c.handoff_reason ? <Text style={{ color: Colors.text, marginTop: 4 }}>📝 {c.handoff_reason}</Text> : null}
      <Muted numberOfLines={2} style={{ marginTop: 4 }}>{c.last_message ?? ''}</Muted>
      <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <Muted>{formatDateTime(c.last_message_at)}{c.page ? ` · da ${c.page}` : ''}</Muted>
        {c.admin_unread > 0 ? <Badge label={`${c.admin_unread} nuovi`} color={Colors.primary} /> : null}
      </Row>
    </Card>
  );

  return (
    <Screen>
      <Subtitle>Da rispondere tu ({human.length})</Subtitle>
      {human.length ? human.map(row) : <Muted>Nessuna chat in attesa: l'assistente sta gestendo tutto 👍</Muted>}
      <View style={{ height: Spacing.md }} />
      <Subtitle>Altre conversazioni</Subtitle>
      <Segmented options={[{ value: 'open', label: 'Con l\'assistente' }, { value: 'all', label: 'Tutte' }]} value={filter} onChange={setFilter} />
      {rest.length ? rest.map(row) : <Empty emoji="💬" text="Ancora nessuna conversazione" />}
    </Screen>
  );
}
