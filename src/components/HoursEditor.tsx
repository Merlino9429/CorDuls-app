// Orari settimanali e giorni speciali, usati per aprire/chiudere gli ordini da soli e per i preordini.
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { Muted, Row } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import type { Hours, Range } from '@/lib/hours';

const DAYS: [string, string][] = [['1', 'Lunedì'], ['2', 'Martedì'], ['3', 'Mercoledì'], ['4', 'Giovedì'], ['5', 'Venerdì'], ['6', 'Sabato'], ['0', 'Domenica']];
export const DEFAULT_RANGE: Range = ['19:00', '23:30'];

/** "19.3" / "1930" / "19:30" -> "19:30" (null se non valido) */
export function normTime(v: string): string | null {
  const m = /^(\d{1,2})[:.,]?(\d{2})?$/.exec(v.trim());
  if (!m) return null;
  const h = +m[1], mi = m[2] ? +m[2] : 0;
  if (h > 24 || mi > 59) return null;
  return `${String(h % 24).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}
/** "24/12/2026" -> "2026-12-24" */
export function normDate(v: string): string | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v.trim());
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}
export const isoToIt = (d: string) => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };

function TimeBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <TextInput value={value} onChangeText={onChange} placeholder="19:00" keyboardType="numbers-and-punctuation" maxLength={5}
      style={{ width: 70, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingVertical: 6, paddingHorizontal: 8, fontSize: 16, color: Colors.text, backgroundColor: Colors.card, textAlign: 'center' }} />
  );
}

/** Stato in modifica: orari come testo, così si può scrivere liberamente; si valida al salvataggio. */
export interface DraftHours {
  weekly: Record<string, { open: boolean; from: string; to: string }>;
  special: { date: string; open: boolean; from: string; to: string }[];
}
export function toDraft(h: Hours | null | undefined): DraftHours {
  const weekly: DraftHours['weekly'] = {};
  for (const [k] of DAYS) {
    const r = h?.weekly?.[k]?.[0];
    weekly[k] = { open: !!r, from: r?.[0] ?? DEFAULT_RANGE[0], to: r?.[1] ?? DEFAULT_RANGE[1] };
  }
  const special = (h?.special ?? []).map((s) => ({ date: isoToIt(s.date), open: s.ranges.length > 0, from: s.ranges[0]?.[0] ?? DEFAULT_RANGE[0], to: s.ranges[0]?.[1] ?? DEFAULT_RANGE[1] }));
  return { weekly, special };
}
/** Draft -> Hours, oppure il messaggio d'errore */
export function fromDraft(d: DraftHours): Hours | string {
  const weekly: Hours['weekly'] = {};
  for (const [k, label] of DAYS) {
    const w = d.weekly[k];
    if (!w.open) { weekly[k] = []; continue; }
    const a = normTime(w.from), b = normTime(w.to);
    if (!a || !b) return `Orario non valido per ${label}: scrivi tipo 19:00 e 23:30.`;
    weekly[k] = [[a, b]];
  }
  const special: NonNullable<Hours['special']> = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const s of d.special) {
    if (!s.date.trim()) continue;
    const date = normDate(s.date);
    if (!date) return `Data non valida "${s.date}": scrivi tipo 24/12/2026.`;
    if (date < today) continue; // giorni passati: si tolgono da soli
    if (!s.open) { special.push({ date, ranges: [] }); continue; }
    const a = normTime(s.from), b = normTime(s.to);
    if (!a || !b) return `Orario non valido per il ${s.date}.`;
    special.push({ date, ranges: [[a, b]] });
  }
  return { weekly, special: special.sort((x, y) => x.date.localeCompare(y.date)) };
}

export function HoursEditor({ value, onChange }: { value: DraftHours; onChange: (d: DraftHours) => void }) {
  const setDay = (k: string, patch: Partial<DraftHours['weekly'][string]>) => onChange({ ...value, weekly: { ...value.weekly, [k]: { ...value.weekly[k], ...patch } } });
  const setSpecial = (i: number, patch: Partial<DraftHours['special'][number]>) => onChange({ ...value, special: value.special.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <View style={{ marginBottom: Spacing.md }}>
      {DAYS.map(([k, label]) => {
        const d = value.weekly[k];
        return (
          <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: 6, gap: Spacing.sm }}>
            <Text style={{ width: 92, fontWeight: '700', color: Colors.text }}>{label}</Text>
            {d.open ? (
              <Row style={{ gap: 6, flex: 1 }}>
                <TimeBox value={d.from} onChange={(v) => setDay(k, { from: v })} />
                <Text style={{ color: Colors.textMuted }}>–</Text>
                <TimeBox value={d.to} onChange={(v) => setDay(k, { to: v })} />
              </Row>
            ) : <Text style={{ flex: 1, color: Colors.textMuted }}>Chiuso</Text>}
            <Switch value={d.open} onValueChange={(v) => setDay(k, { open: v })} trackColor={{ true: Colors.primary }} />
          </Row>
        );
      })}
      <Muted style={{ marginTop: 4 }}>Se la chiusura è dopo mezzanotte scrivi l&apos;ora del giorno dopo (es. 19:00 – 02:00).</Muted>

      <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text, marginTop: Spacing.lg }}>Giorni speciali</Text>
      <Muted>Feste, chiusure o orari diversi: valgono al posto dell&apos;orario settimanale per quel giorno.</Muted>
      {value.special.map((s, i) => (
        <View key={i} style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm }}>
          <Row style={{ justifyContent: 'space-between', gap: Spacing.sm }}>
            <TextInput value={s.date} onChangeText={(v) => setSpecial(i, { date: v })} placeholder="24/12/2026" maxLength={10}
              style={{ flex: 1, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingVertical: 6, paddingHorizontal: 8, fontSize: 16, color: Colors.text, backgroundColor: Colors.card }} />
            <Text style={{ color: s.open ? Colors.text : Colors.danger, fontWeight: '700' }}>{s.open ? 'Aperto' : 'Chiuso'}</Text>
            <Switch value={s.open} onValueChange={(v) => setSpecial(i, { open: v })} trackColor={{ true: Colors.primary }} />
            <Pressable onPress={() => onChange({ ...value, special: value.special.filter((_, j) => j !== i) })} hitSlop={8}>
              <Text style={{ color: Colors.danger, fontSize: 18 }}>✕</Text>
            </Pressable>
          </Row>
          {s.open ? (
            <Row style={{ gap: 6, marginTop: 6 }}>
              <TimeBox value={s.from} onChange={(v) => setSpecial(i, { from: v })} />
              <Text style={{ color: Colors.textMuted }}>–</Text>
              <TimeBox value={s.to} onChange={(v) => setSpecial(i, { to: v })} />
            </Row>
          ) : null}
        </View>
      ))}
      <Pressable onPress={() => onChange({ ...value, special: [...value.special, { date: '', open: false, from: DEFAULT_RANGE[0], to: DEFAULT_RANGE[1] }] })} style={{ marginTop: Spacing.sm }}>
        <Text style={{ color: Colors.primary, fontWeight: '700' }}>+ Aggiungi giorno speciale</Text>
      </Pressable>
    </View>
  );
}
