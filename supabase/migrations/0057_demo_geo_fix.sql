-- Demo: Riverside High School moved next to the other sites (Newark), so the dashboard map fits them all.
create or replace function public.demo_seed_geo(p_company uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update job_sites j set lat = v.lat, lng = v.lng
  from (values ('Westfield Elementary', 40.6590, -74.3480), ('Riverside High School', 40.7420, -74.1900), ('Oak Street Medical Office', 40.8130, -74.2160),
               ('Lincoln Elementary Gym', 40.6970, -74.2630), ('Main Street Retail Center', 40.8590, -74.1630), ('Cedar Grove Library', 40.8530, -74.2290),
               ('Maple Avenue Fire Station', 40.7240, -74.1730), ('Harbor View Apartments', 40.6980, -74.1140), ('Hillside Middle School Addition', 40.6950, -74.2300)) v(n, lat, lng)
  where j.company_id = p_company and j.name = v.n;
  -- active shifts: 20-60 m from the site; the 3rd one is far away so the warning shows
  with a as (select t.id, s.lat, s.lng, row_number() over (order by t.clock_in desc) rn
             from time_entries t join job_sites s on s.id = t.job_site_id
             where t.company_id = p_company and t.clock_out is null and s.lat is not null)
  update time_entries t set in_lat = a.lat + case when a.rn = 3 then 0.0115 else 0.0002 * a.rn end, in_lng = a.lng + case when a.rn = 3 then 0.0060 else 0.0001 * a.rn end, in_acc = 12
  from a where t.id = a.id;
  update time_entries t set in_dist = public.geo_distance_m(t.in_lat, t.in_lng, s.lat, s.lng)
  from job_sites s where s.id = t.job_site_id and t.company_id = p_company and t.in_lat is not null;
end $$;
revoke all on function public.demo_seed_geo(uuid) from public, anon, authenticated;

create or replace function public.demo_reset() returns void
language plpgsql security definer set search_path = public, extensions as $f$
declare c uuid := public.demo_company_id(); s uuid;
begin
  perform public.demo_reset_base();
  update companies set logo_url = 'https://darionmitoski20-del.github.io/volttrack-demo/demo/logo.png' where id = c;
  update garage_items set photo_path = 'demo/garage/' || case name
    when '12/2 MC cable' then '12-2-mc-cable.jpg' when 'THHN #12 black' then 'thhn-12-black.jpg' when '3/4" EMT' then '3-4-emt.jpg'
    when '3/4" EMT set-screw connector' then 'emt-connector.jpg' when '4" square box 2-1/8" deep' then 'square-box.jpg'
    when '20A GFCI receptacle' then '20a-gfci.jpg' when '2x4 LED troffer' then '2x4-led-troffer.jpg' end
  where company_id = c;
  select id into s from job_sites where company_id = c and name = 'Westfield Elementary';
  perform public.demo_seed_plan(c, s);
  perform public.demo_seed_geo(c);
end $f$;
revoke all on function public.demo_reset() from public, anon, authenticated;

select public.demo_reset();

update public.job_sites set lat = 40.7420, lng = -74.1900 where company_id = public.demo_company_id() and name = 'Riverside High School';
