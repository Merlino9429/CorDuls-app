-- Annuncio dei nuovi ordini su Alexa (Voice Monkey). Il token è un secret delle funzioni (VOICEMONKEY_TOKEN).
alter table public.store_settings
  add column if not exists alexa_enabled boolean not null default false,
  add column if not exists alexa_device text;
