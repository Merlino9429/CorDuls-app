-- Orari strutturati: l'app apre e chiude gli ordini da sola e accetta preordini fino a N giorni.
alter table public.store_settings
  add column if not exists hours jsonb,               -- { weekly: {"0".."6": [["19:00","02:00"]]}, special: [{date, ranges}] }
  add column if not exists preorder_days int not null default 5;
