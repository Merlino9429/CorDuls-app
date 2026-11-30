-- =====================================================================
-- Programma "Collab" per i locali partner.
-- Ogni locale ha un codice univoco e un account dedicato. Gli ordini fatti
-- con il codice del locale gli fanno maturare una commissione (default 10%)
-- sul totale dei prodotti (esclusa la consegna), liquidata a fine mese.
-- =====================================================================
create table public.partners (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  code             text not null unique check (code ~ '^[A-Z0-9-]{3,20}$'),
  commission_rate  numeric(5,2) not null default 10 check (commission_rate >= 0 and commission_rate <= 100),
  -- account del locale: si collega da solo quando quell'email si registra
  email            text,
  user_id          uuid unique references auth.users(id) on delete set null,
  address          text,
  phone            text,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

alter table public.orders
  add column if not exists partner_id uuid references public.partners(id) on delete set null,
  add column if not exists partner_code text,
  add column if not exists partner_rate numeric(5,2),
  add column if not exists partner_commission_cents int not null default 0;
create index if not exists orders_partner_idx on public.orders(partner_id, created_at);

-- liquidazioni mensili ai locali
create table public.partner_payouts (
  id            uuid primary key default gen_random_uuid(),
  partner_id    uuid not null references public.partners(id) on delete cascade,
  month         date not null,           -- primo giorno del mese
  amount_cents  int  not null check (amount_cents >= 0),
  note          text,
  paid_at       timestamptz not null default now(),
  created_by    uuid references auth.users(id) on delete set null,
  unique (partner_id, month)
);

alter table public.partners        enable row level security;
alter table public.partner_payouts enable row level security;
create policy "partners own or admin" on public.partners for select using (user_id = auth.uid() or public.is_admin());
create policy "partners admin write" on public.partners for all using (public.is_admin()) with check (public.is_admin());
create policy "payouts own or admin" on public.partner_payouts for select using (
  public.is_admin() or exists (select 1 from public.partners p where p.id = partner_id and p.user_id = auth.uid()));
create policy "payouts admin write" on public.partner_payouts for all using (public.is_admin()) with check (public.is_admin());

-- collega l'account del locale quando quell'email si registra
create or replace function public.link_partner_account()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null then
    update public.partners set user_id = new.id
    where user_id is null and email is not null and lower(email) = lower(new.email);
  end if;
  return new;
end;
$$;
create trigger on_profile_link_partner after insert on public.profiles
  for each row execute function public.link_partner_account();

-- dashboard del locale: solo dati aggregati e ordini senza dati personali dei clienti
create or replace function public.partner_dashboard()
returns json language sql stable security definer set search_path = public as $$
  with p as (select * from public.partners where user_id = auth.uid() limit 1),
  o as (
    select ord.*, date_trunc('month', ord.created_at at time zone 'Europe/Rome')::date as month
    from public.orders ord join p on ord.partner_id = p.id
  ),
  m as (
    select month,
      count(*) filter (where status = 'completed') as completed_orders,
      count(*) filter (where status in ('received', 'preparing', 'ready', 'out_for_delivery')) as open_orders,
      coalesce(sum(total_cents - delivery_fee_cents) filter (where status = 'completed'), 0) as net_cents,
      coalesce(sum(partner_commission_cents) filter (where status = 'completed'), 0) as commission_cents
    from o group by month
  )
  select case when not exists (select 1 from p) then null else json_build_object(
    'partner', (select json_build_object('name', name, 'code', code, 'rate', commission_rate, 'active', active) from p),
    'months', (select coalesce(json_agg(json_build_object(
        'month', m.month, 'completed_orders', m.completed_orders, 'open_orders', m.open_orders,
        'net_cents', m.net_cents, 'commission_cents', m.commission_cents,
        'paid_at', pp.paid_at, 'paid_cents', pp.amount_cents) order by m.month desc), '[]'::json)
      from m left join public.partner_payouts pp on pp.partner_id = (select id from p) and pp.month = m.month),
    'recent', (select coalesce(json_agg(r order by r.created_at desc), '[]'::json) from (
      select number, created_at, status, total_cents - delivery_fee_cents as net_cents, partner_commission_cents
      from o order by created_at desc limit 50) r)
  ) end;
$$;
revoke execute on function public.partner_dashboard() from public, anon;
grant execute on function public.partner_dashboard() to authenticated;
