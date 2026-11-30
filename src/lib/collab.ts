// Programma Collab: il codice del locale può arrivare da un link (corduls.it/?collab=CODICE)
// e viene ricordato per i prossimi ordini.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const KEY = 'cor-duls-collab-code';
const CODE = /^[A-Z0-9-]{3,20}$/;

export const normalizeCollabCode = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

// letto subito all'avvio, prima che il router cambi pagina (es. verso l'accesso)
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('collab');
    if (fromUrl && CODE.test(normalizeCollabCode(fromUrl))) {
      AsyncStorage.setItem(KEY, normalizeCollabCode(fromUrl)).catch(() => {});
    }
  } catch { /* ignore */ }
}

export async function getSavedCollabCode() {
  try { return (await AsyncStorage.getItem(KEY)) ?? ''; } catch { return ''; }
}

export async function saveCollabCode(code: string) {
  const c = normalizeCollabCode(code);
  try {
    if (c) await AsyncStorage.setItem(KEY, c);
    else await AsyncStorage.removeItem(KEY);
  } catch { /* ignore */ }
}

export const collabLink = (code: string) => `https://corduls.it/?collab=${encodeURIComponent(code)}`;
