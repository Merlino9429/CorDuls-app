-- Etichetta mostrata sul prodotto nel menu e nella sua pagina (es. "Limited edition").
alter table public.products add column if not exists badge text check (badge is null or length(badge) <= 30);
