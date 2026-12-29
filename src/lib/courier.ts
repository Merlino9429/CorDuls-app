// Condivisione della posizione di chi consegna (telefono admin, web app).
// Resta attiva mentre l'app è aperta, anche cambiando pagina; si ferma da sola
// quando l'ordine viene segnato come consegnato (il server cancella la posizione).
import { Platform } from 'react-native';
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';

type State = { orders: string[]; error: string | null; last: number | null };
let state: State = { orders: [], error: null, last: null };
const subs = new Set<() => void>();
const emit = (s: Partial<State>) => { state = { ...state, ...s }; subs.forEach((f) => f()); };

let watchId: number | null = null;
let lastSent = 0;
let wake: { release: () => Promise<void> } | null = null;

async function send(pos: GeolocationPosition) {
  const now = Date.now();
  if (now - lastSent < 8000) return; // al massimo una volta ogni 8 secondi
  lastSent = now;
  const rows = state.orders.map((order_id) => ({
    order_id, lat: pos.coords.latitude, lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy, updated_at: new Date().toISOString(),
  }));
  if (!rows.length) return;
  const { error } = await supabase.from('order_tracking').upsert(rows);
  emit({ error: error ? error.message : null, last: now });
}

function startWatch() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.geolocation) {
    emit({ error: 'La posizione si condivide dalla web app (corduls.it) sul telefono.' });
    return;
  }
  if (watchId != null) return;
  lastSent = 0;
  watchId = navigator.geolocation.watchPosition(
    (p) => { send(p); },
    (e) => emit({ error: e.code === 1 ? 'Permesso posizione negato: abilitalo nelle impostazioni del browser.' : 'Posizione non disponibile, riprovo…' }),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
  );
  // schermo sempre acceso durante la consegna (dove il browser lo permette)
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
  nav.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {});
}

function stopWatch() {
  if (watchId != null && typeof navigator !== 'undefined') navigator.geolocation.clearWatch(watchId);
  watchId = null;
  wake?.release().catch(() => {});
  wake = null;
}

export function startSharing(orderId: string) {
  if (!state.orders.includes(orderId)) emit({ orders: [...state.orders, orderId], error: null });
  startWatch();
}

export function stopSharing(orderId: string) {
  const orders = state.orders.filter((o) => o !== orderId);
  emit({ orders });
  if (!orders.length) stopWatch();
  supabase.from('order_tracking').delete().eq('order_id', orderId).then(() => {});
}

export function useCourier() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
}
