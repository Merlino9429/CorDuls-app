// Chat in app: pulsante in basso a destra; dopo 1 minuto nell'app si apre da sola (una volta al giorno)
// con il saluto di Raffaella. Risponde l'assistente automatico; se serve, la chat passa a Raffaella
// (Admin → Chat) e le sue risposte arrivano qui.
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useGuestBar } from '@/lib/guestBar';
import { supabase } from '@/lib/supabase';
import { track, visitId } from '@/lib/track';

const GREETING = 'Ciao, sono Raffaella di Cor Duls 👋 Se hai bisogno di informazioni puoi scrivermi qui in chat!';
const AUTO_OPEN_AFTER = 60_000;
const AUTO_KEY = 'cd-chat-auto';
const CONV_KEY = 'cd-chat';
// niente chat su queste pagine; sul checkout c'è il pulsante ma non si apre da sola
const HIDDEN = [/^\/admin/, /^\/ordine-bar/, /^\/disiscriviti/, /^\/auth/, /^\/reset-password/, /^\/ordina/, /^\/login/, /^\/ordine-rapido/];
const NO_AUTO = [/^\/checkout/, /^\/order\//, /^\/privacy/];
// domande pronte da toccare
const QUICK = ['🕒 Orari di oggi', '🛵 Consegnate da me?', '🧇 Gusti e prezzi', '💬 Parla con Raffaella'];
const TAB_PAGES = ['/', '/cart', '/orders', '/profile', '/promo', '/tessera', '/collab'];

type Msg = { id: number; sender: 'user' | 'bot' | 'admin'; body: string; created_at: string };
type Conv = { id: string; token: string };
type Reply = { id: string; token: string; status: string; messages: Msg[] };

export function ChatWidget() {
  const { isAdmin, loading } = useAuth();
  const { bar } = useGuestBar();
  const path = usePathname();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [status, setStatus] = useState('bot');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [unread, setUnread] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const scroll = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null);
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
  const state = useRef({ path, open });
  state.current = { path, open };

  const hidden = loading || isAdmin || !!bar || !enabled || HIDDEN.some((r) => r.test(path));

  useEffect(() => {
    supabase.from('store_settings').select('chat_enabled').eq('id', 1).maybeSingle()
      .then(({ data }) => setEnabled(data?.chat_enabled !== false), () => {});
    AsyncStorage.getItem(CONV_KEY).then((v) => { if (v) setConv(JSON.parse(v)); }).catch(() => {});
  }, []);

  // apertura automatica dopo 1 minuto nell'app, al massimo una volta ogni 24 ore
  useEffect(() => {
    if (hidden) return;
    const t = setTimeout(async () => {
      const s = state.current;
      if (s.open || NO_AUTO.some((r) => r.test(s.path)) || HIDDEN.some((r) => r.test(s.path))) return;
      const last = Number(await AsyncStorage.getItem(AUTO_KEY).catch(() => null)) || 0;
      if (Date.now() - last < 24 * 3600_000) return;
      AsyncStorage.setItem(AUTO_KEY, String(Date.now())).catch(() => {});
      setOpen(true);
      track('chat_auto_open', { page: s.path }, true);
    }, AUTO_OPEN_AFTER);
    return () => clearTimeout(t);
  }, [hidden]);

  const poll = useCallback(async () => {
    if (!conv) return;
    try {
      const r = await callFunction<{ status: string; messages: Msg[] }>('chat', { action: 'poll', id: conv.id, token: conv.token, after: lastId });
      setStatus(r.status);
      if (r.messages.length) {
        setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
        if (!state.current.open) setUnread((u) => u + r.messages.filter((x) => x.sender !== 'user').length);
      }
    } catch (e) {
      if (/non trovata/i.test(String((e as Error).message))) { setConv(null); setMsgs([]); AsyncStorage.removeItem(CONV_KEY).catch(() => {}); }
    }
  }, [conv, lastId]);

  // aggiornamenti: spesso a chat aperta, ogni tanto a chat chiusa (per le risposte di Raffaella)
  useEffect(() => {
    if (!conv || hidden) return;
    if (open && !msgs.length) poll();
    const every = open ? 4000 : status === 'human' ? 15_000 : 60_000;
    const i = setInterval(poll, every);
    return () => clearInterval(i);
  }, [conv, open, hidden, poll, status, msgs.length]);

  useEffect(() => { if (open) { setUnread(0); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); } }, [open, msgs.length, sending]);

  const send = async (quick?: string) => {
    const body = (quick ?? text).trim();
    if (!body || sending) return;
    if (!quick) setText('');
    setErr(''); setSending(true);
    const temp: Msg = { id: -Date.now(), sender: 'user', body, created_at: new Date().toISOString() };
    setMsgs((m) => [...m, temp]);
    track('chat_send', { page: path });
    try {
      const after = msgs.filter((m) => m.id > 0).at(-1)?.id ?? 0;
      const r = await callFunction<Reply>('chat', { action: 'send', id: conv?.id, token: conv?.token, body, page: path, visit: visitId(), after });
      if (!conv) {
        const c = { id: r.id, token: r.token };
        setConv(c);
        AsyncStorage.setItem(CONV_KEY, JSON.stringify(c)).catch(() => {});
      }
      setStatus(r.status);
      setMsgs((m) => {
        const kept = m.filter((x) => x.id !== temp.id);
        return [...kept, ...r.messages.filter((x) => !kept.some((y) => y.id === x.id))];
      });
    } catch (e) {
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(body);
      setErr((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (hidden) return null;

  const onTabs = TAB_PAGES.includes(path);
  const bottom = (onTabs ? 70 : 16) + (Platform.OS === 'web' ? 0 : 10);
  const wide = width >= 600;
  const fixed = (Platform.OS === 'web' ? { position: 'fixed' } : { position: 'absolute' }) as { position: 'absolute' };
  // il saluto viene mostrato subito, anche prima che la chat esista sul server
  const shown: Msg[] = msgs.length ? msgs : [{ id: 0, sender: 'bot', body: GREETING, created_at: '' }];

  if (!open) {
    return (
      <Pressable
        onPress={() => { setOpen(true); track('chat_open', { page: path }); }}
        accessibilityLabel="Apri la chat"
        style={[fixed, { right: 16, bottom, width: 54, height: 54, borderRadius: 27, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', zIndex: 50, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 }]}>
        <Ionicons name="chatbubble-ellipses" size={26} color="#fff" />
        {unread > 0 ? (
          <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: Colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{unread}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  }

  const panel = wide
    ? { right: 16, bottom: 16, width: 360, height: Math.min(560, height - 32) }
    : { left: 8, right: 8, bottom: 8, height: Math.min(560, height * 0.75) };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[fixed, panel, { zIndex: 60, backgroundColor: Colors.background, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 12 }]}>
      <View style={{ backgroundColor: Colors.primary, padding: Spacing.md, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: Colors.primary, fontWeight: '900', fontSize: 16 }}>R</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Raffaella · Cor Duls</Text>
          <Text style={{ color: '#fff', opacity: 0.85, fontSize: 12 }}>
            {status === 'human' ? 'Ti risponde Raffaella' : 'Assistente automatico · Raffaella se serve'}
          </Text>
        </View>
        <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="Chiudi la chat">
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
      </View>

      <ScrollView ref={scroll as never} style={{ flex: 1 }} contentContainerStyle={{ padding: Spacing.md, gap: Spacing.sm }}>
        {shown.map((m, i) => {
          const mine = m.sender === 'user';
          const who = m.sender === 'admin' || i === 0 ? 'Raffaella' : m.sender === 'bot' ? 'Assistente automatico' : '';
          return (
            <View key={m.id || `g${i}`} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
              {who ? <Text style={{ fontSize: 11, color: Colors.textMuted, marginBottom: 2, marginLeft: 4 }}>{who}</Text> : null}
              <View style={{ backgroundColor: mine ? Colors.primary : Colors.card, borderWidth: mine ? 0 : 1, borderColor: Colors.border, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 12 }}>
                <Text style={{ color: mine ? '#fff' : Colors.text, fontSize: 15, lineHeight: 20 }}>{m.body}</Text>
              </View>
            </View>
          );
        })}
        {!msgs.some((m) => m.sender === 'user') && !sending ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {QUICK.map((q) => (
              <Pressable key={q} onPress={() => send(q)} style={{ borderWidth: 1, borderColor: Colors.primary, borderRadius: Radius.pill, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: Colors.card }}>
                <Text style={{ color: Colors.primary, fontWeight: '700', fontSize: 14 }}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {sending ? (
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, padding: 6 }}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={{ color: Colors.textMuted, fontSize: 13 }}>sta scrivendo…</Text>
          </View>
        ) : null}
      </ScrollView>

      {err ? <Text style={{ color: Colors.danger, paddingHorizontal: Spacing.md, fontSize: 13 }}>{err}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm, padding: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.card }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Scrivi un messaggio…"
          placeholderTextColor={Colors.textMuted}
          multiline
          maxLength={1000}
          onKeyPress={(e) => {
            const ev = e.nativeEvent as unknown as { key: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) { (e as unknown as { preventDefault: () => void }).preventDefault(); send(); }
          }}
          style={{ flex: 1, maxHeight: 100, minHeight: 40, borderWidth: 1, borderColor: Colors.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 15, color: Colors.text, backgroundColor: Colors.background }}
        />
        <Pressable onPress={() => send()} disabled={!text.trim() || sending} accessibilityLabel="Invia"
          style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: text.trim() && !sending ? Colors.primary : Colors.border, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="send" size={18} color="#fff" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
