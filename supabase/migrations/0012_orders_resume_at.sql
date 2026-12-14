-- Pausa ordini fino a una data e ora: prima di allora l'app mostra l'avviso e il server rifiuta gli ordini.
alter table public.store_settings add column if not exists orders_resume_at timestamptz;
update public.store_settings set orders_resume_at = timestamp '2026-12-19 17:30' at time zone 'Europe/Rome' where id = 1;
