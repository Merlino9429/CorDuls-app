-- Promo "consegna gratis": si somma agli altri sconti (azzera solo la consegna)
alter table public.promotions add column if not exists free_delivery boolean not null default false;
alter table public.orders add column if not exists free_delivery_promo_id uuid references public.promotions(id) on delete set null;
