import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CartProvider } from '@/lib/cart';
import { AFTER_LOGIN_KEY } from '@/lib/track';
import { GuestBarProvider, useGuestBar } from '@/lib/guestBar';
import { PresencePing } from '@/lib/presence';
import { ChatWidget } from '@/components/ChatWidget';
import { Loading } from '@/components/ui';
import { handleNotificationTap, registerForPush } from '@/lib/push';
import '@/lib/installPrompt';
import '@/lib/collab';
import { refreshWebPush, registerServiceWorker } from '@/lib/webPush';

SplashScreen.preventAutoHideAsync().catch(() => {});

function PushBridge() {
  const { session, loading } = useAuth();
  const handledInitial = useRef(false);

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => {});
  }, [loading]);

  // web app: service worker per le notifiche del browser
  useEffect(() => {
    if (Platform.OS === 'web') registerServiceWorker();
  }, []);

  // registra il token push (app) o l'iscrizione alle notifiche web quando l'utente è loggato
  useEffect(() => {
    if (!session?.user.id) return;
    if (Platform.OS === 'web') refreshWebPush(session.user.id).catch(() => {});
    else registerForPush(session.user.id);
  }, [session?.user.id]);

  // apertura dell'app toccando una notifica (solo iOS/Android)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (!handledInitial.current) {
      handledInitial.current = true;
      const last = Notifications.getLastNotificationResponse();
      if (last) setTimeout(() => handleNotificationTap(last), 300);
    }
    const sub = Notifications.addNotificationResponseReceivedListener(handleNotificationTap);
    return () => sub.remove();
  }, []);

  return null;
}

/** Errore durante la visualizzazione: lo registriamo e mostriamo "Riprova" invece della pagina bianca. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => {
    const w = globalThis as unknown as { __reportError?: (m: string, s: string) => void };
    w.__reportError?.(`render: ${error.message}`, (error.stack ?? '').slice(0, 200));
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#FBF8F2' }}>
      <Text style={{ fontSize: 40 }}>🧇</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: '#2B1611', marginVertical: 8, textAlign: 'center' }}>Qualcosa è andato storto</Text>
      <Pressable onPress={() => { retry(); }} style={{ backgroundColor: '#A9458F', borderRadius: 999, paddingVertical: 14, paddingHorizontal: 28 }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Riprova</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <GuestBarProvider>
      <CartProvider>
        <PushBridge />
        <PresencePing />
        <StatusBar style="dark" />
        <RootNavigator />
        <ChatWidget />
      </CartProvider>
      </GuestBarProvider>
    </AuthProvider>
  );
}

// Tutti vedono menu, carrello e checkout (si può ordinare anche senza account);
// accesso e registrazione sono facoltativi. Ordini, tessera e admin richiedono l'accesso.
function RootNavigator() {
  const { session, loading } = useAuth();
  const { loading: barLoading } = useGuestBar();
  const signedIn = !!session;
  // dopo l'accesso dal checkout si torna al checkout
  useEffect(() => {
    if (!signedIn) return;
    AsyncStorage.getItem(AFTER_LOGIN_KEY).then((next) => {
      if (next !== 'checkout') return;
      AsyncStorage.removeItem(AFTER_LOGIN_KEY).catch(() => {});
      setTimeout(() => router.replace('/checkout'), 50);
    }).catch(() => {});
  }, [signedIn]);
  if (loading || barLoading) return <Loading />;
  return (
        <Stack
          screenOptions={{
            headerTintColor: Colors.primary,
            headerStyle: { backgroundColor: Colors.background },
            headerTitleStyle: { color: Colors.text, fontWeight: '700' },
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: Colors.background },
          }}>
          {/* menu, carrello e checkout sono aperti a tutti: l'account è facoltativo */}
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="product/[id]" options={{ title: '', presentation: 'modal' }} />
          <Stack.Screen name="combo/[id]" options={{ title: '', presentation: 'modal' }} />
          <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="order/[id]" options={{ title: 'Ordine' }} />
            <Stack.Screen name="admin" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="login" options={{ title: '' }} />
          </Stack.Protected>
          <Stack.Screen name="ordine-bar" options={{ title: 'Il tuo ordine', headerBackVisible: false }} />
          <Stack.Screen name="disiscriviti" options={{ title: 'Email' }} />
          <Stack.Screen name="privacy" options={{ title: 'Privacy' }} />
          <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
          <Stack.Screen name="auth/confirm" options={{ headerShown: false }} />
          <Stack.Screen name="reset-password" options={{ headerShown: false }} />
          <Stack.Screen name="ordine-rapido" options={{ title: 'Ordine' }} />
          <Stack.Screen name="ordina" options={{ headerShown: false }} />
        </Stack>
  );
}
