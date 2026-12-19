// Modalità bar: chi apre il QR di un locale Collab con "ordini dal QR" attivi (es. corduls.it/?collab=DRGAHE)
// può ordinare senza registrarsi. L'ordine viene consegnato gratis al locale e si paga con carta.
// La modalità resta attiva per qualche ora su quel telefono (così non serve riscansionare il QR).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { normalizeCollabCode } from './collab';
import { supabase } from './supabase';

export interface GuestBar { code: string; name: string; address: string; until: number }

const KEY = 'cor-duls-guest-bar';
const NAME_KEY = 'cor-duls-guest-name';
const DURATION = 6 * 60 * 60_000; // 6 ore

async function lookup(code: string): Promise<Omit<GuestBar, 'until'> | null> {
  const { data } = await supabase.rpc('guest_partner', { p_code: code });
  const row = (data as { code: string; name: string; address: string }[] | null)?.[0];
  return row ?? null;
}

async function load(): Promise<GuestBar | null> {
  // 1) dal link del QR
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const fromUrl = new URLSearchParams(window.location.search).get('collab');
    if (fromUrl) {
      const found = await lookup(normalizeCollabCode(fromUrl)).catch(() => null);
      if (found) {
        const bar = { ...found, until: Date.now() + DURATION };
        await AsyncStorage.setItem(KEY, JSON.stringify(bar)).catch(() => {});
        return bar;
      }
    }
  }
  // 2) da una scansione recente
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as GuestBar | null;
    if (saved && saved.until > Date.now()) return saved;
    if (saved) await AsyncStorage.removeItem(KEY);
  } catch { /* ignore */ }
  return null;
}

const initial = load();

interface GuestBarState { bar: GuestBar | null; loading: boolean; exit: () => Promise<void> }
const Ctx = createContext<GuestBarState>({ bar: null, loading: true, exit: async () => {} });

export function GuestBarProvider({ children }: { children: ReactNode }) {
  const [bar, setBar] = useState<GuestBar | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    initial.then((b) => { setBar(b); setLoading(false); });
  }, []);
  const exit = useCallback(async () => {
    await AsyncStorage.removeItem(KEY).catch(() => {});
    setBar(null);
  }, []);
  return <Ctx.Provider value={{ bar, loading, exit }}>{children}</Ctx.Provider>;
}

export const useGuestBar = () => useContext(Ctx);

export async function getGuestName() {
  try { return (await AsyncStorage.getItem(NAME_KEY)) ?? ''; } catch { return ''; }
}
export async function saveGuestName(name: string) {
  try { await AsyncStorage.setItem(NAME_KEY, name.trim()); } catch { /* ignore */ }
}
