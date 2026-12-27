// Link diretto dalle email: /ordina?p=<prodotto>&o=<gusto>&code=<codice>[&then=product]
// then=product: dopo aver messo il prodotto nel carrello apre di nuovo il prodotto per scegliere il secondo.
// Mette il prodotto nel carrello, salva il codice sconto e apre il checkout.
// Senza prodotto (?code=... soltanto) salva il codice e apre il menu.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Loading } from '@/components/ui';
import { useCart, type CartOption } from '@/lib/cart';
import { savePromoCode } from '@/lib/promoLink';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/track';

export default function OrdinaLink() {
  const { p, o, code, then } = useLocalSearchParams<{ p?: string; o?: string; code?: string; then?: string }>();
  const { add, lines, ready } = useCart();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !ready) return;
    done.current = true;
    (async () => {
      await savePromoCode(code);
      track('menu_view', { from: 'link' }, true);
      if (!p) { router.replace('/'); return; }
      const { data: product } = await supabase.from('products').select('id,name,price_cents,image_url,available,bonus_every').eq('id', p).maybeSingle();
      if (!product?.available) { router.replace('/'); return; }
      const optionIds = (o ?? '').split(',').filter(Boolean);
      let options: CartOption[] = [];
      if (optionIds.length) {
        const { data: opts } = await supabase.from('modifier_options').select('id,name,price_cents,modifier_groups(name)').in('id', optionIds);
        options = ((opts ?? []) as unknown as { id: string; name: string; price_cents: number; modifier_groups: { name: string } | null }[])
          .map((x) => ({ id: x.id, name: x.name, price_cents: x.price_cents, group: x.modifier_groups?.name ?? '' }));
        // gusto non più disponibile: si sceglie dalla pagina del prodotto
        if (options.length !== optionIds.length) { router.replace(`/product/${product.id}`); return; }
      }
      const key = (line: { id: string; options?: CartOption[] }) => `${line.id}:${(line.options ?? []).map((x) => x.id).sort().join(',')}`;
      // se il cliente torna sullo stesso link non raddoppiamo il prodotto
      if (!lines.some((l) => key(l) === key({ id: product.id, options }))) {
        add({
          type: 'product', id: product.id, name: product.name, image_url: product.image_url,
          price_cents: product.price_cents + options.reduce((s, x) => s + x.price_cents, 0),
          options: options.length ? options : undefined, bonus_every: product.bonus_every ?? undefined,
        });
      }
      // promo "il secondo a metà": dopo il primo si sceglie subito il secondo gusto
      if (then === 'product') router.replace(`/product/${product.id}?second=1`);
      else router.replace('/checkout');
    })();
  }, [p, o, code, then, add, lines, ready]);

  return <Loading />;
}
