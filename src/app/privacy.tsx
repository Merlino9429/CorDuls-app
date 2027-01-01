import { Text, View } from 'react-native';
import { Muted, Screen, Subtitle } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';

// ⚠️ BOZZA da completare e far verificare (dati aziendali tra parentesi quadre).
const SECTIONS: { title: string; body: string }[] = [
  { title: 'Titolare del trattamento', body: 'Cor Duls di Vitale Raffelina e C. S.n.c., Via Volturno 31, 26900 Lodi (LO), P.IVA 14985920967. Email: cordulslodi@gmail.com.' },
  { title: 'Dati che raccogliamo', body: 'Nome, email, telefono e indirizzo di consegna; ordini effettuati (anche senza account); punti della tessera; il contenuto del carrello quando arrivi al checkout, se hai dato il consenso ai promemoria; statistiche anonime sull’uso dell’app (pagine e passaggi dell’ordine, senza dati personali) e, mentre l’app è aperta, la pagina in cui ti trovi e il totale del carrello, visibili al negozio per pochi minuti e poi cancellati; se attivi le notifiche, un identificativo tecnico del dispositivo o del browser. Se compili il form “Ordini speciali”, nome e telefono per richiamarti su quella richiesta. Non conserviamo i dati della carta: il pagamento avviene sulla pagina sicura di SumUp.' },
  { title: 'Perché li usiamo', body: 'Per gestire ordini, pagamenti, ritiro e consegna, compresa la verifica della distanza dell’indirizzo (esecuzione del contratto); per la tessera punti (adesione volontaria); per inviarti aggiornamenti sugli ordini; per gli obblighi fiscali.' },
  { title: 'Offerte e promemoria (marketing)', body: 'Solo con il tuo consenso ti inviamo sconti, novità, notifiche promozionali e un promemoria se lasci dei prodotti nel carrello (al massimo uno ogni 7 giorni). Puoi revocare il consenso in ogni momento da Profilo → Offerte e promemoria, oppure dal link in fondo a ogni email.' },
  { title: 'A chi li comunichiamo', body: 'Solo ai fornitori che ci permettono di offrire il servizio: Supabase (database e accesso), SumUp (pagamenti), Resend (invio delle email), OpenStreetMap (ricerca delle coordinate dell’indirizzo di consegna), Google (se scegli l’accesso con Google), Cloudflare (hosting del sito) e i servizi di notifica di Apple, Google e del tuo browser.' },
  { title: 'Per quanto tempo', body: 'Finché hai un account. Se lo elimini, cancelliamo profilo, tessera punti e notifiche; gli ordini restano senza dati personali per il periodo richiesto dalla legge fiscale. Il carrello salvato per il promemoria viene cancellato se revochi il consenso.' },
  { title: 'I tuoi diritti', body: 'Puoi chiedere accesso, rettifica, cancellazione, limitazione, portabilità e opposizione scrivendo a cordulslodi@gmail.com. Puoi eliminare l’account in qualsiasi momento da Profilo → Elimina account. Hai diritto di reclamo al Garante per la protezione dei dati personali.' },
];

export default function PrivacyScreen() {
  return (
    <Screen>
      <Text style={{ fontSize: 24, fontWeight: '800', color: Colors.text, marginBottom: Spacing.sm }}>Informativa privacy</Text>
      <Muted>Ultimo aggiornamento: 20 dicembre 2026</Muted>
      {SECTIONS.map((s) => (
        <View key={s.title}>
          <Subtitle>{s.title}</Subtitle>
          <Text style={{ color: Colors.text, fontSize: 15, lineHeight: 22 }}>{s.body}</Text>
        </View>
      ))}
    </Screen>
  );
}
