-- Clienti online in tempo reale (dashboard admin).
-- Ogni visita aperta manda un segnale ogni ~25 s; chi non si fa sentire da 70 s non è più "online".
-- Si salvano solo: id casuale della visita, pagina, quantità e totale del carrello, account (se ha fatto l'accesso).
create table if not exists public.live_visitors (
  visit_id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  page text not null default '/',
  cart_count int not null default 0,
  cart_cents int not null default 0,
  bar_code text,
  device text,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists live_visitors_updated_idx on public.live_visitors(updated_at);
alter table public.live_visitors enable row level security;
drop policy if exists "live_visitors admin read" on public.live_visitors;
create policy "live_visitors admin read" on public.live_visitors for select using (public.is_admin());

create or replace function public.ping_presence(
  p_visit text, p_page text, p_cart_count int default 0, p_cart_cents int default 0,
  p_bar text default null, p_device text default null, p_leave boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_visit is null or length(p_visit) < 6 or length(p_visit) > 40 then return; end if;
  if p_leave then
    delete from live_visitors where visit_id = p_visit;
    return;
  end if;
  insert into live_visitors (visit_id, user_id, page, cart_count, cart_cents, bar_code, device)
  values (p_visit, auth.uid(), left(coalesce(p_page, '/'), 120),
          greatest(0, least(coalesce(p_cart_count, 0), 999)), greatest(0, least(coalesce(p_cart_cents, 0), 10000000)),
          left(p_bar, 30), left(p_device, 20))
  on conflict (visit_id) do update set
    user_id = coalesce(auth.uid(), live_visitors.user_id),
    page = excluded.page, cart_count = excluded.cart_count, cart_cents = excluded.cart_cents,
    bar_code = excluded.bar_code, device = excluded.device, updated_at = now();
  -- pulizia delle visite chiuse
  delete from live_visitors where updated_at < now() - interval '10 minutes';
end $$;
revoke all on function public.ping_presence(text, text, int, int, text, text, boolean) from public;
grant execute on function public.ping_presence(text, text, int, int, text, text, boolean) to anon, authenticated;
