import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Badge, Card, Loading, Muted, Row, Screen, Segmented, styles } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';

type Account = Profile & { created_at: string };
type Filter = 'all' | 'customer' | 'collab' | 'admin';

// Elenco di tutti gli account registrati sull'app (solo admin: lo garantisce la RLS dei profili).
export default function AdminUsers() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [partnerOf, setPartnerOf] = useState<Record<string, string>>({});
  const [orders, setOrders] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [newThisWeek, setNewThisWeek] = useState(0);

  const load = useCallback(async () => {
    const [{ data: p }, { data: pa }, { data: o }] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('partners').select('name, user_id').not('user_id', 'is', null),
      supabase.from('orders').select('user_id').not('user_id', 'is', null)
        .not('status', 'in', '(pending_payment,payment_failed,cancelled)'),
    ]);
    setPartnerOf(Object.fromEntries((pa ?? []).map((x) => [x.user_id as string, x.name as string])));
    const counts: Record<string, number> = {};
    for (const r of o ?? []) counts[r.user_id as string] = (counts[r.user_id as string] ?? 0) + 1;
    setOrders(counts);
    const weekAgo = Date.now() - 7 * 864e5;
    setNewThisWeek(((p as Account[]) ?? []).filter((a) => new Date(a.created_at).getTime() > weekAgo).length);
    setAccounts((p as Account[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const kindOf = useCallback((a: Account): Filter => (a.role === 'admin' ? 'admin' : partnerOf[a.id] ? 'collab' : 'customer'), [partnerOf]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (accounts ?? []).filter((a) => (filter === 'all' || kindOf(a) === filter) && (!q
      || [a.full_name, a.email, a.phone, a.card_number, partnerOf[a.id]].some((v) => v?.toLowerCase().includes(q))));
  }, [accounts, filter, query, kindOf, partnerOf]);

  if (!accounts) return <Loading />;

  const count = (f: Filter) => accounts.filter((a) => f === 'all' || kindOf(a) === f).length;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: Spacing.md }}>
        <Card style={{ flex: 1 }}>
          <Muted>Account registrati</Muted>
          <Text style={{ fontSize: 28, fontWeight: '900', color: Colors.primary }}>{accounts.length}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Muted>Nuovi negli ultimi 7 giorni</Muted>
          <Text style={{ fontSize: 28, fontWeight: '900', color: Colors.primary }}>{newThisWeek}</Text>
        </Card>
      </View>

      <TextInput value={query} onChangeText={setQuery} placeholder="Cerca nome, email, telefono o tessera" placeholderTextColor={Colors.textMuted}
        autoCapitalize="none" style={[styles.input, { marginBottom: Spacing.md }]} />
      <Segmented value={filter} onChange={setFilter} options={[
        { value: 'all', label: `Tutti (${count('all')})` },
        { value: 'customer', label: `Clienti (${count('customer')})` },
        { value: 'collab', label: `Collab (${count('collab')})` },
        { value: 'admin', label: `Admin (${count('admin')})` },
      ]} />

      {shown.length === 0 ? <Muted>Nessun account trovato.</Muted> : shown.map((a) => {
        const kind = kindOf(a);
        return (
          <Card key={a.id} onPress={() => router.push(`/admin/customer/${a.id}`)}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: Colors.text }}>{a.full_name || a.email || 'Senza nome'}</Text>
                <Muted selectable>{[a.email, a.phone].filter(Boolean).join(' · ') || '—'}</Muted>
                <Muted>Tessera {a.card_number} · iscritto il {formatDateTime(a.created_at)}</Muted>
                <Muted>{orders[a.id] ? `${orders[a.id]} ${orders[a.id] === 1 ? 'ordine' : 'ordini'}` : 'Nessun ordine'}</Muted>
              </View>
              {kind === 'admin' ? <Badge label="Admin" color={Colors.danger} />
                : kind === 'collab' ? <Badge label={`Collab · ${partnerOf[a.id]}`} />
                : null}
            </Row>
          </Card>
        );
      })}
    </Screen>
  );
}
