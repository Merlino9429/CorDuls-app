-- Gusti riservati ad alcuni prodotti (es. un gusto solo per il cornetto, anche se il gruppo è condiviso col waffle)
alter table public.modifier_options add column if not exists only_products uuid[];

-- Promo "il secondo a metà prezzo": regola in promotions.rule
--   { "product_id": "...", "option_names": ["Raffaello", ...] }
-- Se nel carrello c'è almeno 1 prodotto che rispetta la regola, il meno caro degli ALTRI articoli costa la metà (una volta per ordine).
alter table public.promotions add column if not exists rule jsonb;
alter table public.promotions drop constraint if exists promotions_discount_type_check;
alter table public.promotions add constraint promotions_discount_type_check check (discount_type in ('percent', 'fixed', 'none', 'second_half'));

create or replace function public.best_sellers(p_limit integer default 8)
returns table(product_id uuid, product_name text, option_id uuid, option_name text, image_url text, price_cents integer, sold integer)
language sql stable security definer set search_path to 'public' as $function$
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
    where p.available and mo.available and (mo.only_products is null or p.id = any(mo.only_products))
  )
  select c.product_id, c.product_name, c.option_id, c.option_name, c.image_url, c.price_cents, coalesce(s.n, 0)
  from combos c left join sold s on s.product_id = c.product_id and s.opt = c.option_name
  order by coalesce(s.n, 0) desc, c.os, c.ps
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$function$;

-- nuovo gusto solo per il cornetto ischitano
insert into public.modifier_options (group_id, name, description, price_cents, available, sort_order, only_products)
select '78bc0c36-bcb7-44fd-a19e-d9c4e626d727', 'Caramella Mou senza lattosio', 'Novità: crema alla caramella mou, senza lattosio', 0, true, 12,
       array['db25d7ca-eb83-4e21-9211-12c71348d9d0']::uuid[]
where not exists (select 1 from public.modifier_options where name = 'Caramella Mou senza lattosio');

insert into public.promotions (title, description, code, discount_type, discount_value, min_order_cents, active, show_in_app, sort_order, single_use, rule)
select 'Novità cornetto: il secondo a metà prezzo 🥐',
       'Prendi almeno un Cornetto Raffaello o Caramella Mou senza lattosio: il secondo, a scelta dal menu, lo paghi la metà.',
       null, 'second_half', 50, 0, true, true, -2, false,
       jsonb_build_object('product_id', 'db25d7ca-eb83-4e21-9211-12c71348d9d0', 'option_names', jsonb_build_array('Raffaello', 'Caramella Mou senza lattosio'))
where not exists (select 1 from public.promotions where discount_type = 'second_half');
