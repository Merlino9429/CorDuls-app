-- Raggio massimo di consegna: controllato solo all'invio dell'ordine.
alter table public.store_settings add column if not exists delivery_max_km numeric;
alter table public.store_settings add column if not exists store_lat double precision;
alter table public.store_settings add column if not exists store_lng double precision;
alter table public.orders add column if not exists delivery_distance_m integer;
update public.store_settings set delivery_max_km = 10 where id = 1;
