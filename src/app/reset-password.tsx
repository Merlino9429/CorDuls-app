import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Field, Muted, Screen } from '@/components/ui';
import { Logo } from '@/components/Logo';
import { Colors, Spacing } from '@/constants/theme';
import { showAlert } from '@/lib/alert';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

// Si apre dal link "Reimposta password" dell'email (dopo /auth/confirm).
export default function ResetPassword() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saving, setSaving] = useState(false);

  if (!session) {
    return (
      <Screen style={{ paddingTop: insets.top + 64 }}>
        <View style={{ alignItems: 'center', gap: Spacing.md }}>
          <Logo size={120} />
          <Text style={{ fontSize: 20, fontWeight: '800', color: Colors.text, textAlign: 'center' }}>Apri il link dall&apos;email</Text>
          <Muted style={{ textAlign: 'center' }}>Per scegliere una nuova password usa il link &quot;Reimposta password&quot; che ti abbiamo inviato. Se è scaduto, richiedine uno nuovo.</Muted>
          <Button title="Vai all'accesso" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch', marginTop: Spacing.md }} />
        </View>
      </Screen>
    );
  }

  const save = async () => {
    if (password.length < 6) { showAlert('Attenzione', 'La password deve avere almeno 6 caratteri.'); return; }
    if (password !== repeat) { showAlert('Attenzione', 'Le due password non coincidono.'); return; }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      showAlert('Password non cambiata', error.message.includes('different') ? 'Scegli una password diversa da quella precedente.' : error.message);
      return;
    }
    showAlert('Password aggiornata', 'Da ora puoi accedere con la nuova password.', [{ text: 'Vai al menu', onPress: () => router.replace('/') }]);
  };

  return (
    <Screen style={{ paddingTop: insets.top + Spacing.xl }}>
      <View style={{ alignItems: 'center', marginBottom: Spacing.lg }}>
        <Logo size={120} />
        <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.text, marginTop: Spacing.md }}>Scegli una nuova password</Text>
        <Muted style={{ textAlign: 'center', marginTop: 4 }}>{session.user.email}</Muted>
      </View>
      <Field label="Nuova password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <Field label="Ripeti la nuova password" value={repeat} onChangeText={setRepeat} secureTextEntry autoComplete="new-password" onSubmitEditing={save} />
      <Button title="Salva la nuova password" onPress={save} loading={saving} />
    </Screen>
  );
}
