-- Ordini dell'app: quando lo scontrino è stato battuto sul SumUp Terminal
alter table public.orders add column if not exists receipt_done_at timestamptz;
