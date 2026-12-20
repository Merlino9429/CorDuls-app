-- Consenso marketing, ordini senza account, carrelli abbandonati (promemoria via email) e statistiche del percorso d'acquisto.

-- ---- consenso marketing (email promozionali, promemoria carrello, notifiche pubblicitarie) ----
alter table public.profiles add column if not exists marketing_consent boolean not null default false;
alter table public.profiles add column if not exists marketing_consent_at timestamptz;
alter table public.profiles add column if not exists marketing_consent_source text;

-- iscritti prima di questa modifica: consenso dato dal negozio (scelta del titolare), revocabile dal Profilo o dal link nelle email
update public.profiles
   set marketing_consent = true, marketing_consent_at = now(), marketing_consent_source = 'iscritti_prima_del_20_12_2026'
 where marketing_consent_source is null;

-- il cliente cambia il proprio consenso (Profilo)
create or replace function public.set_marketing_consent(p_consent boolean)
returns void language sql security definer set search_path = public as $$
  update public.profiles
     set marketing_consent = p_consent, marketing_consent_at = now(), marketing_consent_source = 'profilo'
   where id = auth.uid();
$$;
revoke all on function public.set_marketing_consent(boolean) from public, anon;
grant execute on function public.set_marketing_consent(boolean) to authenticated;

-- nuovi iscritti: consenso solo se spuntato nella registrazione
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  bonus int;
  consent boolean := coalesce((new.raw_user_meta_data ->> 'marketing_consent')::boolean, false);
begin
  insert into public.profiles (id, email, full_name, phone, marketing_consent, marketing_consent_at, marketing_consent_source)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'phone',
    consent,
    case when consent then now() end,
    case when consent then 'registrazione' end
  );
  select case when loyalty_enabled then loyalty_welcome_points else 0 end into bonus
  from public.store_settings where id = 1;
  if coalesce(bonus, 0) > 0 then
    insert into public.loyalty_transactions (user_id, points, reason, note)
    values (new.id, bonus, 'welcome', 'Bonus di benvenuto');
  end if;
  return new;
end;
$$;

-- ---- clienti senza account (ordini come ospite) ----
alter table public.orders add column if not exists guest_email text;

create table if not exists public.guest_contacts (
  email             text primary key,
  name              text,
  marketing_consent boolean not null default false,
  consent_at        timestamptz,
  unsubscribed_at   timestamptz,
  created_at        timestamptz not null default now()
);
alter table public.guest_contacts enable row level security;
create policy "guest_contacts admin read" on public.guest_contacts for select using (public.is_admin());

-- ---- carrelli abbandonati: salvati al checkout solo con il consenso, un promemoria dopo 1 ora ----
create table if not exists public.abandoned_carts (
  email          text primary key,
  user_id        uuid references auth.users(id) on delete cascade,
  name           text,
  items          jsonb not null default '[]',
  subtotal_cents integer not null default 0,
  updated_at     timestamptz not null default now(),
  reminded_at    timestamptz,
  converted_at   timestamptz,
  created_at     timestamptz not null default now()
);
alter table public.abandoned_carts enable row level security;
create policy "abandoned_carts admin read" on public.abandoned_carts for select using (public.is_admin());

-- ---- statistiche anonime del percorso d'acquisto ----
create table if not exists public.app_events (
  id         bigserial primary key,
  event      text not null,
  session_id text,
  user_id    uuid default auth.uid(),
  props      jsonb,
  created_at timestamptz not null default now()
);
create index if not exists app_events_created_idx on public.app_events(created_at);
alter table public.app_events enable row level security;
create policy "app_events insert" on public.app_events for insert to anon, authenticated with check (
  event in ('menu_view','product_view','add_to_cart','cart_view','checkout_view','checkout_error','order_submit','order_created','order_failed','login_prompt')
  and (session_id is null or length(session_id) <= 40)
  and (props is null or octet_length(props::text) <= 1000)
  and (user_id is null or user_id = auth.uid())
);
create policy "app_events admin read" on public.app_events for select using (public.is_admin());
grant insert on public.app_events to anon, authenticated;
grant usage on sequence public.app_events_id_seq to anon, authenticated;

-- ---- promemoria automatici ogni 15 minuti ----
create extension if not exists pg_cron;
create extension if not exists pg_net;
