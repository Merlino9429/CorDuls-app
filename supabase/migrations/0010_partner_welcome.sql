-- Email di benvenuto ai locali Collab: data dell'ultimo invio
alter table public.partners add column if not exists welcome_sent_at timestamptz;
