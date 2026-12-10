-- Priorità admin: espone i click Awin per canale social (già raccolti in
-- app_events.source / campaign='telegram') senza cambiare permessi o dati.
-- Da applicare su Supabase: finché non è applicata, l'admin mostra
-- "non raccolto per canale" invece di zeri fuorvianti.

create or replace function public.dashboard_admin_report(since timestamptz, until_at timestamptz)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with period_events as (
    select * from public.app_events
    where recorded_at >= since and recorded_at < until_at
      and until_at > since and until_at - since <= interval '367 days'
  ), summary as (
    select
      count(*) filter (where event_type = 'visit') visits,
      count(*) filter (where event_type = 'visit' and dimension = 'instagram') instagram,
      count(*) filter (where event_type = 'visit' and dimension = 'facebook') facebook,
      count(*) filter (where event_type = 'visit' and dimension = 'threads') threads,
      count(*) filter (where event_type = 'visit' and dimension = 'tiktok') tiktok,
      count(*) filter (where event_type = 'visit' and dimension = 'whatsapp') whatsapp,
      count(*) filter (where event_type = 'affiliate_click') clicks,
      count(*) filter (where event_type = 'affiliate_click' and source = 'instagram') clicks_instagram,
      count(*) filter (where event_type = 'affiliate_click' and source = 'facebook') clicks_facebook,
      count(*) filter (where event_type = 'affiliate_click' and source = 'threads') clicks_threads,
      count(*) filter (where event_type = 'affiliate_click' and source = 'tiktok') clicks_tiktok,
      count(*) filter (where event_type = 'affiliate_click' and source = 'whatsapp') clicks_whatsapp,
      count(*) filter (where event_type = 'affiliate_click' and campaign = 'telegram') clicks_telegram,
      count(*) filter (where event_type = 'affiliate_click' and (source = 'other' or source is null) and campaign is distinct from 'telegram') clicks_other,
      count(distinct session_id) filter (where event_type = 'visit' and session_id is not null) visit_sessions,
      count(distinct session_id) filter (where event_type = 'affiliate_click' and session_id is not null) click_sessions,
      count(*) filter (where event_type = 'visit' and session_id is null) legacy_visits
    from period_events
  ), section_rows as (
    select dimension name, count(*) total from period_events where event_type = 'section' group by dimension
  ), campaign_rows as (
    select campaign name, case when event_type = 'visit' then dimension else source end source,
      count(*) filter (where event_type = 'visit') visits,
      count(*) filter (where event_type = 'affiliate_click') clicks
    from period_events where campaign is not null
    group by campaign, case when event_type = 'visit' then dimension else source end
  ), store_rows as (
    select merchant name, count(*) clicks
    from period_events where event_type = 'affiliate_click' and merchant is not null
    group by merchant order by clicks desc, merchant limit 20
  ), product_rows as (
    select product_id id, max(product_name) name, max(merchant) merchant, count(*) clicks
    from period_events where event_type = 'affiliate_click' and product_id is not null
    group by product_id order by clicks desc, max(product_name) limit 20
  )
  select jsonb_build_object(
    'visits', s.visits, 'instagram', s.instagram, 'facebook', s.facebook, 'tiktok', s.tiktok, 'threads', s.threads, 'whatsapp', s.whatsapp, 'clicks', s.clicks,
    'clicksBySource', jsonb_build_object('instagram', s.clicks_instagram, 'facebook', s.clicks_facebook, 'threads', s.clicks_threads, 'tiktok', s.clicks_tiktok, 'whatsapp', s.clicks_whatsapp, 'telegram', s.clicks_telegram, 'other', s.clicks_other),
    'visitSessions', s.visit_sessions, 'clickSessions', s.click_sessions,
    'legacyVisits', s.legacy_visits,
    'sections', coalesce((select jsonb_agg(to_jsonb(x) order by x.total desc) from section_rows x), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(x) order by x.visits desc, x.name) from campaign_rows x), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(to_jsonb(x)) from store_rows x), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(x)) from product_rows x), '[]'::jsonb)
  ) from summary s
$$;
