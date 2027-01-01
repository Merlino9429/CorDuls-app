import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Card, Muted, Screen, Subtitle } from '@/components/ui';
import { LiveVisitors } from '@/components/LiveVisitors';
import { Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { ACTIVE_STATUSES, formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';

const TILES: { title: string; hint: string; icon: keyof typeof Ionicons.glyphMap; href: Href }[] = [
  { title: 'Ordini', hint: 'Ordini in arrivo e stato', icon: 'receipt-outline', href: '/admin/orders' },
  { title: 'Prodotti', hint: 'Menu, prezzi e foto', icon: 'fast-food-outline', href: '/admin/products' },
  { title: 'Categorie', hint: 'Sezioni del menu', icon: 'albums-outline', href: '/admin/categories' },
  { title: 'Combo', hint: 'Menu combinati', icon: 'layers-outline', href: '/admin/combos' },
  { title: 'Aggiunte', hint: 'Creme, panna, snack e prezzi', icon: 'add-circle-outline', href: '/admin/modifiers' },
  { title: 'Promozioni', hint: 'Sconti, codici e banner', icon: 'pricetag-outline', href: '/admin/promotions' },
  { title: 'Account', hint: 'Tutti gli utenti registrati', icon: 'people-outline', href: '/admin/users' },
  { title: 'Tessera punti', hint: 'Clienti, punti e premi', icon: 'card-outline', href: '/admin/loyalty' },
  { title: 'Locali Collab', hint: 'Codici partner e commissioni', icon: 'storefront-outline', href: '/admin/partners' },
  { title: 'Notifiche push', hint: 'Invia un messaggio a tutti', icon: 'notifications-outline', href: '/admin/notifications' },
  { title: 'Impostazioni', hint: 'Orari, consegna, pagamenti', icon: 'settings-outline', href: '/admin/settings' },
];

export default function AdminHome() {
  const { isAdmin, loading } = useAuth();
  const [stats, setStats] = useState({ active: 0, todayCount: 0, todayTotal: 0 });
  const [chats, setChats] = useState({ waiting: 0, today: 0 });
  const [special, setSpecial] = useState(0);

  const load = useCallback(async () => {
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const [{ count }, { data: today }, { count: waiting }, { count: chatsToday }] = await Promise.all([
      supabase.from('orders').select('id', { count: 'exact', head: true }).in('status', ACTIVE_STATUSES),
      supabase.from('orders').select('total_cents,status').gte('created_at', startOfDay.toISOString())
        .not('status', 'in', '(pending_payment,payment_failed,cancelled)'),
      supabase.from('chat_conversations').select('id', { count: 'exact', head: true }).eq('status', 'human'),
      supabase.from('chat_conversations').select('id', { count: 'exact', head: true }).gt('user_messages', 0).gte('created_at', startOfDay.toISOString()),
    ]);
    setChats({ waiting: waiting ?? 0, today: chatsToday ?? 0 });
    const { count: sp } = await supabase.from('special_requests').select('id', { count: 'exact', head: true }).eq('status', 'new');
    setSpecial(sp ?? 0);
    setStats({
      active: count ?? 0,
      todayCount: today?.length ?? 0,
      todayTotal: (today ?? []).reduce((s, o) => s + o.total_cents, 0),
    });
  }, []);

  useFocusEffect(useCallback(() => { if (isAdmin) load(); }, [isAdmin, load]));
  useEffect(() => {
    if (!isAdmin) return;
    const ch = supabase.channel('admin-dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_conversations' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'special_requests' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [isAdmin, load]);

  if (!loading && !isAdmin) return <Redirect href="/" />;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: Spacing.md }}>
        <Card style={{ flex: 1 }} onPress={() => router.push('/admin/orders')}>
          <Muted>Ordini attivi</Muted>
          <Text style={{ fontSize: 28, fontWeight: '900', color: Colors.primary }}>{stats.active}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Muted>Oggi</Muted>
          <Text style={{ fontSize: 20, fontWeight: '900', color: Colors.text }}>{stats.todayCount} ordini</Text>
          <Muted>{formatPrice(stats.todayTotal)}</Muted>
        </Card>
      </View>
      <Card onPress={() => router.push('/admin/chats')} style={chats.waiting ? { borderColor: Colors.danger, borderWidth: 2 } : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
          <Ionicons name="chatbubbles-outline" size={26} color={chats.waiting ? Colors.danger : Colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text }}>Chat clienti</Text>
            <Muted>{chats.waiting ? `${chats.waiting} ${chats.waiting === 1 ? 'chat aspetta' : 'chat aspettano'} una tua risposta` : `${chats.today} oggi · l'assistente risponde in automatico`}</Muted>
          </View>
          <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
        </View>
      </Card>
      <Card onPress={() => router.push('/admin/requests')} style={special ? { borderColor: Colors.danger, borderWidth: 2 } : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
          <Ionicons name="sparkles-outline" size={26} color={special ? Colors.danger : Colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text }}>Ordini speciali</Text>
            <Muted>{special ? `${special} ${special === 1 ? 'richiesta' : 'richieste'} da richiamare` : 'Fuori orario e dediche: nessuna da richiamare'}</Muted>
          </View>
          <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
        </View>
      </Card>
      <LiveVisitors />
      <Card onPress={() => router.push('/admin/scan')} style={{ backgroundColor: Colors.primary, borderColor: Colors.primary }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
          <Ionicons name="qr-code-outline" size={26} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#fff' }}>Scansiona tessera</Text>
            <Text style={{ color: '#fff', opacity: 0.85 }}>Aggiungi punti a un cliente in cassa</Text>
          </View>
        </View>
      </Card>
      <Subtitle>Gestione</Subtitle>
      {TILES.map((t) => (
        <Card key={t.title} onPress={() => router.push(t.href)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
            <Ionicons name={t.icon} size={26} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: Colors.text }}>{t.title}</Text>
              <Muted>{t.hint}</Muted>
            </View>
            <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
