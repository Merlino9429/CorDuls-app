// Sezione "Ordini speciali" del menu: ordine fuori orario o dedica speciale.
// Il cliente lascia nome e telefono, il negozio lo richiama.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, Field, Muted } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { track } from '@/lib/track';

type Kind = 'fuori_orario' | 'dedica';
const KINDS: { value: Kind; emoji: string; label: string; hint: string }[] = [
  { value: 'fuori_orario', emoji: '🌙', label: 'Ordine fuori orario', hint: 'Ti serve un dolce quando siamo chiusi' },
  { value: 'dedica', emoji: '💌', label: 'Dedica speciale', hint: 'Una sorpresa con un messaggio per qualcuno' },
];

export function SpecialRequestForm() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const send = async () => {
    if (name.trim().length < 2) return showAlert('Manca il nome', 'Scrivi il tuo nome.');
    if (phone.replace(/\D/g, '').length < 8) return showAlert('Numero di telefono', 'Scrivi un numero valido, così ti richiamiamo.');
    if (!kind) return showAlert('Tipo di richiesta', 'Scegli "Ordine fuori orario" o "Dedica speciale".');
    setBusy(true);
    try {
      await callFunction('special-request', { name: name.trim(), phone: phone.trim(), kind });
      track('special_request', { kind });
      setDone(true);
    } catch (e) {
      showAlert('Non inviata', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: Spacing.xl, backgroundColor: Colors.primarySoft, borderColor: Colors.primary, borderWidth: 2 }}>
        <Text style={{ fontSize: 44 }}>💜</Text>
        <Text style={{ fontSize: 20, fontWeight: '900', color: Colors.primaryDark, marginTop: Spacing.sm, textAlign: 'center' }}>Richiesta inviata!</Text>
        <Muted style={{ textAlign: 'center', marginTop: 4 }}>Grazie {name.trim().split(' ')[0]}, ti richiamiamo al più presto al {phone.trim()} per organizzare tutto insieme.</Muted>
        <Pressable onPress={() => { setDone(false); setKind(null); }} style={{ marginTop: Spacing.md }}>
          <Text style={{ color: Colors.primary, fontWeight: '700' }}>Invia un'altra richiesta</Text>
        </Pressable>
      </Card>
    );
  }

  return (
    <View>
      <Card style={{ backgroundColor: '#2B1611', borderColor: '#2B1611' }}>
        <Text style={{ color: '#F5D27A', fontWeight: '900', fontSize: 20 }}>✨ Ordini speciali</Text>
        <Text style={{ color: '#fff', marginTop: 6, fontSize: 15, lineHeight: 21 }}>
          Se vuoi ordinare fuori orario o fare una dedica speciale a qualcuno, compila il form: ti richiamiamo noi per organizzare tutto.
        </Text>
      </Card>
      <Card>
        <Field label="Nome" value={name} onChangeText={setName} placeholder="Il tuo nome" autoComplete="name" maxLength={80} />
        <Field label="Numero di telefono" value={phone} onChangeText={setPhone} placeholder="Es. 333 123 4567" keyboardType="phone-pad" autoComplete="tel" maxLength={25} />
        <Text style={{ fontWeight: '700', color: Colors.text, marginBottom: Spacing.sm }}>Tipo di richiesta</Text>
        <View style={{ gap: Spacing.sm }}>
          {KINDS.map((k) => {
            const on = kind === k.value;
            return (
              <Pressable key={k.value} onPress={() => setKind(k.value)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primarySoft : Colors.card }}>
                <Text style={{ fontSize: 26 }}>{k.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: on ? Colors.primaryDark : Colors.text }}>{k.label}</Text>
                  <Muted>{k.hint}</Muted>
                </View>
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? Colors.primary : Colors.border, alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: Colors.primary }} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Button title="Invia richiesta" onPress={send} loading={busy} style={{ marginTop: Spacing.lg }} />
        <Muted style={{ marginTop: Spacing.sm, fontSize: 12 }}>Usiamo nome e telefono solo per richiamarti su questa richiesta.</Muted>
      </Card>
    </View>
  );
}
