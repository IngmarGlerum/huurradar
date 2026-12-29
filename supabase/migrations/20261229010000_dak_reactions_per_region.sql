-- huurradar: actuele DAK-reacties per regio
-- Uitvoeren in Supabase: SQL Editor → plak dit bestand → Run.
--
-- DAK Amsterdam: per soort woning (2 sociale huur, 2 loting, 4 vrije sector).
-- DAK Utrecht: 2 reacties tegelijk, alle soorten samen.
-- De telling is per bron (regio); de limieten zelf staan in de worker en de web-app.

drop function public.claim_notifications(int);
drop function public.dak_reaction_counts(uuid);

-- Per aanbodmodel het aantal DAK-woningen van deze bron dat de gebruiker als "Gereageerd" markeerde
-- en waarvan de reactietermijn nog loopt.
create function public.dak_reaction_counts(p_user uuid, p_source text)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(model, n), '{}'::jsonb)
  from (
    select coalesce(l.allocation_model, 'Onbekend') as model, count(distinct l.id) as n
    from matches m
    join listings l on l.id = m.listing_id
    where m.user_id = p_user
      and m.user_status = 'reacted'
      and l.source_id = p_source
      and l.deadline_at > now()
    group by 1
  ) t
$$;

revoke execute on function public.dak_reaction_counts(uuid, text) from public, anon, authenticated;
grant execute on function public.dak_reaction_counts(uuid, text) to service_role;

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
    case when l.source_id in ('dak', 'dak-utrecht') then dak_reaction_counts(upd.user_id, l.source_id) end
  from upd
  join listings l on l.id = upd.listing_id
  join notification_settings s on s.user_id = upd.user_id
  order by upd.user_id, l.id, upd.id
$$;

revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;
