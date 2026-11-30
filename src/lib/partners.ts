import { Platform, Share } from 'react-native';
import { showAlert } from './alert';

/** "2026-11" del mese dell'ordine, nel fuso orario italiano */
export const monthKey = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' }).slice(0, 7);

export const monthLabel = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const currentMonthKey = () => monthKey(new Date().toISOString());

export const OPEN_STATUSES = ['received', 'preparing', 'ready', 'out_for_delivery'];

/** Copia (web) o condivide (telefono) il link collab del locale. */
export async function shareText(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
    try { await navigator.clipboard.writeText(text); showAlert('Link copiato', text); return; } catch { /* poi Share */ }
  }
  try { await Share.share({ message: text }); } catch { showAlert('Il tuo link', text); }
}
