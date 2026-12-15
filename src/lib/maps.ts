// Link universale di Google Maps con le indicazioni verso un indirizzo:
// sul telefono apre l'app Maps (o il browser) con il navigatore già impostato.
// ⚠️ Stessa funzione in supabase/functions/_shared/orderEmail.ts
export const navigationUrl = (address: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address.trim())}&travelmode=driving`;
