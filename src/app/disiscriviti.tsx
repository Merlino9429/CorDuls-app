import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Logo } from '@/components/Logo';
import { Button, Loading, Muted, Screen } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { callFunction } from '@/lib/api';

// Link in fondo alle email di offerte e promemoria: disiscrizione con un tocco, senza accesso.
export default function UnsubscribeScreen() {
  const { e, t } = useLocalSearchParams<{ e?: string; t?: string }>();
  const [state, setState] = useState<'loading' | 'done' | 'error'>(e && t ? 'loading' : 'error');
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!e || !t) return;
    callFunction<{ email: string }>('unsubscribe', { e, t })
      .then((r) => { setEmail(r.email); setState('done'); })
      .catch(() => setState('error'));
  }, [e, t]);

  if (state === 'loading') return <Loading />;
  return (
    <Screen style={{ paddingTop: 64 }}>
      <View style={{ alignItems: 'center', gap: Spacing.md }}>
        <Logo size={100} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, textAlign: 'center' }}>
          {state === 'done' ? 'Fatto, niente più offerte e promemoria' : 'Link non valido'}
        </Text>
        <Muted style={{ textAlign: 'center' }}>
          {state === 'done'
            ? `${email} non riceverà più email promozionali né promemoria del carrello. Le conferme dei tuoi ordini continueranno ad arrivare.`
            : 'Il link è incompleto o scaduto. Puoi disattivare offerte e promemoria anche da Profilo nell’app.'}
        </Muted>
        <Button title="Torna al menu" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
      </View>
    </Screen>
  );
}
