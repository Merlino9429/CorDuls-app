-- Magazzino a pezzi, omaggio "ogni N, 1 in regalo" e galleria di foto per prodotto.
alter table public.products
  add column if not exists stock int,          -- null = illimitato; scende a ogni ordine (omaggi compresi)
  add column if not exists bonus_every int,    -- es. 5: ogni 5 pezzi pagati, 1 in omaggio
  add column if not exists gallery jsonb;      -- [{url, caption, option_id}]
alter table public.orders add column if not exists stock_reserved boolean not null default false;

-- Scala i pezzi di un ordine appena creato. Se un prodotto non basta, errore e nessuna modifica.
create or replace function public.reserve_order_stock(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; left_qty int;
begin
  for r in
    select i.product_id, p.name, sum(i.quantity)::int as q
    from order_items i join products p on p.id = i.product_id
    where i.order_id = p_order and p.stock is not null
    group by i.product_id, p.name
  loop
    update products set stock = stock - r.q, available = case when stock - r.q <= 0 then false else available end
      where id = r.product_id and stock >= r.q;
    if not found then
      select stock into left_qty from products where id = r.product_id;
      raise exception 'STOCK|%|%', r.name, coalesce(left_qty, 0);
    end if;
  end loop;
  update orders set stock_reserved = true where id = p_order;
end $$;
revoke all on function public.reserve_order_stock(uuid) from public, anon, authenticated;

-- Restituisce i pezzi quando l'ordine è annullato o il pagamento fallisce (o resta in sospeso troppo a lungo).
create or replace function public.give_back_stock(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select i.product_id, sum(i.quantity)::int as q
    from order_items i join products p on p.id = i.product_id
    where i.order_id = p_order and p.stock is not null
    group by i.product_id
  loop
    update products set available = case when stock <= 0 then true else available end, stock = stock + r.q
      where id = r.product_id;
  end loop;
end $$;
revoke all on function public.give_back_stock(uuid) from public, anon, authenticated;

create or replace function public.orders_stock_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  -- annullato / pagamento fallito: i pezzi tornano disponibili
  if new.stock_reserved and new.status in ('cancelled', 'payment_failed') and old.status is distinct from new.status then
    perform give_back_stock(new.id);
    new.stock_reserved := false;
  end if;
  -- pagato dopo che la prenotazione era scaduta: i pezzi si scalano di nuovo
  if new.paid and not old.paid and not new.stock_reserved and new.status not in ('cancelled', 'payment_failed') then
    for r in
      select i.product_id, sum(i.quantity)::int as q
      from order_items i join products p on p.id = i.product_id
      where i.order_id = new.id and p.stock is not null group by i.product_id
    loop
      update products set stock = greatest(stock - r.q, 0), available = case when stock - r.q <= 0 then false else available end
        where id = r.product_id;
      new.stock_reserved := true;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists orders_stock on public.orders;
create trigger orders_stock before update of status, paid on public.orders
  for each row execute function public.orders_stock_trigger();

-- Pagamenti con carta abbandonati: dopo 40 minuti i pezzi tornano disponibili.
create or replace function public.release_stale_stock() returns int
language plpgsql security definer set search_path = public as $$
declare o record; n int := 0;
begin
  for o in select id from orders where status = 'pending_payment' and stock_reserved and created_at < now() - interval '40 minutes' for update skip locked loop
    perform give_back_stock(o.id);
    update orders set stock_reserved = false where id = o.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.release_stale_stock() from public, anon, authenticated;
select cron.schedule('release-stale-stock', '*/10 * * * *', 'select public.release_stale_stock()')
  where not exists (select 1 from cron.job where jobname = 'release-stale-stock');
