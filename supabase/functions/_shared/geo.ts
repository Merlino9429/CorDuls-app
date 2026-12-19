// Raggio massimo di consegna: distanza in linea d'aria tra negozio e indirizzo di consegna.
// Le coordinate dell'indirizzo le cerca il telefono del cliente (OpenStreetMap blocca le richieste
// dai server di Supabase); qui verifichiamo solo che siano numeri sensati e calcoliamo la distanza.
type Pt = { lat: number; lng: number };

export function distanceM(a: Pt, b: Pt) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function parsePoint(v: unknown): Pt | null {
  if (!v || typeof v !== 'object') return null;
  const { lat, lng } = v as Record<string, unknown>;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
