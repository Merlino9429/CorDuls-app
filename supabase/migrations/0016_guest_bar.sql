-- Modalità bar: i clienti di un locale Collab ordinano dal QR senza registrarsi.
-- L'ordine viene consegnato gratis al locale e pagato con carta.
alter table public.partners add column if not exists guest_orders boolean not null default false;
alter table public.partners add column if not exists address text;

-- dati pubblici minimi del locale, solo se la modalità bar è attiva
create or replace function public.guest_partner(p_code text)
returns table (code text, name text, address text)
language sql stable security definer set search_path = public as $$
  select p.code, p.name, p.address from public.partners p
  where p.code = upper(trim(p_code)) and p.active and p.guest_orders and p.address is not null;
$$;
grant execute on function public.guest_partner(text) to anon, authenticated;

update public.partners set guest_orders = true, address = 'Corso Umberto 59, Lodi' where code = 'DRGAHE';
