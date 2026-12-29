// Mappa con la posizione del fattorino (OpenStreetMap, senza chiavi né librerie).
import { createElement, useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { Card, Muted } from '@/components/ui';

export type Tracking = { lat: number; lng: number; updated_at: string };

function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? `${s} secondi fa` : `${Math.round(s / 60)} min fa`;
}

export function LiveMap({ t }: { t: Tracking }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(id); }, []);
  const stale = now - Date.parse(t.updated_at) > 3 * 60_000;
  const d = 0.008;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${t.lng - d},${t.lat - d * 0.7},${t.lng + d},${t.lat + d * 0.7}&layer=mapnik&marker=${t.lat},${t.lng}`;
  const open = `https://www.openstreetmap.org/?mlat=${t.lat}&mlon=${t.lng}#map=16/${t.lat}/${t.lng}`;
  return (
    <Card style={{ padding: 0, overflow: 'hidden', marginTop: Spacing.md, borderColor: Colors.primary, borderWidth: 2 }}>
      <View style={{ padding: Spacing.md, paddingBottom: Spacing.sm }}>
        <Text style={{ fontWeight: '900', fontSize: 17, color: Colors.text }}>🛵 Il tuo ordine sta arrivando</Text>
        <Muted>{stale ? `Ultima posizione ${ago(t.updated_at, now)}` : `Posizione aggiornata ${ago(t.updated_at, now)}`}</Muted>
      </View>
      {Platform.OS === 'web'
        ? createElement('iframe', { key: `${t.lat},${t.lng}`, src, title: 'Posizione del fattorino', style: { width: '100%', height: 260, border: 0, display: 'block' }, loading: 'lazy' })
        : (
          <Pressable onPress={() => Linking.openURL(open)} style={{ padding: Spacing.md, backgroundColor: Colors.primarySoft, borderRadius: Radius.md, margin: Spacing.md }}>
            <Text style={{ color: Colors.primary, fontWeight: '800', textAlign: 'center' }}>📍 Apri la mappa</Text>
          </Pressable>
        )}
    </Card>
  );
}
