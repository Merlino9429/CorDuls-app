import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AFTER_LOGIN_KEY } from '@/lib/track';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Field, Muted, Screen, Segmented, ToggleRow } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { isGoogleSignInEnabled, signInWithGoogle } from '@/lib/googleAuth';
import { supabase } from '@/lib/supabase';
import { showAlert } from '@/lib/alert';
import { Logo } from '@/components/Logo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  // consenso a offerte e promemoria: sempre spento finché il cliente non lo attiva
  const [marketing, setMarketing] = useState(false);
  const { next } = useLocalSearchParams<{ next?: string }>();
  // aperto dal checkout: dopo l'accesso si torna lì
  useEffect(() => {
    if (next === 'checkout') AsyncStorage.setItem(AFTER_LOGIN_KEY, 'checkout').catch(() => {});
  }, [next]);

  const submit = async () => {
    if (!email.trim() || password.length < 6) {
      showAlert('Attenzione', 'Inserisci email e una password di almeno 6 caratteri.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        // entrato: il router mostra da solo il menu
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: fullName.trim(), phone: phone.trim(), marketing_consent: marketing } },
        });
        if (error) throw error;
        if (!data.session) {
          showAlert('Controlla la tua email', 'Ti abbiamo inviato un link per confermare l\'account. Poi torna qui e accedi.');
          setMode('login');
        }
      }
    } catch (e) {
      const msg = (e as Error).message;
      showAlert('Errore', msg.includes('Invalid login') ? 'Email o password errati.' : msg);
    } finally {
      setLoading(false);
    }
  };

  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  useEffect(() => { isGoogleSignInEnabled().then(setGoogleEnabled); }, []);
  const google = async () => {
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      showAlert('Accesso con Google non riuscito', (e as Error).message);
    } finally {
      setGoogleLoading(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) { showAlert('Inserisci la tua email'); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    showAlert(
      error ? 'Errore' : 'Email inviata',
      error ? error.message : 'Ti abbiamo inviato un\'email con il link per scegliere una nuova password. Controlla anche lo spam.',
    );
  };

  return (
    <Screen style={{ paddingTop: insets.top + Spacing.lg }}>
      <View style={{ alignItems: 'center', marginTop: Spacing.xl, marginBottom: Spacing.lg }}>
        <Logo size={170} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, marginTop: Spacing.md }}>Benvenuto da Cor Duls</Text>
        <Muted style={{ textAlign: 'center', marginTop: 4 }}>Accedi o registrati per ordinare, ricevere le promozioni e accumulare punti con la tessera.</Muted>
      </View>
      {googleEnabled ? (
        <>
      <Pressable
        accessibilityRole="button"
        onPress={google}
        disabled={googleLoading}
        style={({ pressed }) => [{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
          borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card, borderRadius: 999,
          minHeight: 50, opacity: pressed || googleLoading ? 0.7 : 1,
        }]}>
        <Ionicons name="logo-google" size={20} color="#4285F4" />
        <Text style={{ fontSize: 16, fontWeight: '700', color: Colors.text }}>{googleLoading ? 'Attendere…' : 'Continua con Google'}</Text>
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginVertical: Spacing.lg }}>
        <View style={{ flex: 1, height: 1, backgroundColor: Colors.border }} />
        <Muted>oppure con email</Muted>
        <View style={{ flex: 1, height: 1, backgroundColor: Colors.border }} />
      </View>
        </>
      ) : null}
      <Segmented
        value={mode}
        onChange={setMode}
        options={[{ value: 'login', label: 'Accedi' }, { value: 'register', label: 'Registrati' }]}
      />
      {mode === 'register' ? (
        <>
          <Field label="Nome e cognome" value={fullName} onChangeText={setFullName} autoComplete="name" />
          <Field label="Telefono" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
        </>
      ) : null}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
      {mode === 'register' ? (
        <ToggleRow
          label="Offerte e promemoria"
          hint="Voglio ricevere sconti, novità e promemoria via email e notifiche. Puoi disattivarlo quando vuoi dal Profilo."
          value={marketing}
          onChange={setMarketing}
        />
      ) : null}
      <Button title={mode === 'login' ? 'Accedi' : 'Crea account'} onPress={submit} loading={loading} />
      {mode === 'login' ? <Button title="Password dimenticata?" variant="ghost" onPress={reset} style={{ marginTop: Spacing.sm }} /> : (
        <Muted style={{ textAlign: 'center', marginTop: Spacing.md }}>
          Registrandoti dichiari di aver letto l&apos;<Text style={{ color: Colors.primary, fontWeight: '700' }} onPress={() => router.push('/privacy')}>informativa privacy</Text>.
        </Muted>
      )}
    </Screen>
  );
}
