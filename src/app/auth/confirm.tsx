import type { EmailOtpType } from '@supabase/supabase-js';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Loading, Muted, Screen } from '@/components/ui';
import { Logo } from '@/components/Logo';
import { Colors, Spacing } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

const TYPES: EmailOtpType[] = ['email', 'signup', 'recovery', 'invite', 'magiclink', 'email_change'];

// Destinazione dei link nelle email (conferma account, recupero password, cambio email).
// Il link contiene un token monouso: lo verifichiamo e apriamo la pagina giusta.
// Funziona anche aprendo l'email su un dispositivo diverso da quello della richiesta.
export default function ConfirmEmailLink() {
  const { token_hash, type } = useLocalSearchParams<{ token_hash?: string; type?: string }>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const t = TYPES.includes(type as EmailOtpType) ? (type as EmailOtpType) : null;
      if (!token_hash || !t) { setError('Il link non è completo.'); return; }
      const { error: err } = await supabase.auth.verifyOtp({ token_hash: String(token_hash), type: t });
      if (err) { setError('Il link è scaduto o è già stato usato.'); return; }
      router.replace(t === 'recovery' ? '/reset-password' : t === 'invite' ? '/reset-password?welcome=1' : '/');
    })();
  }, [token_hash, type]);

  if (!error) return <Loading />;
  return (
    <Screen style={{ paddingTop: 64 }}>
      <View style={{ alignItems: 'center', gap: Spacing.md }}>
        <Logo size={120} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, textAlign: 'center' }}>{error}</Text>
        <Muted style={{ textAlign: 'center' }}>I link nelle email valgono una sola volta e scadono dopo un po&apos;. Richiedine uno nuovo dalla pagina di accesso.</Muted>
        <Button title="Vai all'accesso" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch', marginTop: Spacing.md }} />
      </View>
    </Screen>
  );
}
