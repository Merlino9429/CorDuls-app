// "Clienti online" per la dashboard admin: ogni visita aperta manda un segnale ogni 25 s
// con la pagina corrente e il carrello (quantità e totale). Nessun nome o contatto: l'account,
// se c'è, lo ricava il server dalla sessione.
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useAuth } from './auth';
import { useCart } from './cart';
import { useGuestBar } from './guestBar';
import { supabase } from './supabase';
import { visitId } from './track';

const EVERY = 25_000;

function device() {
  if (Platform.OS !== 'web') return Platform.OS;
  try { return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop'; } catch { return 'web'; }
}

export function PresencePing() {
  const { isAdmin, loading, session } = useAuth();
  const { count, subtotal } = useCart();
  const { bar } = useGuestBar();
  const page = usePathname();
  const state = useRef({ page, count, subtotal, bar: bar?.code ?? null });
  state.current = { page, count, subtotal, bar: bar?.code ?? null };
  const off = loading || isAdmin;

  const ping = (leave = false) => {
    const s = state.current;
    supabase.rpc('ping_presence', {
      p_visit: visitId(), p_page: s.page, p_cart_count: s.count, p_cart_cents: s.subtotal,
      p_bar: s.bar, p_device: device(), p_leave: leave,
    }).then(() => {}, () => {});
  };

  // subito a ogni cambio pagina/carrello/accesso
  useEffect(() => { if (!off) ping(); }, [off, page, count, subtotal, session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (off) return;
    const visible = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState === 'visible';
    const t = setInterval(() => { if (visible()) ping(); }, EVERY);
    const onVis = () => ping(!visible());
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [off]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
