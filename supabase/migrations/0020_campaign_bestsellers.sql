-- "I più ordinati" (home dell'app e email), anteprima dei codici sconto al checkout, invii delle campagne email.

-- Prodotto + gusto più ordinati (ordini completati); se sono pochi si completa con gli altri gusti disponibili.
create or replace function public.best_sellers(p_limit int default 8)
returns table (product_id uuid, product_name text, option_id uuid, option_name text, image_url text, price_cents int, sold int)
language sql stable security definer set search_path = public as $$
  with sold as (
    select i.product_id, i.options->0->>'name' as opt, sum(i.quantity)::int as n
    from order_items i join orders o on o.id = i.order_id
    where o.status = 'completed' and i.item_type = 'product' and i.product_id is not null
    group by 1, 2
  ),
  combos as (
    select p.id as product_id, p.name as product_name, mo.id as option_id, mo.name as option_name,
           p.image_url, p.price_cents + mo.price_cents as price_cents, p.sort_order as ps, mo.sort_order as os
    from products p
    join product_modifier_groups pmg on pmg.product_id = p.id
    join modifier_groups g on g.id = pmg.group_id and g.name ilike '%gusto%'
    join modifier_options mo on mo.group_id = g.id
    where p.available and mo.available
  )
  select c.product_id, c.product_name, c.option_id, c.option_name, c.image_url, c.price_cents, coalesce(s.n, 0)
  from combos c left join sold s on s.product_id = c.product_id and s.opt = c.option_name
  order by coalesce(s.n, 0) desc, c.os, c.ps
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;
grant execute on function public.best_sellers(int) to anon, authenticated;

-- Anteprima di un codice sconto pubblico (valido adesso) per mostrarlo nel riepilogo del checkout.
create or replace function public.check_promo_code(p_code text)
returns table (title text, discount_type text, discount_value int, min_order_cents int)
language sql stable security definer set search_path = public as $$
  select title, discount_type, discount_value, min_order_cents from promotions
  where code = upper(trim(p_code)) and active and user_id is null and discount_type <> 'none'
    and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
  limit 1;
$$;
grant execute on function public.check_promo_code(text) to anon, authenticated;

-- Registro degli invii delle campagne email (evita doppioni se l'invio viene ripetuto).
create table if not exists public.campaign_sends (
  campaign text not null,
  email text not null,
  sent_at timestamptz not null default now(),
  resend_id text,
  primary key (campaign, email)
);
alter table public.campaign_sends enable row level security;
drop policy if exists "campaign_sends admin read" on public.campaign_sends;
create policy "campaign_sends admin read" on public.campaign_sends for select using (public.is_admin());
