// Codice sconto arrivato da un link (email, notifica): resta salvato e il checkout lo inserisce da solo.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'cor-duls-promo-code';
const DURATION = 3 * 24 * 60 * 60 * 1000;

export async function savePromoCode(code: string | null | undefined) {
  const c = (code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
  if (!c) return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ code: c, until: Date.now() + DURATION })).catch(() => {});
}

export async function getPromoCode(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const { code, until } = JSON.parse(raw) as { code: string; until: number };
    if (until < Date.now()) { await AsyncStorage.removeItem(KEY); return null; }
    return code;
  } catch { return null; }
}

export async function clearPromoCode() {
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
