-- =====================================================================
-- Combo "a scelta": il cliente sceglie un prodotto per ogni scelta
-- (es. Dolce: Bubble Waffle o Cornetto + Bevanda calda), con regole
-- sulle aggiunte valide solo dentro la combo (incluse / a pagamento / non disponibili).
-- =====================================================================
create table public.combo_slots (
  id          uuid primary key default gen_random_uuid(),
  combo_id    uuid not null references public.combos(id) on delete cascade,
  name        text not null,
  sort_order  int  not null default 0
);
create index combo_slots_combo_idx on public.combo_slots(combo_id);

create table public.combo_slot_products (
  slot_id     uuid not null references public.combo_slots(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  sort_order  int  not null default 0,
  primary key (slot_id, product_id)
);

create table public.combo_slot_modifier_rules (
  slot_id     uuid not null references public.combo_slots(id) on delete cascade,
  group_id    uuid not null references public.modifier_groups(id) on delete cascade,
  -- included = gratis nella combo (fino a max_select) · paid = prezzo normale · hidden = non disponibile
  mode        text not null check (mode in ('included', 'paid', 'hidden')),
  max_select  int  check (max_select is null or max_select >= 1),
  primary key (slot_id, group_id)
);

alter table public.combo_slots               enable row level security;
alter table public.combo_slot_products       enable row level security;
alter table public.combo_slot_modifier_rules enable row level security;
create policy "combo_slots public read" on public.combo_slots for select using (true);
create policy "combo_slots admin write" on public.combo_slots for all using (public.is_admin()) with check (public.is_admin());
create policy "combo_slot_products public read" on public.combo_slot_products for select using (true);
create policy "combo_slot_products admin write" on public.combo_slot_products for all using (public.is_admin()) with check (public.is_admin());
create policy "combo_slot_rules public read" on public.combo_slot_modifier_rules for select using (true);
create policy "combo_slot_rules admin write" on public.combo_slot_modifier_rules for all using (public.is_admin()) with check (public.is_admin());
