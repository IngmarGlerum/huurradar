-- huurradar: actuele DAK-reacties per gebruiker bijhouden
-- Uitvoeren in Supabase: SQL Editor → plak dit bestand → Run.
--
-- DAK regio Amsterdam staat per moment maximaal 2 actuele reacties op sociale huur (Aanbodmodel),
-- 2 op lotingwoningen en 4 op vrije sector (o.a. middenhuur) toe. "Actueel" = reactietermijn loopt nog.
-- Huurradar telt de DAK-woningen die een gebruiker als "Gereageerd" heeft gemarkeerd.

create function public.dak_reaction_counts(p_user uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(model, n), '{}'::jsonb)
  from (
    select l.allocation_model as model, count(distinct l.id) as n
    from matches m
    join listings l on l.id = m.listing_id
    where m.user_id = p_user
      and m.user_status = 'reacted'
      and l.source_id = 'dak'
      and l.deadline_at > now()
      and l.allocation_model is not null
    group by l.allocation_model
  ) t
$$;

revoke execute on function public.dak_reaction_counts(uuid) from public, anon, authenticated;
grant execute on function public.dak_reaction_counts(uuid) to service_role;

-- Meldingen claimen: voor DAK-woningen ook de actuele reacties van de gebruiker meegeven.
drop function public.claim_notifications(int);

create function public.claim_notifications(p_limit int default 50)
returns table (
  match_id         bigint,
  user_id          uuid,
  telegram_chat_id bigint,
  whatsapp_phone   text,
  callmebot_apikey text,
  listing          jsonb,
  dak_reactions    jsonb
)
language sql
set search_path = public
as $$
  with picked as (
    select m.id
    from matches m
    join listings l on l.id = m.listing_id
    join notification_settings s on s.user_id = m.user_id
    where m.notified_at is null
      and m.notify_attempts < 5
      and m.created_at > now() - interval '1 day'
      and l.status = 'active'
      and s.enabled
      and (s.telegram_chat_id is not null or (s.whatsapp_phone is not null and s.callmebot_apikey is not null))
    order by m.created_at
    limit p_limit
    for update of m skip locked
  ),
  upd as (
    update matches m set notified_at = now(), notify_attempts = m.notify_attempts + 1
    from picked
    where m.id = picked.id
    returning m.id, m.user_id, m.listing_id
  )
  -- Eén melding per gebruiker per woning, ook als die op meerdere profielen matcht.
  select distinct on (upd.user_id, l.id)
    upd.id, upd.user_id, s.telegram_chat_id, s.whatsapp_phone, s.callmebot_apikey, to_jsonb(l) - 'raw',
    case when l.source_id = 'dak' then dak_reaction_counts(upd.user_id) end
  from upd
  join listings l on l.id = upd.listing_id
  join notification_settings s on s.user_id = upd.user_id
  order by upd.user_id, l.id, upd.id
$$;

revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;
