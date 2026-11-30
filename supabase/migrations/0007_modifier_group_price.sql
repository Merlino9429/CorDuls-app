-- Prezzo fisso di un gruppo di aggiunte: si paga una volta se il cliente sceglie almeno un'opzione
-- (es. Creme: 1,50 € per 1 o 2 creme). Si somma agli eventuali prezzi delle singole opzioni.
alter table public.modifier_groups add column if not exists price_cents int not null default 0 check (price_cents >= 0);
