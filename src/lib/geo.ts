// Coordinate di un indirizzo da OpenStreetMap (Nominatim), cercate dal browser del cliente
// solo all'invio dell'ordine, per controllare il raggio massimo di consegna.
type Pt = { lat: number; lng: number };

async function search(url: string): Promise<Pt | null | undefined> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(url, { headers: { 'Accept-Language': 'it' }, signal: ctrl.signal });
    if (!r.ok) return undefined; // servizio non disponibile
    const j = await r.json();
    return Array.isArray(j) && j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
  } catch { return undefined; } finally { clearTimeout(t); }
}

/**
 * 1) cerca entro il raggio di consegna (così "Via Roma 5" senza città trova quella vicina);
 * 2) poi in tutta Italia; 3) se la via non c'è sulla mappa, usa almeno il comune (testo dopo la prima virgola).
 * Restituisce null se non trova nulla o se il servizio non risponde: l'ordine allora non viene bloccato.
 */
export async function geocodeAddress(q: string, near?: Pt | null, radiusKm = 10): Promise<Pt | null> {
  const url = (text: string) => `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&q=${encodeURIComponent(text.trim())}`;
  if (near) {
    const dLat = radiusKm / 111, dLng = radiusKm / (111 * Math.cos((near.lat * Math.PI) / 180));
    const local = await search(`${url(q)}&bounded=1&viewbox=${near.lng - dLng},${near.lat + dLat},${near.lng + dLng},${near.lat - dLat}`);
    if (local) return local;
    if (local === undefined) return null;
  }
  const full = await search(url(q));
  if (full !== null) return full ?? null;
  const city = q.split(',').slice(1).join(',').trim();
  return city ? (await search(url(city))) ?? null : null;
}
