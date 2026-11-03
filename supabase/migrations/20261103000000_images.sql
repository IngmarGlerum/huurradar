-- huurradar: foto's bij woningen
-- Uitvoeren in Supabase: SQL Editor → plak dit bestand → Run.
--
-- images: foto-URL's van de bron. Bij elke ronde komt de foto uit het overzicht mee; daarna haalt de
-- worker voor bronnen met een detailpagina de hele galerij op (images_fetched_at gezet).

alter table public.listings
  add column images text[] not null default '{}',
  add column images_fetched_at timestamptz;

create or replace function public.ingest_listings(
  p_source text,
  p_items jsonb,
  p_fingerprint text,
  p_complete boolean,
  p_started_at timestamptz
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  item     jsonb;
  r        listings%rowtype;
  old_row  listings%rowtype;
  n_new    int := 0;
  n_change int := 0;
  n_gone   int := 0;
  n_closed int := 0;
  ids      text[];
  first_run boolean;
begin
  -- Nog nooit gelukt = eerste ronde van een nieuwe bron.
  select last_success_at is null into first_run from sources where id = p_source;

  for item in select * from jsonb_array_elements(p_items) loop
    r := jsonb_populate_record(null::listings, item);
    select * into old_row from listings where source_id = p_source and external_id = r.external_id;

    if not found then
      insert into listings (
        source_id, external_id, url, street, house_number, postcode, city, district,
        rent_net, rent_gross, area_m2, rooms, unit_kind, dwelling_type, energy_label, landlord,
        allocation_model, label, contract_type, target_group, lat, lng, published_at, deadline_at, raw, status,
        images
      ) values (
        p_source, r.external_id, r.url, r.street, r.house_number, r.postcode, r.city, r.district,
        r.rent_net, r.rent_gross, r.area_m2, r.rooms, r.unit_kind, r.dwelling_type, r.energy_label,
        r.landlord, r.allocation_model,
        r.label, r.contract_type, r.target_group, r.lat, r.lng, r.published_at, r.deadline_at, r.raw,
        case when r.deadline_at < now() then 'closed'::listing_status else 'active' end,
        coalesce(r.images, '{}')
      )
      returning id into r.id;
      insert into listing_events (listing_id, kind, new)
      values (r.id, 'new', jsonb_build_object('rent_net', r.rent_net, 'deadline_at', r.deadline_at));
      n_new := n_new + 1;
    else
      if (old_row.rent_net, old_row.deadline_at, old_row.label)
         is distinct from (r.rent_net, r.deadline_at, r.label) then
        insert into listing_events (listing_id, kind, old, new)
        values (
          old_row.id, 'changed',
          jsonb_build_object('rent_net', old_row.rent_net, 'deadline_at', old_row.deadline_at, 'label', old_row.label),
          jsonb_build_object('rent_net', r.rent_net, 'deadline_at', r.deadline_at, 'label', r.label)
        );
        n_change := n_change + 1;
      end if;
      update listings set
        url = r.url, street = r.street, house_number = r.house_number, postcode = r.postcode,
        city = r.city, district = r.district, rent_net = r.rent_net, rent_gross = r.rent_gross,
        area_m2 = r.area_m2, rooms = r.rooms, unit_kind = r.unit_kind, dwelling_type = r.dwelling_type,
        energy_label = r.energy_label, landlord = r.landlord,
        allocation_model = r.allocation_model, label = r.label, contract_type = r.contract_type,
        target_group = r.target_group, lat = r.lat, lng = r.lng, published_at = r.published_at,
        deadline_at = r.deadline_at, raw = r.raw, missed_count = 0, last_seen_at = now(),
        -- Foto's uit het overzicht, tot de volledige galerij van de detailpagina is opgehaald.
        images = case when old_row.images_fetched_at is null then coalesce(r.images, '{}') else old_row.images end,
        status = case when r.deadline_at < now() then 'closed'::listing_status else 'active' end,
        status_changed_at = case
          when old_row.status is distinct from
               (case when r.deadline_at < now() then 'closed'::listing_status else 'active' end)
          then now() else old_row.status_changed_at end
      where id = old_row.id;
    end if;
  end loop;

  if p_complete then
    select array_agg(x ->> 'external_id') into ids from jsonb_array_elements(p_items) x;
    with gone as (
      update listings set
        missed_count = missed_count + 1,
        status = case when missed_count + 1 >= 2 then 'offline'::listing_status else status end,
        status_changed_at = case when missed_count + 1 >= 2 then now() else status_changed_at end
      where source_id = p_source
        and status <> 'offline'
        and not (external_id = any (coalesce(ids, '{}')))
      returning id, status
    )
    select count(*) filter (where status = 'offline') into n_gone from gone;
  end if;

  -- Reactietermijn verlopen.
  with c as (
    update listings set status = 'closed', status_changed_at = now()
    where source_id = p_source and status = 'active' and deadline_at < now()
    returning id
  )
  select count(*) into n_closed from c;

  -- Eerste ronde van een nieuwe bron: alles wat er al stond is niet "nieuw" voor de gebruikers.
  -- Matches wel tonen in de app, maar geen melding sturen.
  if first_run then
    update matches m set notified_at = now()
    from listings l
    where l.id = m.listing_id and l.source_id = p_source and m.notified_at is null;
  end if;

  update sources set
    last_fingerprint = p_fingerprint,
    last_checked_at = now(),
    last_success_at = now(),
    consecutive_failures = 0,
    last_error = null
  where id = p_source;

  insert into scrape_runs (source_id, started_at, ok, changed, items, new_items)
  values (p_source, p_started_at, true, true, jsonb_array_length(p_items), n_new);

  delete from scrape_runs where started_at < now() - interval '14 days';

  return jsonb_build_object('new', n_new, 'changed', n_change, 'offline', n_gone, 'closed', n_closed);
end;
$$;

-- Worker: woningen waarvan de galerij nog moet worden opgehaald. Eerst woningen die bij iemands
-- zoekprofiel passen, dan de nieuwste.
create function public.listings_needing_images(p_source text, p_limit int)
returns table (id bigint, url text)
language sql
stable
set search_path = public
as $$
  select l.id, l.url
  from listings l
  where l.source_id = p_source
    and l.status = 'active'
    and l.images_fetched_at is null
  order by exists (select from matches m where m.listing_id = l.id and m.user_status <> 'dismissed') desc,
           l.first_seen_at desc
  limit p_limit
$$;

-- Worker: galerij opslaan. Een lege lijst laat de huidige foto staan, maar telt wel als opgehaald.
create function public.set_listing_images(p_id bigint, p_images text[])
returns void
language sql
set search_path = public
as $$
  update listings set
    images = case when cardinality(p_images) > 0 then p_images else images end,
    images_fetched_at = now()
  where id = p_id;
$$;

revoke execute on function public.listings_needing_images(text, int) from public, anon, authenticated;
revoke execute on function public.set_listing_images(bigint, text[]) from public, anon, authenticated;
grant execute on function public.listings_needing_images(text, int) to service_role;
grant execute on function public.set_listing_images(bigint, text[]) to service_role;
