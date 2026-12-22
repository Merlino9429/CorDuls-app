import { currentOrNext, hasHours, hoursText, isOpenAt, whenLabel } from './hours';
import type { StoreSettings } from './types';

/** Aperto adesso secondo gli orari? (se gli orari non sono impostati vale l'interruttore "Accetto ordini") */
export function storeStatus(s: StoreSettings, now = Date.now()) {
  const h = s.hours;
  if (!hasHours(h)) return { open: true, nextOpen: null as number | null, closesAt: null as number | null, text: s.opening_hours ?? '' };
  const open = isOpenAt(h, now);
  const w = currentOrNext(h, now);
  return {
    open,
    nextOpen: !open && w ? w.start : null,
    closesAt: open && w ? w.end : null,
    text: hoursText(h),
  };
}

export const nextOpenText = (t: number | null) => (t ? `Riapriamo ${whenLabel(t)}` : 'Ora siamo chiusi');
