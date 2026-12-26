// Admin → una conversazione: leggi tutto, rispondi come Raffaella, ridai la chat all'assistente o chiudila.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Badge, Button, Loading, Muted, Row } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ChatConv } from '../chats';

type Msg = { id: number; sender: 'user' | 'bot' | 'admin'; body: string; created_at: string };

export default function AdminChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [conv, setConv] = useState<ChatConv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const scroll = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null);

  const load = useCallback(async () => {
    const [{ data: c }, { data: m }] = await Promise.all([
      supabase.from('chat_conversations').select('*').eq('id', id).maybeSingle(),
      supabase.from('chat_messages').select('id, sender, body, created_at').eq('conversation_id', id).order('id'),
    ]);
    setConv(c as ChatConv);
    setMsgs((m as Msg[]) ?? []);
    if (c && (c as ChatConv).admin_unread > 0) await supabase.from('chat_conversations').update({ admin_unread: 0 }).eq('id', id);
  }, [id]);

  useEffect(() => {
    load();
    const ch = supabase.channel(`admin-chat-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${id}` }, () => load())
      .subscribe();
    const i = setInterval(load, 8000);
    return () => { supabase.removeChannel(ch); clearInterval(i); };
  }, [id, load]);
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [msgs.length]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true); setErr('');
    const { error } = await supabase.from('chat_messages').insert({ conversation_id: id, sender: 'admin', body });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setText('');
    load();
  };
  const setStatus = async (status: ChatConv['status']) => {
    await supabase.from('chat_conversations').update({ status }).eq('id', id);
    load();
  };

  if (!conv) return <Loading />;
  const label = { user: conv.name ?? 'Cliente', bot: 'Assistente automatico', admin: 'Tu (Raffaella)' };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: Colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: conv.name ?? 'Chat' }} />
      <View style={{ padding: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.border, gap: 6 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted>{conv.user_id ? 'Cliente con account' : 'Ospite'}{conv.page ? ` · aperta da ${conv.page}` : ''}</Muted>
          <Badge label={conv.status === 'human' ? 'Da te' : conv.status === 'bot' ? 'Assistente' : 'Chiusa'}
            color={conv.status === 'human' ? Colors.danger : conv.status === 'bot' ? Colors.success : Colors.textMuted} />
        </Row>
        {conv.handoff_reason ? <Text style={{ color: Colors.text }}>📝 {conv.handoff_reason}</Text> : null}
        <Row style={{ gap: Spacing.sm }}>
          {conv.status !== 'bot' ? <Pressable onPress={() => setStatus('bot')}><Text style={{ color: Colors.primary, fontWeight: '700' }}>🤖 Ridai all'assistente</Text></Pressable> : null}
          {conv.status === 'bot' ? <Pressable onPress={() => setStatus('human')}><Text style={{ color: Colors.primary, fontWeight: '700' }}>✋ Prendi tu la chat</Text></Pressable> : null}
          {conv.status !== 'closed' ? <Pressable onPress={() => setStatus('closed')}><Text style={{ color: Colors.textMuted, fontWeight: '700' }}>✓ Chiudi</Text></Pressable> : null}
        </Row>
      </View>
      <ScrollView ref={scroll as never} style={{ flex: 1 }} contentContainerStyle={{ padding: Spacing.md, gap: Spacing.sm }}>
        {msgs.map((m) => {
          const mine = m.sender !== 'user';
          return (
            <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
              <Text style={{ fontSize: 11, color: Colors.textMuted, marginBottom: 2, textAlign: mine ? 'right' : 'left' }}>{label[m.sender]} · {formatDateTime(m.created_at)}</Text>
              <View style={{ backgroundColor: m.sender === 'admin' ? Colors.primary : m.sender === 'bot' ? Colors.primarySoft : Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg, paddingVertical: 8, paddingHorizontal: 12 }}>
                <Text style={{ color: m.sender === 'admin' ? '#fff' : Colors.text, fontSize: 15, lineHeight: 20 }}>{m.body}</Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
      {err ? <Text style={{ color: Colors.danger, paddingHorizontal: Spacing.md }}>{err}</Text> : null}
      <View style={{ padding: Spacing.sm, gap: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.card }}>
        <TextInput value={text} onChangeText={setText} placeholder="Rispondi come Raffaella…" placeholderTextColor={Colors.textMuted} multiline maxLength={2000}
          style={{ minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: 10, fontSize: 15, color: Colors.text, backgroundColor: Colors.background }} />
        <Button title={busy ? 'Invio…' : 'Invia'} onPress={send} disabled={busy || !text.trim()} />
        <Muted>Quando rispondi tu, l'assistente automatico si ferma per questa chat.</Muted>
      </View>
    </KeyboardAvoidingView>
  );
}
