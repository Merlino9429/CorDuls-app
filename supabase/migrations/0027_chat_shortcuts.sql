-- Risposte rapide della chat admin (modificabili in Impostazioni). Solo gli admin le vedono.
create table if not exists public.chat_shortcuts (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 40),
  body text not null default '' check (char_length(body) <= 1000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.chat_shortcuts enable row level security;
drop policy if exists chat_shortcuts_admin on public.chat_shortcuts;
create policy chat_shortcuts_admin on public.chat_shortcuts for all using (public.is_admin()) with check (public.is_admin());

insert into public.chat_shortcuts (label, body, sort_order)
select * from (values
  ('👋 Saluto', 'Ciao! Sono Raffaella 😊 Come posso aiutarti?', 1),
  ('🎁 Sconto 10%', 'Ecco un regalo per te: usa il codice CORDULS10 al checkout e hai il 10% di sconto 🎁', 2),
  ('📸 Instagram', 'Seguici su Instagram per novità e gusti nuovi: ', 3),
  ('🎵 TikTok', 'Ci trovi anche su TikTok: ', 4),
  ('🛵 Ordina dall''app', 'Puoi ordinare direttamente da qui: scegli dal menu, aggiungi al carrello e vai al checkout. Consegna gratis sopra 30 € 🛵', 5),
  ('🙏 Grazie', 'Grazie a te! Buona dolcezza 🧇', 6)
) v(label, body, sort_order)
where not exists (select 1 from public.chat_shortcuts);
