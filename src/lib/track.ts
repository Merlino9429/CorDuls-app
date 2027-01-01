// Statistiche anonime del percorso d'acquisto (menu → prodotto → carrello → checkout → ordine).
// Nessun dato personale: solo il nome del passo, un id casuale della visita e pochi dettagli tecnici.
import { Platform } from 'react-native';
import { supabase } from './supabase';

export type TrackEvent =
  | 'menu_view' | 'product_view' | 'add_to_cart' | 'cart_view' | 'checkout_view'
  | 'checkout_error' | 'order_submit' | 'order_created' | 'order_failed' | 'login_prompt'
  | 'chat_auto_open' | 'chat_open' | 'chat_send' | 'special_view' | 'special_request';

let sessionId = '';
export function visitId() {
  if (sessionId) return sessionId;
  try {
    if (Platform.OS === 'web' && typeof sessionStorage !== 'undefined') {
      sessionId = sessionStorage.getItem('cd-visit') ?? '';
      if (!sessionId) { sessionId = Math.random().toString(36).slice(2, 14); sessionStorage.setItem('cd-visit', sessionId); }
      return sessionId;
    }
  } catch { /* ignore */ }
  sessionId = Math.random().toString(36).slice(2, 14);
  return sessionId;
}

const sent = new Set<string>();
/** `once`: registra il passo una sola volta per visita (es. "ha visto il menu"). */
export function track(event: TrackEvent, props?: Record<string, string | number | boolean | null>, once = false) {
  const key = `${event}:${props ? JSON.stringify(props) : ''}`;
  if (once && sent.has(key)) return;
  sent.add(key);
  supabase.from('app_events').insert({ event, session_id: visitId(), props: props ?? null }).then(() => {}, () => {});
}

/** Dopo l'accesso aperto dal checkout si torna al checkout. */
export const AFTER_LOGIN_KEY = 'cor-duls-after-login';
