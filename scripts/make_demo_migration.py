#!/usr/bin/env python3
"""Writes supabase/migrations/0051_demo_plan.sql from scripts/demo-plan-data.json."""
import json, os
root = os.path.join(os.path.dirname(__file__), '..')
d = json.load(open(os.path.join(root, 'scripts/demo-plan-data.json')))
q = lambda v: "'" + json.dumps(v, separators=(',', ':')).replace("'", "''") + "'::jsonb"
sheets = [dict(page=x['page'], number=x['number'], title=x['title'].title(), discipline=x['discipline'], floor=x['floor'], level=x['level'], width=x['width'], height=x['height'], image_path='demo/plan/' + x['image']) for x in d['sheets']]
items = [[i['uid'], i['sheet'], i['cls'], i['name'], i['x'], i['y'], i['room'], i['conf'], i['src']] for i in d['items']]
sql = f"""-- Demo only: a made-up school electrical plan, already read, on the Westfield Elementary job site.
-- The pictures and the PDF are static files in the site (public/demo/plan), so nothing is uploaded to storage.

create or replace function public.demo_seed_plan(p_company uuid, p_site uuid) returns void
language plpgsql security definer set search_path = public, extensions as $f$
declare
  v uuid; owner_id uuid; sh jsonb := {q(sheets)}; it jsonb := {q(items)}; rep jsonb := {q(d['report'])};
  r jsonb; n int := 0;
begin
  select user_id into owner_id from company_members where company_id = p_company order by (role = 'owner') desc, created_at limit 1;
  insert into plan_versions (company_id, job_site_id, n, file_name, pdf_path, status, sheet_count, item_count, created_by)
  values (p_company, p_site, 1, {json.dumps(d['file_name'])[0:0]}'Westfield Elementary - Electrical Plans (sample).pdf', 'demo/plan/plan.pdf', 'done', jsonb_array_length(sh), jsonb_array_length(it), owner_id)
  returning id into v;
  for r in select * from jsonb_array_elements(sh) loop
    insert into plan_sheets (company_id, version_id, page, number, title, discipline, floor, level, width, height, image_path)
    values (p_company, v, (r->>'page')::int, r->>'number', r->>'title', r->>'discipline', r->>'floor', (r->>'level')::int, (r->>'width')::real, (r->>'height')::real, r->>'image_path');
  end loop;
  insert into plan_items (company_id, job_site_id, version_id, uid, sheet, cls, name, x, y, room, existing, conf, src)
  select p_company, p_site, v, e->>0, e->>1, e->>2, e->>3, (e->>4)::real, (e->>5)::real, e->>6, false, (e->>7)::real, e->>8
  from jsonb_array_elements(it) e;
  insert into plan_ai_pages (company_id, job_site_id, version_id, page, title, result, created_by, status)
  values (p_company, p_site, v, 0, 'AI report', rep, owner_id, 'done');
end $f$;
revoke all on function public.demo_seed_plan(uuid, uuid) from public, anon, authenticated;

-- demo_reset() keeps doing everything it did; afterwards it adds the plan, the logo and the garage pictures.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'demo_reset_base') then
    alter function public.demo_reset() rename to demo_reset_base;
  end if;
end $$;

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
end $f$;
revoke all on function public.demo_reset() from public, anon, authenticated;

select public.demo_reset();
"""
open(os.path.join(root, 'supabase/migrations/0051_demo_plan.sql'), 'w').write(sql)
print(len(sql) // 1024, 'KB')
