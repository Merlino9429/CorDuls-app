// Orari di apertura (ora di Roma), apertura/chiusura automatica e fasce per i preordini.
// Lo stesso file è copiato in supabase/functions/_shared/hours.ts: tenerli uguali.

/** ["19:00", "02:00"]: se la chiusura è prima dell'apertura si chiude il giorno dopo */
export type Range = [string, string];
export interface Hours {
  /** "0" = domenica … "6" = sabato; lista vuota = chiuso */
  weekly: Record<string, Range[]>;
  /** giorni speciali (es. Vigilia): sostituiscono l'orario settimanale di quel giorno */
  special?: { date: string; ranges: Range[] }[];
}
export interface Window { start: number; end: number }

const TZ = 'Europe/Rome';
const DAY = 86_400_000;
export const SLOT_STEP_MIN = 15;
const DOW = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const DOW_LONG = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

let fmt: Intl.DateTimeFormat | null = null;
function getFmt() {
  // creato solo quando serve (alcuni browser vecchi non conoscono tutte le opzioni)
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    } catch {
      fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    }
  }
  return fmt;
}
/** data e ora a Roma */
export function romeParts(t: number) {
  const p: Record<string, string> = {};
  for (const x of getFmt().formatToParts(new Date(t))) p[x.type] = x.value;
  const y = +p.year, m = +p.month, d = +p.day;
  return { y, m, d, h: +p.hour % 24, mi: +p.minute, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), date: `${p.year}-${p.month}-${p.day}` };
}
/** istante UTC di un'ora locale di Roma */
function romeToUtc(y: number, m: number, d: number, h: number, mi: number) {
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = romeParts(t);
    const diff = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Date.UTC(y, m - 1, d, h, mi);
    t -= diff;
  }
  return t;
}
const hm = (s: string) => { const [h, mi] = s.split(':').map((x) => parseInt(x, 10)); return { h: h || 0, mi: mi || 0 }; };

/** fasce di un giorno di calendario (data di Roma) */
export function rangesFor(hours: Hours, date: string, dow: number): Range[] {
  const sp = hours.special?.find((x) => x.date === date);
  return sp ? sp.ranges : hours.weekly[String(dow)] ?? [];
}

/** finestre di apertura che toccano l'intervallo [from, to] */
export function windows(hours: Hours, from: number, to: number): Window[] {
  const out: Window[] = [];
  for (let t = from - DAY; t <= to + DAY; t += DAY) {
    const p = romeParts(t);
    for (const [o, c] of rangesFor(hours, p.date, p.dow)) {
      const a = hm(o), b = hm(c);
      const start = romeToUtc(p.y, p.m, p.d, a.h, a.mi);
      const overnight = b.h * 60 + b.mi <= a.h * 60 + a.mi;
      const nd = overnight ? romeParts(Date.UTC(p.y, p.m - 1, p.d) + DAY + 12 * 3_600_000) : p;
      const end = romeToUtc(nd.y, nd.m, nd.d, b.h, b.mi);
      if (end > from && start < to) out.push({ start, end });
    }
  }
  // giorni attraversati due volte (dalla stessa data) si eliminano
  return out.sort((x, y) => x.start - y.start).filter((w, i, a) => i === 0 || w.start !== a[i - 1].start);
}

export const hasHours = (h: Hours | null | undefined): h is Hours => !!h && Object.values(h.weekly ?? {}).some((r) => r.length > 0);

export function isOpenAt(hours: Hours, t: number) {
  return windows(hours, t - DAY, t + DAY).some((w) => w.start <= t && t < w.end);
}
/** finestra in corso o la prossima (entro 8 giorni) */
export function currentOrNext(hours: Hours, t: number): Window | null {
  return windows(hours, t, t + 8 * DAY).find((w) => w.end > t) ?? null;
}

/** ultimo giorno prenotabile: maxDays giorni compreso oggi (data di Roma) */
function lastDate(now: number, maxDays: number) {
  return romeParts(now + Math.max(0, maxDays - 1) * DAY).date;
}

/** i prossimi n giorni di calendario (oggi compreso): data, giorno della settimana e numero */
export function nextDates(now: number, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const p = romeParts(now + i * DAY);
    return { date: p.date, dow: DOW[p.dow], day: p.d };
  });
}

/** fasce prenotabili da adesso + preparazione per maxDays giorni (oggi compreso), raggruppate per giorno */
export function slotDays(hours: Hours, now: number, prepMin: number, maxDays: number) {
  const step = SLOT_STEP_MIN * 60_000;
  const earliest = Math.ceil((now + prepMin * 60_000) / step) * step;
  const last = lastDate(now, maxDays);
  const days = new Map<string, number[]>();
  for (const w of windows(hours, now, now + (maxDays + 1) * DAY)) {
    // il giorno è quello di apertura della finestra (le 00:30 di sabato contano come venerdì sera)
    const day = romeParts(w.start).date;
    if (day > last) continue;
    for (let t = Math.max(Math.ceil(w.start / step) * step, earliest); t < w.end; t += step) {
      if (!days.has(day)) days.set(day, []);
      days.get(day)!.push(t);
    }
  }
  return [...days.entries()].map(([date, times]) => ({ date, times }));
}

/** un orario scelto è valido? (tolleranza di qualche minuto per chi resta sul checkout) */
export function validSlot(hours: Hours, t: number, now: number, prepMin: number, maxDays: number) {
  if (t < now + prepMin * 60_000 - 20 * 60_000) return false;
  const w = windows(hours, t - DAY, t + DAY).find((x) => x.start <= t && t < x.end);
  if (!w) return false;
  return romeParts(w.start).date <= lastDate(now, maxDays);
}

// ---- testi ----
const two = (n: number) => String(n).padStart(2, '0');
export const romeTime = (t: number) => { const p = romeParts(t); return `${p.h}:${two(p.mi)}`; };

/** "oggi", "domani", "giovedì 24 dicembre" */
export function dayLabel(date: string, now: number) {
  const today = romeParts(now).date;
  const tomorrow = romeParts(now + DAY).date;
  if (date === today) return 'oggi';
  if (date === tomorrow) return 'domani';
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DOW_LONG[dow]} ${d} ${MONTHS[m - 1]}`;
}
export const shortDay = (date: string, now: number) => {
  const l = dayLabel(date, now);
  if (l === 'oggi' || l === 'domani') return l[0].toUpperCase() + l.slice(1);
  const [y, m, d] = date.split('-').map(Number);
  return `${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}`;
};
/** "oggi alle 19:30", "giovedì 24 dicembre alle 19:30" */
export function whenLabel(t: number, now = Date.now()) {
  return `${dayLabel(romeParts(t).date, now)} alle ${romeTime(t)}`;
}

/** "Mar–Gio 19:00–23:30 · Ven–Dom 19:00–02:00 · Lun chiuso" */
export function hoursText(hours: Hours) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const key = (d: number) => (hours.weekly[String(d)] ?? []).map((r) => r.join('–')).join(', ');
  const groups: { from: number; to: number; k: string }[] = [];
  for (const d of order) {
    const k = key(d); const g = groups[groups.length - 1];
    if (g && g.k === k) g.to = d; else groups.push({ from: d, to: d, k });
  }
  const open = groups.filter((g) => g.k).map((g) => `${DOW[g.from]}${g.from !== g.to ? `–${DOW[g.to]}` : ''} ${g.k}`);
  const closed = groups.filter((g) => !g.k).map((g) => `${DOW[g.from]}${g.from !== g.to ? `–${DOW[g.to]}` : ''}`);
  return [...open, ...(closed.length ? [`${closed.join(', ')} chiuso`] : [])].join(' · ');
}
