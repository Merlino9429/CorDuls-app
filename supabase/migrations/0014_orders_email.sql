-- Indirizzo che riceve l'email di ogni nuovo ordine (con il pulsante "In preparazione")
alter table public.store_settings add column if not exists orders_email text;
update public.store_settings set orders_email = 'cordulslodi@gmail.com' where id = 1;
