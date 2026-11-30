-- =====================================================================
-- Aggiunte ai prodotti (es. Creme, Panna, Snack) con il loro prezzo.
-- Un gruppo di aggiunte può essere collegato a più prodotti.
-- =====================================================================
create table public.modifier_groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  -- quante scelte sono obbligatorie / consentite nel gruppo (max null = senza limite)
  min_select  int  not null default 0 check (min_select >= 0),
  max_select  int  check (max_select is null or max_select >= 1),
  active      boolean not null default true,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

create table public.modifier_options (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.modifier_groups(id) on delete cascade,
  name         text not null,
  price_cents  int  not null default 0 check (price_cents >= 0),
  available    boolean not null default true,
  sort_order   int  not null default 0,
  created_at   timestamptz not null default now()
);
create index modifier_options_group_idx on public.modifier_options(group_id);

create table public.product_modifier_groups (
  product_id  uuid not null references public.products(id) on delete cascade,
  group_id    uuid not null references public.modifier_groups(id) on delete cascade,
  sort_order  int  not null default 0,
  primary key (product_id, group_id)
);

-- aggiunte scelte, salvate sulla riga d'ordine: [{ "group": "Snack", "name": "Snack", "price_cents": 100 }]
alter table public.order_items add column if not exists options jsonb;

alter table public.modifier_groups         enable row level security;
alter table public.modifier_options        enable row level security;
alter table public.product_modifier_groups enable row level security;

create policy "modifier_groups public read" on public.modifier_groups for select using (active or public.is_admin());
create policy "modifier_groups admin write" on public.modifier_groups for all using (public.is_admin()) with check (public.is_admin());
create policy "modifier_options public read" on public.modifier_options for select using (available or public.is_admin());
create policy "modifier_options admin write" on public.modifier_options for all using (public.is_admin()) with check (public.is_admin());
create policy "product_modifier_groups public read" on public.product_modifier_groups for select using (true);
create policy "product_modifier_groups admin write" on public.product_modifier_groups for all using (public.is_admin()) with check (public.is_admin());
