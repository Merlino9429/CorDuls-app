-- Chat in app: il cliente scrive, l'assistente automatico risponde; se serve passa la conversazione al negozio.
-- I clienti (anche ospiti) passano solo dalla funzione "chat" con un token segreto; gli admin leggono e scrivono qui.
create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  token uuid not null default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  visit_id text,
  name text,
  page text,
  status text not null default 'bot' check (status in ('bot', 'human', 'closed')),
  handoff_reason text,
  admin_unread int not null default 0,
  user_messages int not null default 0,
  last_message text,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists chat_conversations_last on public.chat_conversations (last_message_at desc);

create table if not exists public.chat_messages (
  id bigserial primary key,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender text not null check (sender in ('user', 'bot', 'admin')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_conv on public.chat_messages (conversation_id, id);

alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;
drop policy if exists chat_conv_admin on public.chat_conversations;
create policy chat_conv_admin on public.chat_conversations for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists chat_msg_admin on public.chat_messages;
create policy chat_msg_admin on public.chat_messages for all using (public.is_admin()) with check (public.is_admin() and sender = 'admin');

-- quando l'admin risponde: la conversazione passa a lui e risulta letta
create or replace function public.chat_after_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update chat_conversations set
    last_message = left(new.body, 140), last_message_at = new.created_at,
    status = case when new.sender = 'admin' and status <> 'closed' then 'human' else status end,
    admin_unread = case when new.sender = 'admin' then 0 when new.sender = 'user' then admin_unread + 1 else admin_unread end,
    user_messages = user_messages + (new.sender = 'user')::int
  where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists chat_after_message on public.chat_messages;
create trigger chat_after_message after insert on public.chat_messages for each row execute function public.chat_after_message();

alter table public.store_settings add column if not exists chat_enabled boolean not null default true;

do $$ begin
  alter publication supabase_realtime add table public.chat_conversations, public.chat_messages;
exception when others then null; end $$;

-- eventi della chat per misurare se aiuta a ordinare
drop policy if exists "app_events insert" on public.app_events;
create policy "app_events insert" on public.app_events for insert to anon, authenticated with check (
  event = any (array['menu_view','product_view','add_to_cart','cart_view','checkout_view','checkout_error','order_submit','order_created','order_failed','login_prompt','js_error','chat_auto_open','chat_open','chat_send'])
  and (session_id is null or length(session_id) <= 40)
  and (props is null or octet_length(props::text) <= 1000)
  and (user_id is null or user_id = auth.uid())
);
