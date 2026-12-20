-- Location at clock in / clock out (demo). The phone sends its position when the worker taps the button;
-- the server stores it and measures the distance to the job site.

alter table public.job_sites add column if not exists lat double precision;
alter table public.job_sites add column if not exists lng double precision;
alter table public.job_sites add column if not exists geo_radius_m int not null default 300;

alter table public.time_entries
  add column if not exists in_lat double precision, add column if not exists in_lng double precision, add column if not exists in_acc real, add column if not exists in_dist int,
  add column if not exists out_lat double precision, add column if not exists out_lng double precision, add column if not exists out_acc real, add column if not exists out_dist int;

create or replace function public.geo_distance_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns int language sql immutable as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(b_lat - a_lat) / 2), 2) + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)
  )))::int
$$;

-- p_kind: 'in' or 'out'. Only the worker of the entry can call it. Returns the distance in metres (null if the site has no location).
create or replace function public.record_punch_location(p_entry uuid, p_kind text, p_lat double precision, p_lng double precision, p_acc real default null)
returns int language plpgsql security definer set search_path = public as $$
declare e public.time_entries; s public.job_sites; d int;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_kind not in ('in', 'out') then raise exception 'bad kind'; end if;
  if p_lat is null or p_lng is null or abs(p_lat) > 90 or abs(p_lng) > 180 then raise exception 'bad position'; end if;
  select * into e from public.time_entries where id = p_entry and employee_id = auth.uid();
  if not found then raise exception 'entry not found'; end if;
  select * into s from public.job_sites where id = e.job_site_id;
  if s.lat is not null and s.lng is not null then d := public.geo_distance_m(p_lat, p_lng, s.lat, s.lng); end if;
  if p_kind = 'in' then
    update public.time_entries set in_lat = p_lat, in_lng = p_lng, in_acc = p_acc, in_dist = d where id = p_entry;
  else
    update public.time_entries set out_lat = p_lat, out_lng = p_lng, out_acc = p_acc, out_dist = d where id = p_entry;
  end if;
  return d;
end $$;
revoke all on function public.record_punch_location(uuid, text, double precision, double precision, real) from public, anon;
grant execute on function public.record_punch_location(uuid, text, double precision, double precision, real) to authenticated;

-- demo data: made-up coordinates for the sites, and locations for the people who are clocked in now
create or replace function public.demo_seed_geo(p_company uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update job_sites j set lat = v.lat, lng = v.lng
  from (values ('Westfield Elementary', 40.6590, -74.3480), ('Riverside High School', 40.0110, -74.5140), ('Oak Street Medical Office', 40.8130, -74.2160),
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
