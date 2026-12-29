import { useEffect, useState } from 'react';
import { Button, Field, Loading, Muted, Screen, Subtitle, ToggleRow } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { centsToInput, isoToRomeInput, ordersPausedText, parsePrice, romeInputToIso } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { geocodeAddress } from '@/lib/geo';
import type { StoreSettings } from '@/lib/types';
import { showAlert } from '@/lib/alert';
import { callFunction } from '@/lib/api';
import { DraftHours, HoursEditor, fromDraft, toDraft } from '@/components/HoursEditor';
import { hasHours, hoursText } from '@/lib/hours';
import { nextOpenText, storeStatus } from '@/lib/storeStatus';
import { ShortcutsEditor } from '@/components/ShortcutsEditor';

export default function AdminSettings() {
  const [s, setS] = useState<StoreSettings | null>(null);
  const [fee, setFee] = useState('');
  const [minOrder, setMinOrder] = useState('');
  const [freeOver, setFreeOver] = useState('');
  const [prep, setPrep] = useState('');
  const [perEuro, setPerEuro] = useState('');
  const [welcome, setWelcome] = useState('');
  const [saving, setSaving] = useState(false);
  const [resume, setResume] = useState('');
  const [maxKm, setMaxKm] = useState('');
  // zona estesa riservata (tabella visibile solo agli admin)
  const [extKm, setExtKm] = useState('');
  const [extMin, setExtMin] = useState('');
  const [extPlaces, setExtPlaces] = useState('');
  const [origAddress, setOrigAddress] = useState<string | null>(null);
  const [draftHours, setDraftHours] = useState<DraftHours>(toDraft(null));
  const [preDays, setPreDays] = useState('5');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    supabase.from('store_settings').select('*').eq('id', 1).single().then(({ data }) => {
      const st = data as StoreSettings;
      setS(st);
      if (st) {
        setFee(centsToInput(st.delivery_fee_cents));
        setMinOrder(centsToInput(st.delivery_min_order_cents));
        setFreeOver(centsToInput(st.delivery_free_over_cents));
        setPrep(String(st.prep_time_minutes));
        setPerEuro(String(st.points_per_euro ?? 1));
        setWelcome(String(st.loyalty_welcome_points ?? 0));
        setResume(isoToRomeInput(st.orders_resume_at));
        setMaxKm(st.delivery_max_km != null ? String(st.delivery_max_km).replace('.', ',') : '');
        setOrigAddress(st.address);
        setDraftHours(toDraft(st.hours));
        setPreDays(String(st.preorder_days ?? 5));
      }
    });
    supabase.from('delivery_private').select('*').eq('id', 1).maybeSingle().then(({ data: x }) => {
      if (!x) return;
      setExtKm(x.ext_km != null ? String(x.ext_km).replace('.', ',') : '');
      setExtMin(x.ext_min_order_cents ? centsToInput(x.ext_min_order_cents) : '');
      setExtPlaces((x.ext_places ?? []).join(', '));
    });
  }, []);

  if (!s) return <Loading />;
  const set = <K extends keyof StoreSettings>(k: K, v: StoreSettings[K]) => setS({ ...s, [k]: v });

  const save = async () => {
    const resumeIso = romeInputToIso(resume);
    if (resumeIso === undefined) { showAlert('Data non valida', 'Scrivi la data così: 19/12/2026 17:30'); return; }
    const km = maxKm.trim() ? Number(maxKm.replace(',', '.')) : null;
    if (km !== null && !(km > 0)) { showAlert('Raggio non valido', 'Scrivi i km (es. 10) oppure lascia vuoto per nessun limite.'); return; }
    const hours = fromDraft(draftHours);
    if (typeof hours === 'string') { showAlert('Orari', hours); return; }
    const pre = Math.min(14, Math.max(0, parseInt(preDays, 10) || 0));
    setSaving(true);
    // indirizzo del negozio cambiato: ricalcoliamo le coordinate (servono per il raggio di consegna)
    let coords: { store_lat: number | null; store_lng: number | null } | Record<string, never> = {};
    if (s.address !== origAddress) {
      const pt = s.address?.trim() ? await geocodeAddress(s.address) : null;
      coords = { store_lat: pt?.lat ?? null, store_lng: pt?.lng ?? null };
      if (!pt && km) showAlert('Attenzione', 'Non trovo l\'indirizzo del negozio sulla mappa: il raggio di consegna non verrà controllato finché non lo correggi (via, numero, città).');
    }
    const { error } = await supabase.from('store_settings').update({
      store_name: s.store_name, address: s.address, phone: s.phone,
      hours: hasHours(hours) ? hours : null, preorder_days: pre,
      opening_hours: hasHours(hours) ? hoursText(hours) : s.opening_hours,
      accepting_orders: s.accepting_orders, orders_resume_at: resumeIso, orders_email: s.orders_email?.trim() || null, pickup_enabled: s.pickup_enabled, delivery_enabled: s.delivery_enabled,
      cash_enabled: s.cash_enabled,
      chat_enabled: s.chat_enabled !== false,
      alexa_enabled: !!s.alexa_enabled, alexa_device: s.alexa_device?.trim() || null,
      card_payments_enabled: s.card_payments_enabled,
      delivery_fee_cents: parsePrice(fee) ?? 0,
      delivery_min_order_cents: parsePrice(minOrder) ?? 0,
      delivery_free_over_cents: parsePrice(freeOver),
      prep_time_minutes: parseInt(prep, 10) || 0,
      loyalty_enabled: s.loyalty_enabled,
      points_per_euro: Math.max(0, parseInt(perEuro, 10) || 0),
      loyalty_welcome_points: Math.max(0, parseInt(welcome, 10) || 0),
      delivery_max_km: km,
      // indirizzo cambiato: le coordinate del negozio vengono ricalcolate al prossimo ordine
      ...coords,
    }).eq('id', 1);
    if (!error) {
      const ek = extKm.trim() ? Number(extKm.replace(',', '.')) : null;
      await supabase.from('delivery_private').upsert({
        id: 1, ext_km: ek && ek > 0 ? ek : null, ext_min_order_cents: parsePrice(extMin) ?? 0,
        ext_places: extPlaces.split(',').map((x) => x.trim()).filter(Boolean),
      });
    }
    if (!error) { setOrigAddress(s.address); setS({ ...s, hours: hasHours(hours) ? hours : null, preorder_days: pre }); setDraftHours(toDraft(hours)); }
    setSaving(false);
    showAlert(error ? 'Errore' : 'Salvato', error ? error.message : 'Impostazioni aggiornate.');
  };

  return (
    <Screen>
      <ToggleRow label="Accetto ordini" hint="Interruttore generale: con gli orari impostati l'app apre e chiude da sola. Spegnilo solo per una chiusura straordinaria." value={s.accepting_orders} onChange={(v) => set('accepting_orders', v)} />
      {s.accepting_orders && hasHours(s.hours) ? (
        <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>
          {storeStatus(s).open ? '🟢 Adesso siamo aperti: si ordina per subito o si programma.' : `🌙 Adesso siamo chiusi (${nextOpenText(storeStatus(s).nextOpen).toLowerCase()}): si possono fare solo preordini.`}
        </Muted>
      ) : null}
      <Field label="Ordini in pausa fino al (gg/mm/aaaa hh:mm)" value={resume} onChangeText={setResume} placeholder="Es. 19/12/2026 17:30 — vuoto = nessuna pausa" />
      <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>
        {ordersPausedText({ orders_resume_at: romeInputToIso(resume) ?? null })
          ? `L'app mostra "${ordersPausedText({ orders_resume_at: romeInputToIso(resume) ?? null })}" e blocca gli ordini fino ad allora; poi riapre da sola.`
          : 'Nessuna pausa: si può ordinare normalmente. Svuota il campo e salva per riaprire subito.'}
      </Muted>

      <Field label="Email per i nuovi ordini" value={s.orders_email ?? ''} onChangeText={(v) => set('orders_email', v)} autoCapitalize="none" keyboardType="email-address" placeholder="Es. cordulslodi@gmail.com" />
      <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Qui arriva l&apos;email di ogni nuovo ordine con il pulsante &quot;In preparazione&quot;. Più indirizzi: separali con una virgola.</Muted>

      <Subtitle>Negozio</Subtitle>
      <Field label="Nome" value={s.store_name} onChangeText={(v) => set('store_name', v)} />
      <Field label="Indirizzo" value={s.address ?? ''} onChangeText={(v) => set('address', v)} />
      <Field label="Telefono" value={s.phone ?? ''} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
      <Subtitle>Orari di apertura</Subtitle>
      <Muted style={{ marginBottom: Spacing.sm }}>Gli ordini si aprono e si chiudono da soli con questi orari. Quando siete chiusi i clienti possono preordinare.</Muted>
      <HoursEditor value={draftHours} onChange={setDraftHours} />
      <Field label="Preordini: fino a quanti giorni prima" value={preDays} onChangeText={setPreDays} keyboardType="number-pad" placeholder="5" />
      <Field label="Tempo di preparazione (minuti)" value={prep} onChangeText={setPrep} keyboardType="number-pad" />

      <Subtitle>Ritiro e consegna</Subtitle>
      <ToggleRow label="Ritiro in negozio" value={s.pickup_enabled} onChange={(v) => set('pickup_enabled', v)} />
      <ToggleRow label="Consegna a domicilio" value={s.delivery_enabled} onChange={(v) => set('delivery_enabled', v)} />
      {s.delivery_enabled ? (
        <>
          <Field label="Costo consegna (€)" value={fee} onChangeText={setFee} keyboardType="decimal-pad" />
          <Field label="Ordine minimo per consegna (€)" value={minOrder} onChangeText={setMinOrder} keyboardType="decimal-pad" />
          <Field label="Consegna gratis sopra (€)" value={freeOver} onChangeText={setFreeOver} keyboardType="decimal-pad" placeholder="Mai" />
          <Field label="Raggio massimo di consegna (km)" value={maxKm} onChangeText={setMaxKm} keyboardType="decimal-pad" placeholder="Nessun limite" />
          <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Distanza in linea d&apos;aria dall&apos;indirizzo del negozio. Il cliente non la vede: se è troppo lontano, l&apos;ordine viene bloccato all&apos;invio con un messaggio. Se l&apos;indirizzo non si trova sulla mappa l&apos;ordine passa e nell&apos;email vedi &quot;distanza non verificata&quot;.</Muted>
          <Subtitle>🔒 Zona estesa (riservata)</Subtitle>
          <Field label="Raggio esteso (km)" value={extKm} onChangeText={setExtKm} keyboardType="decimal-pad" placeholder="Nessuna zona estesa" />
          <Field label="Ordine minimo nella zona estesa (€)" value={extMin} onChangeText={setExtMin} keyboardType="decimal-pad" />
          <Field label="Paesi con lo stesso minimo (separati da virgola)" value={extPlaces} onChangeText={setExtPlaces} placeholder="Es. Borghetto Lodigiano" />
          <Muted style={{ marginTop: -Spacing.sm, marginBottom: Spacing.md }}>Non compare da nessuna parte nell&apos;app. Oltre il raggio normale, fino al raggio esteso (e sempre nei paesi elencati), l&apos;ordine passa solo se raggiunge il minimo: altrimenti al cliente diciamo solo quanto deve aggiungere.</Muted>
        </>
      ) : null}

      <Subtitle>Chat clienti</Subtitle>
      <ToggleRow label="Chat in app" hint="Dopo 1 minuto nell'app si apre il saluto di Raffaella. Risponde l'assistente automatico; se serve, la chat passa a te in Admin → Chat clienti." value={s.chat_enabled !== false} onChange={(v) => set('chat_enabled', v)} />
      <Subtitle>Risposte rapide della chat</Subtitle>
      <ShortcutsEditor />
      <Subtitle>Alexa</Subtitle>
      <ToggleRow label="Annuncia i nuovi ordini su Alexa" hint="L'Echo dice numero, nome, consegna o ritiro, totale e orario (tramite Voice Monkey)" value={!!s.alexa_enabled} onChange={(v) => set('alexa_enabled', v)} />
      <Field label="Nome dello Speaker in Voice Monkey" value={s.alexa_device ?? ''} onChangeText={(v) => set('alexa_device', v)} autoCapitalize="none" placeholder="Es. laboratorio" />
      <Button title="🔊 Prova annuncio" variant="secondary" loading={testing} onPress={async () => {
        if (!s.alexa_device?.trim()) { showAlert('Alexa', 'Scrivi prima il nome del dispositivo creato in Voice Monkey.'); return; }
        setTesting(true);
        try { await callFunction('alexa-test', { device: s.alexa_device.trim() }); showAlert('Alexa', 'Annuncio inviato: dovresti sentirlo sull\'Echo tra pochi secondi.'); }
        catch (e) { showAlert('Alexa', (e as Error).message); }
        finally { setTesting(false); }
      }} />
      <Muted style={{ marginTop: Spacing.sm, marginBottom: Spacing.md }}>Ricordati di premere &quot;Salva&quot; per attivare gli annunci.</Muted>

      <Subtitle>Pagamenti</Subtitle>
      <ToggleRow label="Carta, Apple Pay, Google Pay (SumUp)" hint="Attivalo dopo aver collegato SumUp (vedi README)" value={s.card_payments_enabled} onChange={(v) => set('card_payments_enabled', v)} />
      <ToggleRow label="Contanti al ritiro / alla consegna" value={s.cash_enabled} onChange={(v) => set('cash_enabled', v)} />

      <Subtitle>Tessera punti</Subtitle>
      <ToggleRow label="Tessera punti attiva" value={s.loyalty_enabled} onChange={(v) => set('loyalty_enabled', v)} />
      {s.loyalty_enabled ? (
        <>
          <Field label="Punti per ogni euro speso" value={perEuro} onChangeText={setPerEuro} keyboardType="number-pad" />
          <Field label="Punti di benvenuto alla registrazione" value={welcome} onChangeText={setWelcome} keyboardType="number-pad" />
        </>
      ) : null}

      <Button title="Salva impostazioni" onPress={save} loading={saving} style={{ marginTop: Spacing.lg }} />
    </Screen>
  );
}
