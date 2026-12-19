import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { CollabQrCard } from '@/components/CollabQrCard';
import { Button, Card, Field, Loading, Muted, Row, Screen, Subtitle, ToggleRow } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { useAuth } from '@/lib/auth';
import { collabLink, normalizeCollabCode } from '@/lib/collab';
import { callFunction } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { currentMonthKey, monthLabel } from '@/lib/partners';
import { loadPartnerStats, type MonthStats } from '@/lib/partnerStats';
import { supabase } from '@/lib/supabase';
import type { Partner } from '@/lib/types';

export default function EditPartner() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const navigation = useNavigation();
  const { session } = useAuth();
  const [loaded, setLoaded] = useState(isNew);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [rate, setRate] = useState('10');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState(true);
  const [guestOrders, setGuestOrders] = useState(false);
  const [months, setMonths] = useState<MonthStats[]>([]);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('partners').select('*').eq('id', id).single();
    const p = data as Partner;
    if (p) {
      setPartner(p); setName(p.name); setCode(p.code); setRate(String(Number(p.commission_rate)));
      setEmail(p.email ?? ''); setAddress(p.address ?? ''); setPhone(p.phone ?? ''); setActive(p.active); setGuestOrders(!!p.guest_orders);
      const { byPartner } = await loadPartnerStats([p.id]);
      setMonths(byPartner(p.id));
    }
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    navigation.setOptions({ title: isNew ? 'Nuovo locale' : 'Locale Collab' });
  }, [isNew, navigation]);
  useFocusEffect(useCallback(() => { if (!isNew) load(); }, [isNew, load]));

  if (!loaded) return <Loading />;

  const save = async () => {
    const c = normalizeCollabCode(code);
    const r = Number(rate.replace(',', '.'));
    if (!name.trim()) { showAlert('Attenzione', 'Inserisci il nome del locale.'); return; }
    if (!/^[A-Z0-9-]{3,20}$/.test(c)) { showAlert('Codice non valido', 'Da 3 a 20 caratteri: lettere, numeri e trattino (es. BARCENTRALE).'); return; }
    if (!(r >= 0 && r <= 100)) { showAlert('Attenzione', 'Commissione tra 0 e 100%.'); return; }
    if (guestOrders && !address.trim()) { showAlert('Attenzione', 'Per gli ordini dal QR serve l\'indirizzo del locale (dove consegniamo).'); return; }
    setSaving(true);
    try {
      // collega l'account se esiste già un cliente registrato con quell'email
      const mail = email.trim().toLowerCase();
      let userId: string | null = partner?.user_id ?? null;
      if (mail && mail !== (partner?.email ?? '').toLowerCase()) {
        const { data: prof } = await supabase.from('profiles').select('id').ilike('email', mail).maybeSingle();
        userId = prof?.id ?? null;
      }
      if (!mail) userId = null;
      const row = { name: name.trim(), code: c, commission_rate: r, email: mail || null, user_id: userId, address: address.trim() || null, phone: phone.trim() || null, active, guest_orders: guestOrders };
      const { data: savedRow, error } = isNew
        ? await supabase.from('partners').insert(row).select('id').single()
        : await supabase.from('partners').update(row).eq('id', id).select('id').single();
      if (error) throw new Error(error.message.includes('duplicate') || error.code === '23505' ? 'Questo codice o questo account è già usato da un altro locale.' : error.message);
      // nuovo locale o email cambiata: parte l'email di benvenuto con la creazione della password
      if (mail && (isNew || mail !== (partner?.email ?? '').toLowerCase())) {
        try {
          const r = await callFunction<{ new_account: boolean }>('invite-partner', { partner_id: savedRow.id });
          showAlert('Locale salvato', r.new_account
            ? `Abbiamo inviato a ${mail} l'email di benvenuto: il locale crea la sua password e trova subito l'Area Collab.`
            : `${mail} era già registrata: account collegato e email di benvenuto inviata.`);
        } catch (e) {
          showAlert('Locale salvato, email non inviata', `${(e as Error).message}\nPuoi riprovare con "Invia di nuovo l'email di benvenuto".`);
        }
      }
      router.back();
    } catch (e) {
      showAlert('Errore', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const markPaid = (m: MonthStats) => showAlert(`Segnare ${monthLabel(m.month)} come pagato?`, `${formatPrice(m.commission_cents)} a ${name}.`, [
    { text: 'Annulla', style: 'cancel' },
    {
      text: 'Segna pagato', onPress: async () => {
        const { error } = await supabase.from('partner_payouts').insert({ partner_id: id, month: `${m.month}-01`, amount_cents: m.commission_cents, created_by: session?.user.id });
        if (error) showAlert('Errore', error.message); else load();
      },
    },
  ]);

  const undoPaid = (m: MonthStats) => showAlert('Annullare il pagamento registrato?', monthLabel(m.month), [
    { text: 'No', style: 'cancel' },
    { text: 'Annulla pagamento', style: 'destructive', onPress: async () => { await supabase.from('partner_payouts').delete().eq('id', m.payout!.id); load(); } },
  ]);

  const remove = () => showAlert('Eliminare il locale?', 'Gli ordini già fatti restano, ma senza collegamento al locale. Per fermarlo temporaneamente usa "Attivo".', [
    { text: 'Annulla', style: 'cancel' },
    { text: 'Elimina', style: 'destructive', onPress: async () => { await supabase.from('partners').delete().eq('id', id); router.back(); } },
  ]);

  const resend = async () => {
    setSending(true);
    try {
      const r = await callFunction<{ new_account: boolean }>('invite-partner', { partner_id: id });
      showAlert('Email inviata', r.new_account ? `Nuovo link per creare la password inviato a ${partner?.email}.` : `Email inviata a ${partner?.email}: l'account è già attivo.`);
      load();
    } catch (e) {
      showAlert('Email non inviata', (e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const cur = currentMonthKey();
  const link = partner ? collabLink(partner.code) : null;

  return (
    <Screen>
      <Field label="Nome del locale *" value={name} onChangeText={setName} placeholder="Es. Bar Centrale" />
      <Field label="Codice collab *" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" placeholder="Es. BARCENTRALE" />
      <Field label="Commissione (%)" value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
      <Field label="Email dell'account del locale" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Es. bar@esempio.it" />
      <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>
        {partner?.user_id ? '✅ Account collegato: con questa email il locale vede la sua Area Collab.' : 'Al salvataggio inviamo a questa email il benvenuto con il link per creare la password e attivare l\'Area Collab.'}
        {partner?.welcome_sent_at ? `\nEmail di benvenuto inviata il ${formatDateTime(partner.welcome_sent_at)}.` : ''}
      </Muted>
      {partner?.email ? (
        <Button title="Invia di nuovo l'email di benvenuto" variant="secondary" onPress={resend} loading={sending} style={{ marginBottom: Spacing.md }} />
      ) : null}
      <Field label="Indirizzo" value={address} onChangeText={setAddress} />
      <Field label="Telefono" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <ToggleRow
        label="Ordini dal QR senza registrazione"
        hint="Chi scansiona il QR ordina scrivendo solo il nome, paga con carta e riceve la consegna gratis a questo indirizzo"
        value={guestOrders}
        onChange={setGuestOrders}
      />
      <ToggleRow label="Attivo" hint="Se spento, il codice non è accettato negli ordini" value={active} onChange={setActive} />
      <Button title="Salva" onPress={save} loading={saving} style={{ marginTop: Spacing.md }} />

      {link ? (
        <>
          <Subtitle>QR code da stampare</Subtitle>
          <CollabQrCard name={partner!.name} code={partner!.code} />
        </>
      ) : null}

      {!isNew ? (
        <>
          <Subtitle>Ordini e commissioni</Subtitle>
          {months.length === 0 ? <Muted>Ancora nessun ordine con questo codice.</Muted> : months.map((m) => (
            <Card key={m.month}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View>
                  <Text style={{ fontWeight: '800', color: Colors.text }}>{monthLabel(m.month)}{m.month === cur ? ' (in corso)' : ''}</Text>
                  <Muted>{m.completed} completati{m.open ? ` · ${m.open} in corso` : ''} · netto {formatPrice(m.net_cents)}</Muted>
                </View>
                <Text style={{ fontWeight: '900', fontSize: 16, color: Colors.primary }}>{formatPrice(m.commission_cents)}</Text>
              </Row>
              {m.payout ? (
                <Row style={{ justifyContent: 'space-between', marginTop: Spacing.sm }}>
                  <Muted style={{ color: Colors.success }}>Pagato {formatPrice(m.payout.amount_cents)} il {new Date(m.payout.paid_at).toLocaleDateString('it-IT')}</Muted>
                  <Text style={{ color: Colors.danger, fontWeight: '600' }} onPress={() => undoPaid(m)}>Annulla</Text>
                </Row>
              ) : m.month !== cur && m.commission_cents > 0 ? (
                <Button title="Segna come pagato" variant="secondary" onPress={() => markPaid(m)} style={{ marginTop: Spacing.sm }} />
              ) : null}
            </Card>
          ))}
          <Button title="Elimina locale" variant="ghost" onPress={remove} style={{ marginTop: Spacing.lg }} />
        </>
      ) : null}
    </Screen>
  );
}
