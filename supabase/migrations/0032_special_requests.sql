-- Richieste "Ordini speciali" dal menu: ordini fuori orario e dediche speciali.
-- Le scrive solo la funzione special-request (con controlli); le leggono e gestiscono gli admin.
create table if not exists public.special_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  phone text not null check (char_length(phone) between 6 and 25),
  kind text not null check (kind in ('fuori_orario','dedica')),
  user_id uuid references auth.users(id) on delete set null,
  status text not null default 'new' check (status in ('new','done')),
  created_at timestamptz not null default now()
);
create index if not exists special_requests_created on public.special_requests(created_at desc);
alter table public.special_requests enable row level security;
drop policy if exists special_requests_admin on public.special_requests;
create policy special_requests_admin on public.special_requests for all using (public.is_admin()) with check (public.is_admin());
do $$ begin
  alter publication supabase_realtime add table public.special_requests;
exception when duplicate_object then null; end $$;
