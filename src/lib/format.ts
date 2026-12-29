import { romeTime, whenLabel } from './hours';
import type { OrderStatus, Promotion } from './types';

export const formatPrice = (cents: number) =>
  `€ ${(cents / 100).toFixed(2).replace('.', ',')}`;

/** "4,50" / "4.50" / "4" -> 450. Restituisce null se non valido. */
export function parsePrice(input: string): number | null {
  const n = Number(input.replace(',', '.').trim());
  if (!input.trim() || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export const centsToInput = (cents: number | null | undefined) =>
  cents == null ? '' : (cents / 100).toFixed(2).replace('.', ',');

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('it-IT', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

/** orario programmato: "ore 19:30" se è oggi, "📅 giovedì 24 dicembre alle 19:30" se è un preordine */
export function formatWhen(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime();
  const label = whenLabel(t, now);
  return label.startsWith('oggi') ? `ore ${romeTime(t)}` : `📅 ${label}`;
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'In attesa di pagamento',
  payment_failed: 'Pagamento non riuscito',
  received: 'Ricevuto',
  preparing: 'In preparazione',
  ready: 'Pronto',
  out_for_delivery: 'In consegna',
  completed: 'Completato',
  cancelled: 'Annullato',
};

export const STATUS_COLORS: Record<OrderStatus, string> = {
  pending_payment: '#D48A1A',
  payment_failed: '#C0392B',
  received: '#2D6CDF',
  preparing: '#8E44AD',
  ready: '#2E8B57',
  out_for_delivery: '#16A085',
  completed: '#7F8C8D',
  cancelled: '#C0392B',
};

export const ACTIVE_STATUSES: OrderStatus[] = ['received', 'preparing', 'ready', 'out_for_delivery'];

export function promoLabel(p: Pick<Promotion, 'discount_type' | 'discount_value' | 'free_delivery'>) {
  if (p.free_delivery) return '🛵 Consegna gratis';
  if (p.discount_type === 'percent') return `-${p.discount_value}%`;
  if (p.discount_type === 'fixed') return `-${formatPrice(p.discount_value)}`;
  if (p.discount_type === 'second_half') return '2° a metà';
  return null;
}

const ROME = 'Europe/Rome';

/** "sabato 19 dicembre alle 17:30" (ora italiana) */
export function formatResumeAt(iso: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('it-IT', { timeZone: ROME, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month} alle ${p.hour}:${p.minute}`;
}

/** Ordini sospesi fino a una data futura? Restituisce il testo dell'avviso, o null se si può ordinare. */
export function ordersPausedText(s: { orders_resume_at?: string | null } | null | undefined, now = Date.now()) {
  if (!s?.orders_resume_at || new Date(s.orders_resume_at).getTime() <= now) return null;
  return `Gli ordini riprenderanno ${formatResumeAt(s.orders_resume_at)}`;
}

/** ISO -> "19/12/2026 17:30" in ora italiana (per il campo admin) */
export function isoToRomeInput(iso: string | null) {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('it-IT', { timeZone: ROME, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** "19/12/2026 17:30" (ora italiana) -> ISO. undefined se non valido, null se vuoto. */
export function romeInputToIso(input: string): string | null | undefined {
  const t = input.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2})[:.](\d{2})$/);
  if (!m) return undefined;
  const [d, mo, y, h, mi] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // differenza tra l'ora di Roma e UTC in quel momento (CET/CEST)
  const back = isoToRomeInput(new Date(guess).toISOString()).match(/^(\d+)\/(\d+)\/(\d+) (\d+):(\d+)$/)!.slice(1).map(Number);
  const offset = Date.UTC(back[2], back[1] - 1, back[0], back[3], back[4]) - guess;
  const iso = new Date(guess - offset);
  return Number.isNaN(iso.getTime()) ? undefined : iso.toISOString();
}

/** Promo da mostrare a questo utente: quelle per tutti e quelle riservate a lui (anche per l'admin, che via RLS le vede tutte). */
export const visiblePromos = <P extends { user_id?: string | null; starts_at?: string | null; ends_at?: string | null }>(list: P[], uid: string | undefined) =>
  list.filter((p) => (!p.user_id || p.user_id === uid)
    && (!p.starts_at || new Date(p.starts_at).getTime() <= Date.now())
    && (!p.ends_at || new Date(p.ends_at).getTime() > Date.now()));
