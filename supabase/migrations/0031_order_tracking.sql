-- Posizione in diretta del fattorino per gli ordini "in consegna".
-- La scrive il telefono di chi consegna (admin); la legge il cliente di quell'ordine.
-- Si cancella da sola quando l'ordine è consegnato o annullato.
create table if not exists public.order_tracking (
  order_id uuid primary key references public.orders(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  updated_at timestamptz not null default now()
);
alter table public.order_tracking enable row level security;
drop policy if exists order_tracking_admin on public.order_tracking;
create policy order_tracking_admin on public.order_tracking for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists order_tracking_owner on public.order_tracking;
create policy order_tracking_owner on public.order_tracking for select
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid() and o.status = 'out_for_delivery'));

create or replace function public.order_tracking_cleanup() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status <> 'out_for_delivery' then
    delete from public.order_tracking where order_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists order_tracking_cleanup on public.orders;
create trigger order_tracking_cleanup after update of status on public.orders for each row execute function public.order_tracking_cleanup();

do $$ begin
  alter publication supabase_realtime add table public.order_tracking;
exception when duplicate_object then null; end $$;
