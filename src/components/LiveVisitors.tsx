// Dashboard admin: chi sta usando l'app adesso (aggiornato ogni 10 s).
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card, Muted } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';

interface Visitor {
  visit_id: string; user_id: string | null; page: string; cart_count: number; cart_cents: number;
  bar_code: string | null; device: string | null; started_at: string; updated_at: string;
}
const ONLINE_MS = 70_000;
const names = new Map<string, string>();

function pageLabel(page: string) {
  const [, a, b] = page.split('/');
  if (!a) return 'Menu';
  if (a === 'product' || a === 'combo') return names.get(b) ?? (a === 'product' ? 'Prodotto' : 'Combo');
  const map: Record<string, string> = {
    cart: 'Carrello', checkout: '💳 Checkout', login: 'Accesso / registrazione', profile: 'Profilo', tessera: 'Tessera punti',
    orders: 'I suoi ordini', order: 'Segue un ordine', 'ordine-bar': 'Segue un ordine', promo: 'Promo', collab: 'Collab', privacy: 'Privacy',
  };
  return map[a] ?? page;
}

function minutes(from: string) {
  const m = Math.floor((Date.now() - new Date(from).getTime()) / 60000);
  return m < 1 ? 'adesso' : `da ${m} min`;
}

export function LiveVisitors() {
  const [list, setList] = useState<Visitor[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const known = useRef(new Set<string>());

  const load = useCallback(async () => {
    const since = new Date(Date.now() - ONLINE_MS).toISOString();
    const { data } = await supabase.from('live_visitors').select('*').gte('updated_at', since).order('started_at');
    const rows = (data ?? []) as Visitor[];
    // nomi di prodotti/combo e clienti, caricati solo la prima volta
    const ids = rows.map((r) => r.page.split('/')[2]).filter((id) => id && !names.has(id));
    if (ids.length) {
      const [p, c] = await Promise.all([
        supabase.from('products').select('id,name').in('id', ids),
        supabase.from('combos').select('id,name').in('id', ids),
      ]);
      [...(p.data ?? []), ...(c.data ?? [])].forEach((x) => names.set(x.id, x.name));
    }
    const users = rows.map((r) => r.user_id).filter((u): u is string => !!u && !known.current.has(u));
    users.forEach((u) => known.current.add(u));
    if (users.length) {
      const { data: pr } = await supabase.from('profiles').select('id,full_name,email').in('id', users);
      setPeople((prev) => ({ ...prev, ...Object.fromEntries((pr ?? []).map((x) => [x.id, x.full_name || x.email || 'Cliente'])) }));
    }
    setList(rows);
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]));
  // aggiorna i "da X min" anche senza nuovi dati
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const inCart = list.filter((v) => v.cart_count > 0);
  const atCheckout = list.filter((v) => v.page.startsWith('/checkout'));

  return (
    <Card onPress={() => setOpen((o) => !o)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: list.length ? '#2e9e5b' : Colors.textMuted }} />
        <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text, flex: 1 }}>
          {list.length === 1 ? '1 cliente online' : `${list.length} clienti online`}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={Colors.textMuted} />
      </View>
      <Muted>
        {inCart.length} con il carrello pieno · {atCheckout.length} al checkout
      </Muted>
      {open && (
        <View style={{ marginTop: Spacing.sm, gap: Spacing.sm }}>
          {list.length === 0 && <Muted>Nessuno in questo momento.</Muted>}
          {list.map((v) => {
            const who = v.user_id ? people[v.user_id] ?? 'Cliente' : 'Ospite';
            return (
              <Pressable
                key={v.visit_id}
                disabled={!v.user_id}
                onPress={() => v.user_id && router.push(`/admin/customer/${v.user_id}`)}
                style={{ borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name={v.device === 'desktop' ? 'desktop-outline' : 'phone-portrait-outline'} size={16} color={Colors.textMuted} />
                  <Text style={{ fontWeight: '700', color: Colors.text, flex: 1 }} numberOfLines={1}>
                    {who}{v.bar_code ? ` · dal QR ${v.bar_code}` : ''}
                  </Text>
                  <Muted>{minutes(v.started_at)}</Muted>
                </View>
                <Muted>
                  Su: {pageLabel(v.page)}
                  {v.cart_count > 0 ? `  ·  🛒 ${v.cart_count} ${v.cart_count === 1 ? 'articolo' : 'articoli'}, ${formatPrice(v.cart_cents)}` : ''}
                </Muted>
              </Pressable>
            );
          })}
        </View>
      )}
    </Card>
  );
}
