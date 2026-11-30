import { Platform, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Button, Card, Muted } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { collabLink } from '@/lib/collab';
import { downloadCollabQrPng, openCollabPrint } from '@/lib/collabPrint';
import { shareText } from '@/lib/partners';

/** QR del locale Collab con i pulsanti per stampare locandina e cartoncini da tavolo. */
export function CollabQrCard({ name, code }: { name: string; code: string }) {
  const link = collabLink(code);
  const run = (fn: () => Promise<void>) => fn().catch((e) => showAlert('Errore', (e as Error).message));
  return (
    <Card>
      <View style={{ alignItems: 'center', paddingVertical: Spacing.sm }}>
        <View style={{ backgroundColor: '#fff', padding: Spacing.sm, borderRadius: 12, borderWidth: 2, borderColor: Colors.primary }}>
          <QRCode value={link} size={180} color={Colors.text} backgroundColor="#fff" ecl="H" />
        </View>
        <Text style={{ marginTop: Spacing.sm, fontSize: 18, fontWeight: '900', letterSpacing: 2, color: Colors.text }}>{code}</Text>
        <Muted style={{ textAlign: 'center' }} selectable>{link}</Muted>
        <Muted style={{ textAlign: 'center', marginTop: 4 }}>Chi inquadra il QR apre Cor Duls con il codice {code} già inserito al checkout.</Muted>
      </View>
      {Platform.OS === 'web' ? (
        <>
          <Button title="🖨️ Stampa locandina A4" onPress={() => run(() => openCollabPrint({ name, code }, 'poster'))} style={{ marginTop: Spacing.sm }} />
          <Button title="🖨️ Stampa cartoncini da tavolo (4 per A4)" variant="secondary" onPress={() => run(() => openCollabPrint({ name, code }, 'tables'))} style={{ marginTop: Spacing.sm }} />
          <Button title="Scarica solo il QR (PNG)" variant="ghost" onPress={() => run(() => downloadCollabQrPng({ name, code }))} style={{ marginTop: Spacing.xs }} />
        </>
      ) : null}
      <Button title="Copia / condividi link" variant="ghost" onPress={() => shareText(link)} />
    </Card>
  );
}
