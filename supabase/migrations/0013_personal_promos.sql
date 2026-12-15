-- Promozioni personali: riservate a un cliente (user_id) e/o usabili una sola volta (single_use)
alter table public.promotions
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists single_use boolean not null default false;
create index if not exists promotions_user_idx on public.promotions(user_id) where user_id is not null;

-- il cliente vede le promo pubbliche e quelle riservate a lui
drop policy if exists "promotions public read" on public.promotions;
create policy "promotions public read" on public.promotions
  for select using (
    public.is_admin() or (
      active
      and (show_in_app or user_id = auth.uid())
      and (user_id is null or user_id = auth.uid())
      and (starts_at is null or starts_at <= now())
      and (ends_at   is null or ends_at   >= now())
    )
  );
