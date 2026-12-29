-- huurradar: regio Utrecht (DAK Utrecht, Vesteda en MVGM rond Utrecht)
-- Uitvoeren in Supabase: SQL Editor → plak dit bestand → Run.
-- VB&T is een landelijke lijst en dekt Utrecht al.

insert into public.sources (id, name) values
  ('dak-utrecht', 'DAK Utrecht'),
  ('vesteda-utrecht', 'Vesteda Utrecht'),
  ('mvgm-utrecht', 'MVGM Utrecht')
on conflict (id) do nothing;
