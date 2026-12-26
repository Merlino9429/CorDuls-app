// Impostazioni → Risposte rapide della chat: nome del pulsante e testo che viene inserito nella risposta.
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, Muted, Row } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { supabase } from '@/lib/supabase';

export type Shortcut = { id?: string; label: string; body: string; sort_order: number };

export async function loadShortcuts(): Promise<Shortcut[]> {
  const { data } = await supabase.from('chat_shortcuts').select('id, label, body, sort_order').order('sort_order');
  return (data as Shortcut[]) ?? [];
}

const input = { borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: 10, fontSize: 15, color: Colors.text, backgroundColor: Colors.background } as const;

export function ShortcutsEditor() {
  const [list, setList] = useState<Shortcut[] | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { loadShortcuts().then(setList); }, []);
  if (!list) return <Muted>Carico…</Muted>;

  const upd = (i: number, k: 'label' | 'body', v: string) => setList(list.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; setList(next);
  };

  const save = async () => {
    const clean = list.map((x, i) => ({ ...x, label: x.label.trim(), body: x.body.trim(), sort_order: i + 1 })).filter((x) => x.label);
    setSaving(true);
    const { data: old } = await supabase.from('chat_shortcuts').select('id');
    const keep = new Set(clean.filter((x) => x.id).map((x) => x.id));
    const gone = (old ?? []).map((o) => o.id as string).filter((id) => !keep.has(id));
    let error = gone.length ? (await supabase.from('chat_shortcuts').delete().in('id', gone)).error : null;
    for (const x of clean) {
      if (error) break;
      error = x.id
        ? (await supabase.from('chat_shortcuts').update({ label: x.label, body: x.body, sort_order: x.sort_order }).eq('id', x.id)).error
        : (await supabase.from('chat_shortcuts').insert({ label: x.label, body: x.body, sort_order: x.sort_order })).error;
    }
    setSaving(false);
    if (error) { showAlert('Errore', error.message); return; }
    setList(await loadShortcuts());
    showAlert('Salvato', 'Risposte rapide aggiornate.');
  };

  return (
    <View style={{ gap: Spacing.sm }}>
      <Muted>Nella chat admin, accanto a "Invia", il pulsante ⚡ apre questo elenco: tocchi una voce e il testo va nella risposta, pronto da mandare o modificare.</Muted>
      {list.map((x, i) => (
        <Card key={x.id ?? `n${i}`}>
          <Row style={{ gap: Spacing.sm }}>
            <TextInput value={x.label} onChangeText={(v) => upd(i, 'label', v)} placeholder="Nome (es. 📸 Instagram)" placeholderTextColor={Colors.textMuted} maxLength={40} style={[input, { flex: 1, fontWeight: '700' }]} />
            <Pressable onPress={() => move(i, -1)} hitSlop={6}><Text style={{ fontSize: 18, color: Colors.textMuted }}>↑</Text></Pressable>
            <Pressable onPress={() => move(i, 1)} hitSlop={6}><Text style={{ fontSize: 18, color: Colors.textMuted }}>↓</Text></Pressable>
            <Pressable onPress={() => setList(list.filter((_, j) => j !== i))} hitSlop={6}><Text style={{ fontSize: 16, color: Colors.danger, fontWeight: '700' }}>Elimina</Text></Pressable>
          </Row>
          <TextInput value={x.body} onChangeText={(v) => upd(i, 'body', v)} placeholder="Testo del messaggio (anche link)" placeholderTextColor={Colors.textMuted} multiline maxLength={1000} style={[input, { marginTop: Spacing.sm, minHeight: 60 }]} />
        </Card>
      ))}
      <Button title="+ Aggiungi risposta rapida" variant="secondary" onPress={() => setList([...list, { label: '', body: '', sort_order: list.length + 1 }])} />
      <Button title={saving ? 'Salvo…' : 'Salva risposte rapide'} onPress={save} disabled={saving} />
    </View>
  );
}
