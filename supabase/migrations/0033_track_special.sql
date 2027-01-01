-- eventi della sezione "Ordini speciali"
drop policy if exists "app_events insert" on public.app_events;
create policy "app_events insert" on public.app_events for insert with check (
  event = any (array['menu_view','product_view','add_to_cart','cart_view','checkout_view','checkout_error','order_submit','order_created','order_failed','login_prompt','js_error','chat_auto_open','chat_open','chat_send','special_view','special_request'])
  and (session_id is null or length(session_id) <= 40)
  and (props is null or octet_length(props::text) <= 1000)
  and (user_id is null or user_id = auth.uid())
);
