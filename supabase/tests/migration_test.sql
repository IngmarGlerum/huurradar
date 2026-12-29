-- Test van schema, matching, ingest en notificatie-claim. Faalt met een exception bij een fout.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.com');

-- Gebruiker A: Amsterdam, max €1.200, min 50 m². Gebruiker B: alles, geen jongerencontract.
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into search_profiles (cities, max_rent, min_area) values ('{Amsterdam}', 1200, 50);
insert into notification_settings (whatsapp_phone, callmebot_apikey) values ('+31600000001', 'key-a');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into search_profiles (exclude_contract_types) values ('{Jongerencontract}');
reset role;

-- DAK heeft al eerder gedraaid (anders telt dit als eerste ronde, zonder meldingen).
update sources set last_success_at = now() - interval '1 hour' where id = 'dak';

-- Eerste ingest: drie woningen.
select ingest_listings('dak', '[
  {"external_id":"1","url":"u1","city":"Amsterdam","rent_net":1100,"area_m2":60,"contract_type":"Onbepaalde tijd contract","deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"2","url":"u2","city":"Zaandam","rent_net":800,"area_m2":70,"contract_type":"Jongerencontract","deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"3","url":"u3","city":"Amsterdam","rent_net":1500,"area_m2":80,"deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"P1","url":"up","city":"Amsterdam","rent_net":150,"unit_kind":"Parkeergelegenheid","deadline_at":"2999-01-01T00:00:00Z"}
]'::jsonb, 'fp1', true, now()) as eerste;

do $$ begin
  assert (select count(*) from listings) = 4, 'drie woningen en een parkeerplaats';
  assert (select count(*) from matches m join listings l on l.id = m.listing_id where l.unit_kind = 'Parkeergelegenheid') = 0, 'parkeerplaats matcht nooit';
  assert (select count(*) from matches m join auth.users u on u.id = m.user_id where u.email = 'a@example.com') = 1, 'A matcht alleen woning 1';
  assert (select count(*) from matches m join auth.users u on u.id = m.user_id where u.email = 'b@example.com') = 2, 'B matcht 1 en 3 (2 is jongerencontract)';
end $$;

-- Claim: alleen A heeft WhatsApp-instellingen.
select match_id, whatsapp_phone, listing ->> 'external_id' as woning from claim_notifications(10);
do $$ begin
  assert (select count(*) from matches where notified_at is not null) = 1, 'een melding geclaimd';
  assert (select count(*) from claim_notifications(10)) = 0, 'niets dubbel geclaimd';
end $$;

-- Release zet de melding terug.
select release_notification(array(select id from matches where notified_at is not null), 'test');
do $$ begin assert (select count(*) from claim_notifications(10)) = 1, 'na release opnieuw claimbaar'; end $$;

-- Tweede ingest: woning 3 weg, woning 1 duurder. Na één keer missen nog actief.
select ingest_listings('dak', '[
  {"external_id":"1","url":"u1","city":"Amsterdam","rent_net":1150,"area_m2":60,"deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"2","url":"u2","city":"Zaandam","rent_net":800,"area_m2":70,"contract_type":"Jongerencontract","deadline_at":"2999-01-01T00:00:00Z"}
]'::jsonb, 'fp2', true, now()) as tweede;
do $$ begin
  assert (select status from listings where external_id = '3') = 'active', 'na 1x missen nog actief';
  assert (select count(*) from listing_events where kind = 'changed') = 1, 'prijswijziging gelogd';
end $$;

-- Derde ingest: woning 3 nog steeds weg → offline. Woning 2 met verlopen termijn → closed.
select ingest_listings('dak', '[
  {"external_id":"1","url":"u1","city":"Amsterdam","rent_net":1150,"area_m2":60,"deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"2","url":"u2","city":"Zaandam","rent_net":800,"area_m2":70,"contract_type":"Jongerencontract","deadline_at":"2000-01-01T00:00:00Z"}
]'::jsonb, 'fp3', true, now()) as derde;
do $$ begin
  assert (select status from listings where external_id = '3') = 'offline', 'na 2x missen offline';
  assert (select status from listings where external_id = '2') = 'closed', 'termijn verlopen';
end $$;

-- Nieuw profiel: matcht bestaand aanbod, maar telt als al gemeld.
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into search_profiles (name) values ('alles');
reset role;
do $$ begin
  assert (select count(*) from matches m join search_profiles p on p.id = m.profile_id
          where p.name = 'alles' and m.notified_at is null) = 0, 'backfill niet melden';
end $$;

-- RLS: A ziet alleen eigen matches en mag alleen user_status wijzigen.
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (select count(*) from matches where user_id <> auth.uid()) = 0, 'geen matches van anderen';
  assert (select count(*) from notification_settings) = 1, 'alleen eigen instellingen';
end $$;
update matches set user_status = 'dismissed' where listing_id = (select id from listings where external_id = '1');
do $$ begin
  begin
    update matches set notified_at = null;
    raise exception 'notified_at had niet bijgewerkt mogen worden';
  exception when insufficient_privilege then null;
  end;
  begin
    perform ingest_listings('dak', '[]'::jsonb, 'x', false, now());
    raise exception 'ingest had niet aanroepbaar mogen zijn';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Profiel aanpassen: niet meer passende, onbekeken matches verdwijnen.
update search_profiles set cities = '{Weesp}' where name = 'alles';
do $$ begin
  assert (select count(*) from matches m join search_profiles p on p.id = m.profile_id where p.name = 'alles' and m.user_status = 'new') = 0,
    'onbekeken matches weg na profielwijziging';
  assert (select count(*) from matches m join search_profiles p on p.id = m.profile_id
          where p.name = 'alles' and m.user_status = 'dismissed') = 1,
    'verwijderde match blijft bestaan (komt niet terug)';
end $$;

-- Lege lijst, onvolledig: verandert niets.
select record_run('dak', now(), false, 'test-fout');
do $$ begin assert (select consecutive_failures from sources where id = 'dak') = 1, 'fout geteld'; end $$;

-- ───── Telegram ─────
-- B heeft alleen Telegram: na koppelen krijgt B ook meldingen.
do $$
declare code text;
begin
  insert into notification_settings (user_id) values ('22222222-2222-2222-2222-222222222222');
  select telegram_link_code into code from notification_settings where user_id = '22222222-2222-2222-2222-222222222222';
  assert length(code) = 32, 'linkcode aangemaakt';
  assert link_telegram(code, 555) = true, 'koppelen met geldige code';
  assert link_telegram('bestaat-niet', 555) = false, 'onbekende code';
  assert (select telegram_chat_id from notification_settings where user_id = '22222222-2222-2222-2222-222222222222') = 555, 'chat gekoppeld';
end $$;

select ingest_listings('dak', '[
  {"external_id":"1","url":"u1","city":"Amsterdam","rent_net":1150,"area_m2":60,"deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"2","url":"u2","city":"Zaandam","rent_net":800,"area_m2":70,"contract_type":"Jongerencontract","deadline_at":"2000-01-01T00:00:00Z"},
  {"external_id":"4","url":"u4","city":"Amsterdam","rent_net":900,"area_m2":55,"deadline_at":"2999-01-01T00:00:00Z"}
]'::jsonb, 'fp4', true, now()) as vierde;
do $$
declare n int;
begin
  select count(*) into n from claim_notifications(10) c
  where c.telegram_chat_id = 555 and c.listing ->> 'external_id' = '4';
  assert n = 1, 'Telegram-gebruiker krijgt melding voor woning 4';
  assert set_match_status_by_chat(555, (select id from listings where external_id = '4'), 'reacted') = 1, 'knop gereageerd';
  assert set_match_status_by_chat(999, (select id from listings where external_id = '4'), 'reacted') = 0, 'onbekende chat doet niets';
end $$;

-- Gebruiker kan telegram_chat_id niet zelf zetten, wel ontkoppelen.
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin
  begin
    update notification_settings set telegram_chat_id = 1;
    raise exception 'telegram_chat_id had niet zelf gezet mogen worden';
  exception when insufficient_privilege then null;
  end;
  begin
    perform link_telegram('x', 1);
    raise exception 'link_telegram had niet aanroepbaar mogen zijn';
  exception when insufficient_privilege then null;
  end;
end $$;
update notification_settings set enabled = true;
select unlink_telegram();
reset role;
do $$ begin
  assert (select telegram_chat_id from notification_settings where user_id = '22222222-2222-2222-2222-222222222222') is null, 'ontkoppeld';
end $$;

-- ───── Uitnodigingscode ─────
do $$ begin
  -- Zonder code: geen controle (zoals voor de bestaande gebruikers hierboven).
  insert into auth.users (email) values ('zonder-code@example.com');
  update app_config set invite_code = 'geheim-123';
  begin
    insert into auth.users (email) values ('geen-code@example.com');
    raise exception 'gebruiker zonder code had geweigerd moeten worden';
  exception when raise_exception then
    if sqlerrm <> 'Ongeldige uitnodigingscode' then raise; end if;
  end;
  begin
    insert into auth.users (email, raw_user_meta_data) values ('fout@example.com', '{"invite_code":"fout"}');
    raise exception 'verkeerde code had geweigerd moeten worden';
  exception when raise_exception then
    if sqlerrm <> 'Ongeldige uitnodigingscode' then raise; end if;
  end;
  insert into auth.users (email, raw_user_meta_data) values ('goed@example.com', '{"invite_code":"geheim-123","naam":"x"}');
  assert (select raw_user_meta_data from auth.users where email = 'goed@example.com') = '{"naam":"x"}', 'code niet bewaard';
end $$;

set role anon;
do $$ begin
  assert check_invite_code('geheim-123'), 'goede code';
  assert not check_invite_code('fout'), 'foute code';
  begin
    perform * from app_config;
    raise exception 'app_config had niet leesbaar mogen zijn';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ───── Eerste ronde van een nieuwe bron geeft geen meldingen ─────
insert into sources (id, name) values ('nieuw', 'Nieuwe bron');
select ingest_listings('nieuw', '[{"external_id":"n1","url":"x","city":"Amsterdam","rent_net":900,"area_m2":60}]'::jsonb, 'f1', true, now());
select ingest_listings('nieuw', '[{"external_id":"n1","url":"x","city":"Amsterdam","rent_net":900,"area_m2":60},
                                  {"external_id":"n2","url":"y","city":"Amsterdam","rent_net":950,"area_m2":60}]'::jsonb, 'f2', true, now());
do $$ begin
  assert (select count(*) from matches m join listings l on l.id = m.listing_id
          where l.external_id = 'n1' and m.notified_at is null) = 0, 'eerste ronde: geen melding';
  assert (select count(*) from matches m join listings l on l.id = m.listing_id
          where l.external_id = 'n2' and m.notified_at is null) > 0, 'tweede ronde: wel melding';
end $$;

-- ───── Foto's ─────
select ingest_listings('nieuw', '[{"external_id":"n1","url":"x","city":"Amsterdam","rent_net":900,"area_m2":60,"images":["https://a/1.jpg"]}]'::jsonb, 'f3', false, now());
do $$
declare lid bigint;
begin
  select id into lid from listings where external_id = 'n1';
  assert (select images from listings where id = lid) = '{https://a/1.jpg}', 'overzichtsfoto opgeslagen';
  assert exists (select from listings_needing_images('nieuw', 10) where id = lid), 'galerij nog op te halen';
  perform set_listing_images(lid, '{https://a/1.jpg,https://a/2.jpg}');
  assert not exists (select from listings_needing_images('nieuw', 10) where id = lid), 'galerij opgehaald';
end $$;
-- Volgende ronde met alleen de overzichtsfoto: de galerij blijft staan.
select ingest_listings('nieuw', '[{"external_id":"n1","url":"x","city":"Amsterdam","rent_net":900,"area_m2":60,"images":["https://a/1.jpg"]}]'::jsonb, 'f4', false, now());
do $$ begin
  assert (select cardinality(images) from listings where external_id = 'n1') = 2, 'galerij niet overschreven';
end $$;

-- ───── Actuele DAK-reacties ─────
select ingest_listings('dak', '[
  {"external_id":"r1","url":"u","city":"Amsterdam","rent_net":900,"area_m2":60,"allocation_model":"Vrije sector","deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"r2","url":"u","city":"Amsterdam","rent_net":950,"area_m2":60,"allocation_model":"Vrije sector","deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"r3","url":"u","city":"Amsterdam","rent_net":700,"area_m2":60,"allocation_model":"Aanbodmodel","deadline_at":"2999-01-01T00:00:00Z"}
]'::jsonb, 'fp-r', false, now());
do $$
declare u uuid := '11111111-1111-1111-1111-111111111111';
begin
  update matches m set user_status = 'reacted'
  from listings l where l.id = m.listing_id and m.user_id = u and l.external_id in ('r1', 'r2', 'r3');
  assert dak_reaction_counts(u, 'dak') = '{"Vrije sector": 2, "Aanbodmodel": 1}'::jsonb, 'telling per soort: ' || dak_reaction_counts(u, 'dak')::text;
  -- Termijn verlopen: telt niet meer mee.
  update listings set deadline_at = now() - interval '1 minute' where external_id = 'r3';
  assert dak_reaction_counts(u, 'dak') = '{"Vrije sector": 2}'::jsonb, 'verlopen termijn telt niet';
end $$;

-- Melding voor een nieuwe DAK-woning bevat de telling.
update matches set notified_at = now() where notified_at is null;
select ingest_listings('dak', '[{"external_id":"r4","url":"u","city":"Amsterdam","rent_net":990,"area_m2":60,"allocation_model":"Vrije sector","deadline_at":"2999-01-01T00:00:00Z"}]'::jsonb, 'fp-r2', false, now());
do $$
declare r record;
begin
  select * into r from claim_notifications(10) c where c.user_id = '11111111-1111-1111-1111-111111111111' and c.listing ->> 'external_id' = 'r4';
  assert r.dak_reactions ->> 'Vrije sector' = '2', 'telling in melding: ' || coalesce(r.dak_reactions::text, 'null');
end $$;

-- ───── DAK Utrecht telt apart ─────
insert into sources (id, name, last_success_at) values ('dak-utrecht', 'DAK Utrecht', now())
on conflict (id) do update set last_success_at = now();
select ingest_listings('dak-utrecht', '[
  {"external_id":"u1","url":"u","city":"Amsterdam","rent_net":800,"area_m2":60,"allocation_model":"Aanbodmodel","deadline_at":"2999-01-01T00:00:00Z"},
  {"external_id":"u2","url":"u","city":"Amsterdam","rent_net":820,"area_m2":60,"allocation_model":"Lotingmodel","deadline_at":"2999-01-01T00:00:00Z"}
]'::jsonb, 'fp-u', false, now());
do $$
declare u uuid := '11111111-1111-1111-1111-111111111111';
begin
  update matches m set user_status = 'reacted'
  from listings l where l.id = m.listing_id and m.user_id = u and l.source_id = 'dak-utrecht';
  assert dak_reaction_counts(u, 'dak-utrecht') = '{"Aanbodmodel": 1, "Lotingmodel": 1}'::jsonb,
    'Utrecht apart geteld: ' || dak_reaction_counts(u, 'dak-utrecht')::text;
  assert dak_reaction_counts(u, 'dak') = '{"Vrije sector": 2}'::jsonb, 'Amsterdam ongewijzigd';
end $$;

select 'ALLE TESTS GESLAAGD' as resultaat;
