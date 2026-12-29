-- Zona di consegna estesa, riservata (non visibile ai clienti): oltre il raggio normale
-- (o nei paesi elencati) si consegna solo con un ordine minimo più alto.
create table if not exists public.delivery_private (
  id int primary key default 1 check (id = 1),
  ext_km numeric,                 -- raggio esteso (km in linea d'aria)
  ext_min_order_cents int not null default 0,
  ext_places text[] not null default '{}'  -- paesi a cui vale sempre il minimo più alto
);
alter table public.delivery_private enable row level security;
drop policy if exists delivery_private_admin on public.delivery_private;
create policy delivery_private_admin on public.delivery_private for all using (public.is_admin()) with check (public.is_admin());
insert into public.delivery_private (id, ext_km, ext_min_order_cents, ext_places)
values (1, 14.5, 2000, array['Borghetto Lodigiano'])
on conflict (id) do update set ext_km = excluded.ext_km, ext_min_order_cents = excluded.ext_min_order_cents, ext_places = excluded.ext_places;
