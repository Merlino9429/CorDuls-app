-- Menu a gusti: ogni opzione può avere una descrizione (es. gli ingredienti del gusto)
alter table public.modifier_options add column if not exists description text;
