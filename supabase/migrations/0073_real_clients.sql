-- ============================================================================
-- Real client companies next to the demo, in the same database.
--
--   sample = true    made-up companies of the demo, rebuilt every morning
--   sample = false   real clients. The nightly wipe never touches them: the deletes leave them out, and a guard
--                    stops the whole wipe if anything ever tries.
--
-- Real people get a login of their own (function client-login): company link + name + 4-digit PIN. It is the same
-- person on every phone, so nobody loses hours. The administrator sees real companies only after setting his own
-- password with a one-time code; admin / admin shows only the made-up ones and stops working after that.
-- ============================================================================
alter table public.client_accounts add column if not exists sample boolean not null default false;
update public.client_accounts set sample = true where email like '%.example';
alter table public.client_payments add column if not exists stripe_invoice text unique;
alter table public.client_events add column if not exists emailed_at timestamptz;

create or replace function public.real_company(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from client_accounts where company_id = p_company and not sample) $$;
create or replace function public.event_real(p_account uuid, p_lead uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_account is not null then exists (select 1 from client_accounts where id = p_account and not sample) else real_lead(p_lead) end $$;

-- ---------------------------------------------------------------- the nightly wipe keeps its hands off
create or replace function public.guard_real_company() returns trigger
language plpgsql security definer set search_path = public as $$
declare v uuid := (to_jsonb(old) ->> case when tg_table_name = 'companies' then 'id' else 'company_id' end)::uuid;
begin
  if (current_setting('vt.wiping', true) = '1' or tg_table_name = 'companies')
     and coalesce(current_setting('vt.allow_delete', true), '') <> v::text and real_company(v) then
    raise exception 'Stopped: this would delete data of a real client company (%)', tg_table_name;
  end if;
  return old;
end $$;
create or replace function public.guard_real_person() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('vt.wiping', true) = '1' and exists (select 1 from company_members m where m.user_id = old.id and real_company(m.company_id)) then
    raise exception 'Stopped: this would delete a person of a real client company';
  end if;
  return old;
end $$;
do $$ declare t text; begin
  foreach t in array array['companies', 'time_entries', 'timesheets', 'materials', 'job_sites', 'company_members', 'plan_versions'] loop
    execute format('drop trigger if exists trg_guard_real on public.%I', t);
    execute format('create trigger trg_guard_real before delete on public.%I for each row execute function public.guard_real_company()', t);
  end loop;
end $$;
drop trigger if exists trg_guard_real on public.profiles;
create trigger trg_guard_real before delete on public.profiles for each row execute function public.guard_real_person();

CREATE OR REPLACE FUNCTION public.demo_reset_base()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  c uuid := public.demo_company_id(); tz text := 'America/New_York';
  wk date; d date; i int; k int; today date := (now() at time zone 'America/New_York')::date;
  crew uuid[] := '{}'; u uuid; nm text; em text;
  names text[] := array['Mike Torres','Jake Sullivan','Carlos Rivera','Danny Kowalski','Luis Ortega','Ryan Mitchell'];
  rates numeric[] := array[42,38,36,34,32,30];
  s_riv uuid; s_oak uuid; s_lin uuid; s_main uuid; s_west uuid; s_bid1 uuid; s_bid2 uuid; s_bid3 uuid;
  sites uuid[]; st uuid; t_in timestamptz; t_out timestamptz; mins int; reg int; ot int;
  sch uuid; v uuid; ch uuid; p uuid;
begin
  -- 1. wipe (time entries first: they block deleting job sites)
  delete from time_entries where company_id = c;
  delete from materials where company_id = c;
  delete from companies where id = c;
  -- anything a visitor made outside the demo company goes too
  -- (never a real client company)
  delete from time_entries where not real_company(company_id);
  delete from materials where not real_company(company_id);
  delete from companies where not real_company(id);
  delete from auth.users where is_anonymous;

  -- 2. company
  insert into companies (id, name, timezone, phone, email, address_line, city, postal_code)
  values (c, 'VoltTrack Demo', tz, '(555) 010-0100', 'office@volttrack-demo.example', '100 Demo Avenue', 'Westfield, NJ', '07090');

  -- 3. crew (made-up people, they cannot log in)
  for i in 1..array_length(names, 1) loop
    nm := names[i]; em := lower(replace(nm, ' ', '.')) || '@crew.volttrack-demo.example';
    u := null;
    select id into u from auth.users where email = em;
    if u is null then
      u := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
      values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', em,
              '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', nm), now(), now(), false);
    end if;
    insert into profiles (id, full_name, email) values (u, nm, em)
      on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;
    insert into company_members (company_id, user_id, role, status) values (c, u, 'employee', 'active');
    insert into employee_rates (company_id, user_id, hourly_rate) values (c, u, rates[i]);
    crew := crew || u;
  end loop;

  -- 4. job sites
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Westfield Elementary', 'Summit General Contractors', '40 Elm Street, Westfield, NJ', 'active', 1200, 185000, today - 60) returning id into s_west;
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Riverside High School', 'Harbor Construction Group', '210 River Road, Riverside, NJ', 'active', 960, 142000, today - 45) returning id into s_riv;
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Oak Street Medical Office', 'Keystone Builders', '18 Oak Street, Montclair, NJ', 'active', 420, 68000, today - 30) returning id into s_oak;
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Lincoln Elementary Gym', 'Summit General Contractors', '75 Lincoln Avenue, Union, NJ', 'active', 640, 96000, today - 20) returning id into s_lin;
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Main Street Retail Center', 'Bayview Properties', '300 Main Street, Clifton, NJ', 'active', 380, 54000, today - 14) returning id into s_main;
  insert into job_sites (company_id, name, client_name, address, status, estimated_hours, budget_amount, start_date)
    values (c, 'Cedar Grove Library', 'Harbor Construction Group', '12 Cedar Lane, Cedar Grove, NJ', 'planned', 300, 47000, today + 21);
  sites := array[s_riv, s_oak, s_lin, s_main, s_west];
  for i in 1..array_length(crew, 1) loop
    insert into job_site_assignments (company_id, job_site_id, employee_id)
    values (c, sites[1 + (i - 1) % 5], crew[i]), (c, sites[1 + i % 5], crew[i]) on conflict do nothing;
  end loop;

  -- ---------------------------------------------------------------- 4. hours: last week + this week
    wk := date_trunc('week', (now() at time zone tz))::date;   -- this Monday
  for k in 0..1 loop
    for i in 1..array_length(crew, 1) loop
      mins := 0;
      for d in select generate_series(wk - 7 * k, wk - 7 * k + 4, interval '1 day')::date loop
        exit when d > (now() at time zone tz)::date;
        st := sites[1 + ((i * 3 + extract(doy from d)::int + (i * extract(dow from d)::int) % 4) % array_length(sites, 1))];
        t_in := (d + time '07:00' + ((i % 3) * interval '15 min')) at time zone tz;
        t_out := t_in + interval '8 hours 30 min' + case when i <= 2 then interval '1 hour 30 min' else interval '0' end
                 + ((i * 5 + extract(day from d)::int) % 3 - 1) * interval '30 min';
        if d = (now() at time zone tz)::date then
          null;  -- today: the crew on site is added below
        else
          insert into time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, status, employee_note)
          values (c, crew[i], st, t_in, t_out, 'completed',
                  (array['Rough-in, 2nd floor classrooms','Pulled wire to panel LP-2','Set boxes and mud rings','Trim-out: devices and plates','Lighting fixtures L2 / L4','Fire alarm devices'])[1 + (i + k + extract(day from d)::int) % 6])
          returning id into sch;
          insert into breaks (company_id, time_entry_id, employee_id, started_at, ended_at)
          values (c, sch, crew[i], t_in + interval '5 hours', t_in + interval '5 hours 30 min');
          mins := mins + extract(epoch from t_out - t_in)::int / 60 - 30;  -- 30 min lunch
        end if;
      end loop;
      reg := least(mins, 2400); ot := greatest(mins - 2400, 0);
      if k = 1 then
        insert into timesheets (company_id, employee_id, week_start, week_end, regular_minutes, overtime_minutes, status, submitted_at, reviewed_at, reviewed_by)
        values (c, crew[i], wk - 7, wk - 1, reg, ot, 'approved', (wk - 2)::timestamp at time zone tz, (wk - 1)::timestamp at time zone tz,
                (select user_id from company_members where company_id = c and role = 'owner' order by created_at limit 1));
      elsif i <= 3 then
        insert into timesheets (company_id, employee_id, week_start, week_end, regular_minutes, overtime_minutes, status, submitted_at)
        values (c, crew[i], wk, wk + 6, reg, ot, 'submitted', now() - interval '2 hours');
      end if;
    end loop;
  end loop;

  -- crew on site right now
  for i in 1..4 loop
    insert into time_entries (company_id, employee_id, job_site_id, clock_in, status)
    values (c, crew[i], sites[1 + (i - 1) % array_length(sites, 1)], now() - (i * interval '5 min'), 'active')
    on conflict do nothing;
  end loop;

  -- ---------------------------------------------------------------- 5. materials
  delete from materials where company_id = c and added_by = any(crew);
  insert into material_categories (company_id, name) values (c, 'Wire & cable'), (c, 'Conduit & fittings'), (c, 'Devices'), (c, 'Lighting'), (c, 'Boxes')
    on conflict do nothing;
  insert into materials (company_id, job_site_id, added_by, category_name, name, quantity, unit, price, clock_in)
  select c, x.site, x.who, x.cat, x.nm, x.q, x.unit, round(x.price / x.q, 2), now() - (x.ago || ' days')::interval
  from (values
    (s_west, crew[1], 'Wire & cable',       'THHN #12 copper, 500 ft spool (black / white / green)', 6, 'pcs', 1284.00, 6),
    (s_west, crew[2], 'Conduit & fittings', '3/4" EMT, 10 ft sticks',                                 120, 'pcs', 1068.00, 5),
    (s_west, crew[2], 'Devices',            '20A tamper-resistant duplex receptacle, white',           80, 'pcs', 312.00, 4),
    (s_riv,  crew[3], 'Devices',            '20A GFCI receptacle, tamper-resistant',                   24, 'pcs', 528.00, 3),
    (s_riv,  crew[3], 'Boxes',              '4" square box 2-1/8" deep with mud ring',                 150, 'pcs', 645.00, 3),
    (s_oak,  crew[4], 'Lighting',           '2x4 LED troffer, 4000K',                                  36, 'pcs', 3420.00, 2),
    (s_main, crew[5], 'Wire & cable',       'MC cable 12/2 aluminum, 250 ft coil',                     8, 'pcs', 1176.00, 2),
    (s_lin,  crew[6], 'Conduit & fittings', '3/4" EMT set-screw connectors (bag of 50)',               10, 'pcs', 189.50, 1),
    (s_main, crew[1], 'Devices',            'Single-pole switch 20A, white',                           60, 'pcs', 171.00, 1)
  ) as x(site, who, cat, nm, q, unit, price, ago)
  where x.site is not null;

  -- ---------------------------------------------------------------- 6. inspections + schedule
  delete from inspections where company_id = c and inspector in ('R. Alvarez', 'T. Nguyen');
  insert into inspections (company_id, job_site_id, type, inspection_date, inspection_time, inspector, status, assignee_ids)
  values (c, s_riv, 'Above ceiling', (now() at time zone tz)::date + 3, '09:00', 'R. Alvarez', 'scheduled', array[crew[1], crew[3]]),
         (c, s_oak, 'Final', (now() at time zone tz)::date + 6, '13:30', 'T. Nguyen', 'scheduled', array[crew[4]]);
  delete from schedule_crew where company_id = c and day = (now() at time zone tz)::date + 2;
  delete from schedule_sites where company_id = c and day = (now() at time zone tz)::date + 2;
  for i in 1..3 loop
    insert into schedule_sites (company_id, day, job_site_id, start_time, note, sent_at)
    values (c, (now() at time zone tz)::date + 2, sites[i], time '07:00', (array['Bring the lift. Ceiling grid is up.','Panel LP-2 terminations','Trim-out rooms 220-226'])[i], now())
    returning id into sch;
    insert into schedule_crew (schedule_id, company_id, day, user_id)
    values (sch, c, (now() at time zone tz)::date + 2, crew[2 * i - 1]), (sch, c, (now() at time zone tz)::date + 2, crew[2 * i]);
  end loop;

  -- ---------------------------------------------------------------- 7. bids
  insert into job_sites (company_id, name, client_name, address, status) values (c, 'Maple Avenue Fire Station', 'Keystone Builders', '55 Maple Avenue, Nutley, NJ', 'bid') returning id into s_bid1;
  insert into job_sites (company_id, name, client_name, address, status) values (c, 'Harbor View Apartments', 'Bayview Properties', '9 Harbor Drive, Bayonne, NJ', 'bid') returning id into s_bid2;
  insert into job_sites (company_id, name, client_name, address, status) values (c, 'Hillside Middle School Addition', 'Summit General Contractors', '140 Hill Road, Hillside, NJ', 'bid') returning id into s_bid3;
  insert into bids (company_id, job_site_id, gc_name, scope, due_at, status, amount, submitted_at) values
    (c, s_bid1, 'Keystone Builders', 'Power, lighting, fire alarm', (today + 5 + time '14:00') at time zone tz, 'estimating', null, null),
    (c, s_bid2, 'Bayview Properties', '48 units, house panels, site lighting', (today + 12 + time '12:00') at time zone tz, 'invited', null, null),
    (c, s_bid3, 'Summit General Contractors', 'New wing: panels, lighting, data rough-in', (today - 4 + time '14:00') at time zone tz, 'submitted', 218500, now() - interval '5 days');

  -- ---------------------------------------------------------------- 8. garage
  insert into garage_items (company_id, name, unit, category, qty, min_qty, location) values
    (c, '12/2 MC cable', '250 ft coil', 'Wire & cable', 6, 2, 'Shelf A'),
    (c, 'THHN #12 black', '500 ft spool', 'Wire & cable', 4, 2, 'Shelf A'),
    (c, '3/4" EMT', '10 ft stick', 'Conduit & fittings', 85, 30, 'Pipe rack'),
    (c, '3/4" EMT set-screw connector', 'box of 50', 'Conduit & fittings', 1, 3, 'Shelf B'),
    (c, '4" square box 2-1/8" deep', 'each', 'Boxes', 64, 25, 'Shelf B'),
    (c, '20A GFCI receptacle', 'each', 'Devices', 9, 10, 'Shelf C'),
    (c, '2x4 LED troffer', 'each', 'Lighting', 12, 4, 'Back wall');

  -- ---------------------------------------------------------------- 9. vehicles
  insert into vehicles (company_id, name, make_model, year, plate, driver_id, reg_expires, ins_expires, insp_expires)
    values (c, 'Van 1', 'Ford Transit 250', 2021, 'DEMO-01', crew[1], today + 140, today + 75, today + 24) returning id into v;
  insert into vehicle_services (vehicle_id, company_id, service_date, work, is_oil_change, odometer, shop, cost, added_by)
    values (v, c, today - 70, 'Oil and filter change', true, 48210, 'Main Street Auto', 89.95, crew[1]);
  insert into vehicle_expenses (vehicle_id, company_id, kind, expense_date, amount, gallons, vendor, added_by)
    values (v, c, 'fuel', today - 3, 71.40, 21.0, 'Gas station', crew[1]), (v, c, 'fuel', today - 10, 66.30, 19.5, 'Gas station', crew[1]);
  insert into vehicles (company_id, name, make_model, year, plate, driver_id, reg_expires, ins_expires, insp_expires)
    values (c, 'Van 2', 'Chevrolet Express 2500', 2019, 'DEMO-02', crew[3], today + 60, today + 200, today + 110) returning id into v;
  insert into vehicle_services (vehicle_id, company_id, service_date, work, is_oil_change, odometer, shop, cost, added_by)
    values (v, c, today - 120, 'Oil change, front brake pads', true, 73105, 'Main Street Auto', 312.00, crew[3]);

  -- ---------------------------------------------------------------- 10. crew chat
  insert into chat_channels (company_id, type, name, created_by) values (c, 'group', 'Crew', crew[1]) returning id into ch;
  insert into chat_channel_members (channel_id, user_id) select ch, unnest(crew) on conflict do nothing;
  insert into chat_messages (channel_id, sender_id, content, created_at) values
    (ch, crew[1], 'Panel LP-2 is in. Starting terminations tomorrow.', now() - interval '20 hours'),
    (ch, crew[3], 'We need two more boxes of 3/4 connectors at Riverside.', now() - interval '18 hours'),
    (ch, crew[4], 'Ceiling grid is up at Oak Street, we can hang fixtures.', now() - interval '15 hours');

  -- the wipe and rebuild write notifications / audit rows nobody needs
  delete from notifications where company_id = c;
end;
$function$;

CREATE OR REPLACE FUNCTION public.demo_reset()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  perform set_config('vt.wiping', '1', true);  -- from here on, any delete that touches a real company stops everything
  perform public.demo_reset_seeded();
  perform public.demo_fill();
  delete from job_sites where company_id = public.demo_company_id() and status = 'bid';  -- the bids go with them
  delete from bids where company_id = public.demo_company_id();
  delete from notifications where company_id = public.demo_company_id();
  perform public.demo_seed_clients();
  perform set_config('vt.wiping', '', true);
end $function$;

CREATE OR REPLACE FUNCTION public.demo_seed_clients()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare r record; c uuid; a uuid; u uuid; i int; k int; d date; s1 uuid; s2 uuid; e uuid; t timestamptz; em text; crew uuid[];
  first text[] := array['Tony','Marcus','Eddie','Victor','Sam','Ray','Omar','Pete','Nick','Hector','Leo','Frank'];
  last text[] := array['Bianchi','Hall','Novak','Reyes','Porter','Quinn','Haddad','Walsh','Russo','Mendez','Fischer','Doyle'];
begin
  delete from companies where id in (select company_id from client_accounts where sample);
  delete from site_leads where email like '%.example';
  delete from client_events where lead_id is null and account_id is null;

  for r in select * from (values
    -- company, contact, plan, crew, trial started (days ago), paid until (days from now), off?, last opened (hours ago), link
    ('Bright Wire Electric',   'Dana Brooks',   'pro',      5, 5,    null, false, 2,    'demo-bright'),
    ('Garden Power Co',        'Luis Prado',    'starter',  3, 12,   null, false, 110,  'demo-garden'),
    ('Palisade Electric LLC',  'Karen Whitman', 'business', 9, 60,   18,   false, 1,    'demo-palisade'),
    ('Hudson Volt Services',   'Rob Keane',     'pro',      6, 50,   -2,   false, 20,   'demo-hudson'),
    ('Ridgeway Electrical',    'Amir Shah',     'starter',  2, 15,   null, false, 30,   'demo-ridgeway'),
    ('Meadow Electric',        'Paul Greco',    'starter',  3, 24,   null, false, 190,  'demo-meadow'),
    ('Northside Wiring',       'Jen Castillo',  'pro',      4, 9,    null, true,  70,   'demo-northside'),
    ('Clover Electric',        'Mark Dunn',     'starter',  0, null, null, false, null, 'demo-clover')
  ) as x(company, contact, plan, crew, started, paid, off, seen, link)
  loop
    insert into companies (name, timezone, email, phone, bids_enabled) values (r.company, 'America/New_York', 'office@' || replace(r.link, 'demo-', '') || '.example', '(555) 010-01' || lpad((length(r.company) * 3)::text, 2, '0'), r.plan = 'business') returning id into c;
    insert into client_accounts (sample, company_id, contact_name, email, phone, plan, owner_token, crew_token, trial_started_at, trial_ends_at, paid_until, off_at, last_seen_at, created_at)
    values (true, c, r.contact, 'office@' || replace(r.link, 'demo-', '') || '.example', '(555) 010-01' || lpad((length(r.company) * 3)::text, 2, '0'), r.plan, r.link || '-owner', r.link || '-crew',
      now() - make_interval(days => r.started), now() - make_interval(days => r.started - 14), now() + make_interval(days => r.paid),
      case when r.off then now() - interval '1 day' end, now() - make_interval(hours => r.seen), now() - make_interval(days => coalesce(r.started, 0), hours => 5)) returning id into a;
    crew := '{}';
    for i in 1..r.crew loop
      k := (length(r.company) + i * 5) % 12 + 1; em := lower(first[k]) || i || '@' || r.link || '.crew.example';
      select id into u from auth.users where email = em;
      if u is null then
        u := gen_random_uuid();
        insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
        values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', em, '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', first[k] || ' ' || last[(k + i) % 12 + 1]), now(), now(), false);
      end if;
      insert into profiles (id, full_name, email) values (u, first[k] || ' ' || last[(k + i) % 12 + 1], em) on conflict (id) do update set full_name = excluded.full_name;
      insert into company_members (company_id, user_id, role, status) values (c, u, 'employee', 'active');
      crew := crew || u;
    end loop;

    -- jobs, hours and materials, so the app is not empty when one of these is opened
    if r.crew > 0 then
      insert into job_sites (company_id, name, client_name, address, status, estimated_hours, start_date) values (c, 'Birch Street Offices', 'Granite Builders', '14 Birch Street', 'active', 320, current_date - 10) returning id into s1;
      insert into job_sites (company_id, name, client_name, address, status, estimated_hours, start_date) values (c, 'Lakeview Townhomes', 'Bayview Properties', '200 Lakeview Road', 'active', 540, current_date - 8) returning id into s2;
      insert into job_site_assignments (company_id, job_site_id, employee_id) select c, j, m from unnest(array[s1, s2]) j, unnest(crew) m on conflict do nothing;
      for d in select x::date from generate_series(current_date - 7, current_date - 1, interval '1 day') x where extract(isodow from x) < 6 loop
        for i in 1..array_length(crew, 1) loop
          t := (d + time '07:00') at time zone 'America/New_York';
          insert into time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, status, employee_note)
          values (c, crew[i], case when (i + extract(day from d)::int) % 2 = 0 then s1 else s2 end, t, t + interval '8 hours 30 min', 'completed', (array['Rough-in, 1st floor', 'Pulled wire to the panel', 'Devices and plates'])[1 + (i + extract(day from d)::int) % 3]) returning id into e;
          insert into breaks (company_id, time_entry_id, employee_id, started_at, ended_at) values (c, e, crew[i], t + interval '5 hours', t + interval '5 hours 30 min');
        end loop;
      end loop;
      insert into materials (company_id, job_site_id, added_by, category_name, name, quantity, unit, price, clock_in) values
        (c, s1, crew[1], 'Wire & cable', 'MC cable 12/2, 250 ft coil', 4, 'pcs', 147.00, now() - interval '3 days'),
        (c, s2, crew[1], 'Devices', '20A tamper-resistant receptacle, white', 60, 'pcs', 3.90, now() - interval '2 days');
    end if;

    if r.paid is not null then
      insert into client_payments (account_id, paid_at, amount, method, plan, period_start, period_end, previous_paid_until, source) values
        (a, now() + make_interval(days => r.paid) - interval '2 months', plan_price(r.plan) / 2, 'Card', r.plan, now() + make_interval(days => r.paid) - interval '2 months', now() + make_interval(days => r.paid) - interval '1 month', null, 'demo'),
        (a, now() + make_interval(days => r.paid) - interval '1 month', plan_price(r.plan), 'Card', r.plan, now() + make_interval(days => r.paid) - interval '1 month', now() + make_interval(days => r.paid), now() + make_interval(days => r.paid) - interval '1 month', 'demo');
    end if;
    perform client_apply(a);
  end loop;

  insert into site_leads (name, email, company, phone, crew, plan, source, created_at) values
    ('Steve Marino', 'steve@marino-electric.example', 'Marino Electric', '(555) 010-0171', '6–20', 'pro', 'demo', now() - interval '3 hours'),
    ('Grace Kim', 'grace@sunrise-wiring.example', 'Sunrise Wiring', '(555) 010-0188', '1–5', null, 'demo', now() - interval '1 day');
  delete from notifications where company_id in (select company_id from client_accounts where sample);
  perform run_client_checks();
end $function$;

CREATE OR REPLACE FUNCTION public.delete_company(p_company uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare people uuid[];
begin
  if p_company = public.demo_company_id() then raise exception 'The demo company cannot be deleted'; end if;
  if not exists (select 1 from companies where id = p_company) then raise exception 'Company not found'; end if;
  perform set_config('vt.allow_delete', p_company::text, true);
  select array_agg(user_id) into people from company_members where company_id = p_company;
  delete from time_entries where company_id = p_company;  -- they block deleting job sites
  delete from companies where id = p_company;             -- everything else goes with it
  -- logins that belong to no other company
  delete from auth.users u where u.id = any(people)
    and not exists (select 1 from company_members m where m.user_id = u.id);
end $function$;

CREATE OR REPLACE FUNCTION public.create_company_and_owner(p_name text, p_timezone text DEFAULT 'UTC'::text, p_address text DEFAULT NULL::text, p_phone text DEFAULT NULL::text)
 RETURNS companies
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company public.companies;
begin
  if clients_demo() then raise exception 'Ask for a free trial on volttracking.app and we will open your company.'; end if;
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'company name is required';
  end if;

  insert into public.companies (name, timezone, address, phone)
  values (trim(p_name), coalesce(nullif(trim(p_timezone), ''), 'UTC'), p_address, p_phone)
  returning * into v_company;

  insert into public.company_members (company_id, user_id, role, status)
  values (v_company.id, auth.uid(), 'owner', 'active');

  perform public.write_audit(v_company.id, 'company.created', 'company',
    v_company.id, null, to_jsonb(v_company));

  return v_company;
end;
$function$;


-- ---------------------------------------------------------------- the administrator
alter table private.admin_sessions add column if not exists sees_real boolean not null default false;

create or replace function public.admin_real() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select sees_real from private.admin_sessions where user_id = auth.uid() and expires_at > now()), false) $$;
create or replace function public.assert_admin_for(p_account uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not exists (select 1 from client_accounts where id = p_account and (sample or admin_real())) then raise exception 'Company not found'; end if;
end $$;

create or replace function public.admin_login(p_user text, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v_login jsonb; v_own boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select value::jsonb into v_login from private.app_config where key = 'admin_login';
  v_own := coalesce((v_login ->> 'own')::boolean, false);
  if v_own and (select count(*) from private.admin_attempts where at > now() - interval '15 minutes') >= 10 then
    raise exception 'Too many wrong passwords. Try again in 15 minutes.';
  end if;
  if v_login is not null and lower(trim(p_user)) = v_login ->> 'user' and crypt(coalesce(p_password, ''), v_login ->> 'hash') = v_login ->> 'hash' then
    delete from private.admin_sessions where expires_at < now();
    insert into private.admin_sessions (user_id, sees_real) values (auth.uid(), v_own)
      on conflict (user_id) do update set expires_at = excluded.expires_at, sees_real = excluded.sees_real;
    return true;
  end if;
  insert into private.admin_attempts default values;
  perform pg_sleep(0.5);
  return false;
end $$;

-- Sets the administrator's own password. Needs the one-time code (kept as a hash in 'admin_setup'), or, later, the old password.
create or replace function public.admin_set_password(p_code text, p_old text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_login jsonb; v_code text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if (select count(*) from private.admin_attempts where at > now() - interval '15 minutes') >= 10 then raise exception 'Too many wrong tries. Try again in 15 minutes.'; end if;
  if char_length(coalesce(p_new, '')) < 10 then raise exception 'Use at least 10 characters.'; end if;
  if lower(p_new) ~ '(admin|volttrack|password|12345)' then raise exception 'That is too easy to guess. Choose something else.'; end if;
  select value into v_code from private.app_config where key = 'admin_setup';
  select value::jsonb into v_login from private.app_config where key = 'admin_login';
  if p_code is not null then
    if v_code is null or encode(digest(p_code, 'sha256'), 'hex') <> v_code then raise exception 'This link was already used. Sign in with your password.'; end if;
  elsif not (admin_real() and crypt(coalesce(p_old, ''), v_login ->> 'hash') = v_login ->> 'hash') then
    raise exception 'The old password is wrong.';
  end if;
  insert into private.app_config (key, value) values ('admin_login', jsonb_build_object('user', 'admin', 'own', true, 'hash', crypt(p_new, gen_salt('bf', 10)))::text)
    on conflict (key) do update set value = excluded.value;
  delete from private.app_config where key = 'admin_setup';
  delete from private.admin_sessions where user_id is not null;  -- everybody signs in again
  insert into private.admin_sessions (user_id, sees_real) values (auth.uid(), true);
end $$;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_real boolean := admin_real();
begin
  perform assert_admin();
  perform client_apply(id) from client_accounts where v_real or sample;
  return jsonb_build_object('demo', not v_real, 'now', now(),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'sample', a.sample, 'company', c.name, 'contact', a.contact_name, 'email', a.email, 'phone', a.phone, 'plan', a.plan, 'price', plan_price(a.plan),
        'status', s.status, 'locked', s.locked, 'ends_at', s.ends_at, 'locks_at', s.locks_at, 'trial_started_at', a.trial_started_at, 'trial_days', a.trial_days, 'paid_until', a.paid_until,
        'discount', a.discount_percent, 'next_amount', client_amount(a), 'owner_token', a.owner_token, 'crew_token', a.crew_token, 'last_seen_at', a.last_seen_at, 'created_at', a.created_at,
        'workers', (select count(*) from company_members m where m.company_id = a.company_id and m.role = 'employee' and m.status in ('active', 'locked')),
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'paid_at', p.paid_at, 'amount', p.amount, 'method', p.method, 'plan', p.plan,
            'period_start', p.period_start, 'period_end', p.period_end, 'source', p.source) order by p.paid_at desc), '[]') from client_payments p where p.account_id = a.id)
      ) order by a.created_at desc), '[]') from client_accounts a join companies c on c.id = a.company_id cross join lateral client_state(a) s where v_real or a.sample),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'created_at', l.created_at, 'name', l.name, 'email', l.email, 'company', l.company, 'phone', l.phone,
        'crew', l.crew, 'plan', l.plan) order by l.created_at desc), '[]')
      from site_leads l where (l.email not like '%.example') = v_real and l.dismissed_at is null and coalesce(l.source, '') <> 'website-package' and not exists (select 1 from client_accounts a where a.lead_id = l.id)),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]') from
      (select id, account_id, audience, kind, title, message, read_at, created_at from client_events ev where event_real(ev.account_id, ev.lead_id) = v_real order by created_at desc limit 60) e),
    'unread', (select count(*) from client_events where audience = 'admin' and read_at is null and event_real(account_id, lead_id) = v_real),
    'month_income', (select coalesce(sum(amount), 0) from client_payments join client_accounts ca on ca.id = account_id where ca.sample <> v_real and date_trunc('month', paid_at at time zone 'America/New_York') = date_trunc('month', now() at time zone 'America/New_York')));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_approve(p_lead uuid, p_plan text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l site_leads; v_company uuid; v_id uuid; v_plan text;
begin
  perform assert_admin();
  select * into l from site_leads where id = p_lead for update;
  if not found then raise exception 'Request not found'; end if;
  if exists (select 1 from client_accounts where lead_id = l.id) then raise exception 'This request is already approved'; end if;
  if real_lead(l.id) <> admin_real() then raise exception 'Request not found'; end if;
  v_plan := lower(coalesce(p_plan, l.plan, 'starter'));
  if plan_price(v_plan) is null then v_plan := 'starter'; end if;
  insert into companies (name, timezone, email, phone) values (coalesce(nullif(l.company, ''), l.name), 'America/New_York', l.email, l.phone) returning id into v_company;
  insert into client_accounts (sample, company_id, lead_id, contact_name, email, phone, crew_size, plan) values (not real_lead(l.id), v_company, l.id, l.name, l.email, l.phone, l.crew, v_plan) returning id into v_id;
  perform client_apply(v_id);
  if real_lead(l.id) then perform client_event(v_id, 'client', 'welcome', 'first', 'VoltTracking is ready for ' || coalesce(nullif(l.company, ''), l.name), 'Your 14 free days start when you open the app for the first time.'); end if;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_dismiss(p_lead uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_admin();
  if real_lead(p_lead) <> admin_real() then raise exception 'Request not found'; end if;
  update site_leads set dismissed_at = now() where id = p_lead;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_mark_read()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform assert_admin(); update client_events set read_at = now() where read_at is null and event_real(account_id, lead_id) = admin_real(); end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_access(p_account uuid, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a client_accounts;
begin
  perform assert_admin_for(p_account);
  if p_on is null then raise exception 'On or off?'; end if;
  update client_accounts set off_at = case when p_on then null else coalesce(off_at, now()) end where id = p_account returning * into a;
  if not found then raise exception 'Company not found'; end if;
  if p_on and (select s.locked from client_state(a) s) then perform admin_add_days(p_account, 7); end if;
  perform client_apply(p_account);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_add_days(p_account uuid, p_days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_admin_for(p_account);
  if p_days is null or p_days not between 1 and 90 then raise exception 'Choose 1 to 90 days'; end if;
  update client_accounts set
    paid_until = case when paid_until is not null then greatest(paid_until, now()) + make_interval(days => p_days) end,
    trial_ends_at = case when paid_until is null and trial_ends_at is not null then greatest(trial_ends_at, now()) + make_interval(days => p_days) else trial_ends_at end,
    trial_days = case when trial_started_at is null then least(trial_days + p_days, 365) else trial_days end
  where id = p_account;
  if not found then raise exception 'Company not found'; end if;
  perform client_apply(p_account);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_plan(p_account uuid, p_plan text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_admin_for(p_account);
  if plan_price(p_plan) is null then raise exception 'Unknown plan'; end if;
  if exists (select 1 from client_accounts a join company_billing b on b.company_id = a.company_id where a.id = p_account and b.stripe_subscription_id is not null and b.status in ('active', 'trialing', 'past_due') and not b.cancel_at_period_end) then
    raise exception 'This company pays by card. Change the plan in Stripe first.';
  end if;
  update client_accounts set plan = p_plan where id = p_account;
  if not found then raise exception 'Company not found'; end if;
  perform client_apply(p_account);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_discount(p_account uuid, p_percent integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_admin_for(p_account);
  if p_percent is null or p_percent not between 0 and 100 then raise exception 'Choose 0 to 100 percent'; end if;
  update client_accounts set discount_percent = p_percent where id = p_account;
  if not found then raise exception 'Company not found'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_record_payment(p_account uuid, p_amount numeric, p_method text, p_months integer DEFAULT 1)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform assert_admin_for(p_account);
  perform client_pay(p_account, p_amount, coalesce(nullif(left(trim(p_method), 40), ''), 'Card'), p_months, 'manual');
end $function$;

CREATE OR REPLACE FUNCTION public.admin_undo_payment(p_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p client_payments;
begin
  perform assert_admin();
  select * into p from client_payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  perform assert_admin_for(p.account_id);
  if p.source <> 'manual' then raise exception 'A card payment cannot be deleted here'; end if;
  if exists (select 1 from client_payments q where q.account_id = p.account_id and q.paid_at > p.paid_at) then raise exception 'Only the newest payment can be deleted'; end if;
  delete from client_payments where id = p.id;
  update client_accounts set paid_until = p.previous_paid_until where id = p.account_id;
  perform client_apply(p.account_id);
end $function$;


-- A company the administrator found himself, for example on the phone.
create or replace function public.admin_add_client(p_company text, p_name text, p_email text, p_phone text, p_plan text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_lead uuid;
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Set your own password first'; end if;
  if trim(coalesce(p_company, '')) = '' or trim(coalesce(p_name, '')) = '' then raise exception 'Enter the company and the owner''s name'; end if;
  if lower(trim(coalesce(p_email, ''))) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or lower(trim(p_email)) like '%.example' then raise exception 'Enter a valid email'; end if;
  insert into site_leads (name, email, company, phone, plan, source) values (trim(p_name), lower(trim(p_email)), trim(p_company), nullif(trim(p_phone), ''), p_plan, 'admin') returning id into v_lead;
  return admin_approve(v_lead, p_plan);
end $$;

CREATE OR REPLACE FUNCTION public.lead_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce(new.source, '') not in ('website-package', 'admin') then
    insert into client_events (lead_id, kind, title, message) values (new.id, 'new_request', coalesce(nullif(new.company, ''), new.name) || ' wants a free trial', new.name || ', ' || new.email);
  end if;
  return new;
exception when others then return new;
end $function$;


-- ---------------------------------------------------------------- people of real companies: name + PIN
create table if not exists public.client_people (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.client_accounts(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'employee')),
  name text not null,
  pin_hash text,
  email text,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists client_people_name on public.client_people (account_id, role, lower(name));
alter table public.client_people enable row level security;
revoke all on public.client_people from public, anon, authenticated;

create or replace function public.client_opened(p_account uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts; v_name text := p_name;
begin
  select * into a from client_accounts where id = p_account for update;
  if a.trial_started_at is null then   -- the first person to open the app starts the 14 days
    update client_accounts set trial_started_at = now(), trial_ends_at = now() + make_interval(days => trial_days) where id = a.id;
    perform client_event(a.id, 'admin', 'trial_started', 'first', (select name from companies where id = a.company_id) || ' started the free trial', v_name || ' opened the app for the first time.');
  end if;
  update client_accounts set last_seen_at = now() where id = a.id;
  perform client_apply(a.id);
end $$;

CREATE OR REPLACE FUNCTION public.client_join(p_token text, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a client_accounts; v_role text; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Sign out first, then open the link again'; end if;
  if v_name = '' then raise exception 'Please enter your name'; end if;
  select * into a from client_accounts where p_token <> '' and p_token in (owner_token, crew_token) for update;
  if not found then raise exception 'This link does not work. Ask your company for a new one.'; end if;
  v_role := case when a.owner_token = p_token then 'owner' else 'employee' end;

  if not a.sample then raise exception 'Reload the page and open the link again'; end if;
  perform client_opened(a.id, v_name);

  update profiles set full_name = v_name where id = auth.uid();
  delete from company_members where user_id = auth.uid() and company_id <> a.company_id;  -- a phone belongs to one company
  insert into company_members (company_id, user_id, role, status) values (a.company_id, auth.uid(), v_role, 'active')
    on conflict (company_id, user_id) do update set role = excluded.role, status = 'active';
  if v_role = 'employee' then
    insert into job_site_assignments (company_id, job_site_id, employee_id)
      select a.company_id, j.id, auth.uid() from job_sites j where j.company_id = a.company_id and j.status in ('planned', 'active', 'paused')
      on conflict (job_site_id, employee_id) do nothing;
  end if;
  return v_role;
end $function$;


create or replace function public.clean_name(p text) returns text language sql immutable as $$ select left(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), 80) $$;
create or replace function public.plan_workers(p_plan text) returns int language sql immutable as $$ select case p_plan when 'starter' then 10 when 'pro' then 25 end $$;

-- Is this name already on the link? (called by client-login only)
create or replace function public.client_find(p_token text, p_name text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('known', p.id is not null, 'pin', p.pin_hash is not null)
  from client_accounts a left join client_people p on p.account_id = a.id and lower(p.name) = lower(clean_name(p_name))
    and p.role = case when a.owner_token = p_token then 'owner' else 'employee' end
  where p_token <> '' and p_token in (a.owner_token, a.crew_token) and not a.sample $$;

-- Right PIN: who it is. Five wrong ones close this name for 15 minutes.
create or replace function public.client_enter(p_token text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a client_accounts; p client_people; m company_members;
begin
  if coalesce(p_pin, '') !~ '^\d{4}$' then return jsonb_build_object('error', 'The PIN has 4 digits.'); end if;
  select * into a from client_accounts where p_token <> '' and p_token in (owner_token, crew_token) and not sample;
  if not found then return jsonb_build_object('error', 'This link does not work. Ask your company for a new one.'); end if;
  select * into p from client_people where account_id = a.id and lower(name) = lower(clean_name(p_name))
    and role = case when a.owner_token = p_token then 'owner' else 'employee' end for update;
  if not found then return jsonb_build_object('error', 'We do not know this name yet.'); end if;
  if p.locked_until > now() then return jsonb_build_object('error', 'Too many wrong PINs. Try again in 15 minutes.'); end if;
  if p.pin_hash is null then
    update client_people set pin_hash = crypt(p_pin, gen_salt('bf')) where id = p.id;   -- the owner reset it
  elsif crypt(p_pin, p.pin_hash) <> p.pin_hash then
    update client_people set fails = case when fails >= 4 then 0 else fails + 1 end, locked_until = case when fails >= 4 then now() + interval '15 minutes' end where id = p.id;
    return jsonb_build_object('error', 'Wrong PIN.');
  end if;
  update client_people set fails = 0, locked_until = null where id = p.id;
  select * into m from company_members where company_id = a.company_id and user_id = p.user_id;
  if not found or m.status not in ('active', 'locked') then return jsonb_build_object('error', 'You are not on this crew anymore. Talk to your boss.'); end if;
  perform client_opened(a.id, p.name);
  return jsonb_build_object('user_id', p.user_id);
end $$;

-- Somebody new. The login was just made by client-login.
create or replace function public.client_add_person(p_token text, p_name text, p_pin text, p_email text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a client_accounts; v_role text; v_name text := clean_name(p_name); v_mail text := lower(nullif(trim(p_email), ''));
begin
  if v_name = '' then return jsonb_build_object('error', 'Please enter your name.'); end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return jsonb_build_object('error', 'The PIN has 4 digits.'); end if;
  if v_mail is not null and v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return jsonb_build_object('error', 'Please enter a valid email, or leave it empty.'); end if;
  select * into a from client_accounts where p_token <> '' and p_token in (owner_token, crew_token) and not sample for update;
  if not found then return jsonb_build_object('error', 'This link does not work. Ask your company for a new one.'); end if;
  v_role := case when a.owner_token = p_token then 'owner' else 'employee' end;
  if exists (select 1 from client_people where account_id = a.id and role = v_role and lower(name) = lower(v_name)) then return jsonb_build_object('error', 'This name is already used. Enter your PIN.'); end if;
  if v_role = 'employee' and (select count(*) from company_members where company_id = a.company_id and role = 'employee' and status in ('active', 'locked')) >= plan_workers(a.plan) then
    return jsonb_build_object('error', 'This crew is full. Your boss can change the plan.');
  end if;
  if v_role = 'owner' and v_mail is null and not exists (select 1 from client_people where account_id = a.id and role = 'owner') then v_mail := a.email; end if;
  insert into profiles (id, full_name) values (p_user, v_name) on conflict (id) do update set full_name = excluded.full_name;
  insert into client_people (account_id, user_id, role, name, pin_hash, email) values (a.id, p_user, v_role, v_name, crypt(p_pin, gen_salt('bf')), v_mail);
  perform client_opened(a.id, v_name);
  insert into company_members (company_id, user_id, role, status) values (a.company_id, p_user, v_role, 'active');
  if v_role = 'employee' then
    insert into job_site_assignments (company_id, job_site_id, employee_id)
      select a.company_id, js.id, p_user from job_sites js where js.company_id = a.company_id and js.status in ('planned', 'active', 'paused') on conflict (job_site_id, employee_id) do nothing;
  end if;
  return jsonb_build_object('user_id', p_user);
end $$;

-- For the owner: the link for the crew, and a new PIN for somebody who forgot it.
create or replace function public.client_crew_link() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('token', a.crew_token, 'limit', plan_workers(a.plan),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'pin', p.pin_hash is not null) order by p.name), '[]')
      from client_people p join company_members cm on cm.user_id = p.user_id and cm.company_id = a.company_id and cm.status = 'active' where p.account_id = a.id and p.role = 'employee'))
  from client_accounts a join company_members m on m.company_id = a.company_id
  where m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active' limit 1 $$;
create or replace function public.client_reset_pin(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update client_people p set pin_hash = null, fails = 0, locked_until = null from client_accounts a
    where a.id = p.account_id and p.user_id = p_user and p.role = 'employee' and is_company_owner(a.company_id);
  if not found then raise exception 'Not allowed'; end if;
end $$;
create or replace function public.admin_reset_pins(p_account uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin_for(p_account);
  update client_people set pin_hash = null, fails = 0, locked_until = null where account_id = p_account and role = 'owner';
end $$;

-- Where mail for a person goes: the address they gave, otherwise their own login address.
create or replace function public.notification_email(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(p.email, '') from client_people p where p.user_id = p_user),
    (select u.email from auth.users u where u.id = p_user and not coalesce(u.is_anonymous, false)
      and u.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and u.email not like '%.example')) $$;

CREATE OR REPLACE FUNCTION public.client_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a client_accounts; m company_members; s record;
begin
  select cm.* into m from company_members cm where cm.user_id = auth.uid() and cm.status in ('active', 'locked') order by cm.created_at limit 1;
  if not found then return null; end if;
  select * into a from client_accounts where company_id = m.company_id;
  if not found then return null; end if;
  perform client_apply(a.id);
  if a.last_seen_at is null or a.last_seen_at < now() - interval '5 minutes' then update client_accounts set last_seen_at = now() where id = a.id; end if;
  select * into a from client_accounts where id = a.id;
  select * into s from client_state(a);
  return jsonb_build_object('company', (select name from companies where id = a.company_id), 'role', m.role, 'status', s.status, 'locked', s.locked,
    'demo', a.sample)
    || case when m.role = 'owner' then jsonb_build_object('company_id', a.company_id, 'reason', case when a.off_at is not null then 'off' when a.paid_until is not null then 'payment' else 'trial' end, 'plan', a.plan, 'amount', client_amount(a), 'full_price', plan_price(a.plan), 'ends_at', s.ends_at, 'locks_at', s.locks_at) else '{}'::jsonb end;
end $function$;

CREATE OR REPLACE FUNCTION public.client_link(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('company', c.name, 'role', case when a.owner_token = p_token then 'owner' else 'employee' end, 'demo', a.sample)
  from client_accounts a join companies c on c.id = a.company_id
  where p_token <> '' and p_token in (a.owner_token, a.crew_token) $function$;

CREATE OR REPLACE FUNCTION public.client_pay_demo()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a client_accounts;
begin
  select ca.* into a from client_accounts ca join company_members m on m.company_id = ca.company_id
    where m.user_id = auth.uid() and m.role = 'owner' and m.status in ('active', 'locked') order by m.created_at limit 1;
  if not found then raise exception 'Only the owner can pay'; end if;
  if not a.sample then raise exception 'Not allowed'; end if;
  perform client_pay(a.id, client_amount(a), 'Card', 1, 'demo');
end $function$;


-- ---------------------------------------------------------------- card payments (function billing, only with its own key)
create or replace function public.client_checkout(p_company uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('plan', a.plan, 'email', a.email,
    'percent', greatest(a.discount_percent, case when exists (select 1 from client_payments p where p.account_id = a.id) then 0 else 50 end))
  from client_accounts a where a.company_id = p_company and not a.sample $$;
create or replace function public.client_paid_card(p_company uuid, p_invoice text, p_amount numeric, p_months int, p_customer text, p_subscription text) returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts;
begin
  select * into a from client_accounts where company_id = p_company and not sample for update;
  if not found then raise exception 'Not a client company'; end if;
  if exists (select 1 from client_payments where stripe_invoice = p_invoice) then return; end if;  -- Stripe tells us more than once
  perform client_pay(a.id, p_amount, 'Card', p_months, 'stripe');
  update client_payments set stripe_invoice = p_invoice where id = (select id from client_payments where account_id = a.id and source = 'stripe' and stripe_invoice is null order by paid_at desc limit 1);
  update company_billing set stripe_customer_id = coalesce(p_customer, stripe_customer_id), stripe_subscription_id = coalesce(p_subscription, stripe_subscription_id), cancel_at_period_end = false where company_id = p_company;
end $$;

create or replace function public.client_card_failed(p_subscription text, p_invoice text) returns void
language sql security definer set search_path = public as $$
  select client_event(a.id, 'admin', 'payment_failed', p_invoice, c.name || ': the card payment failed', 'Stripe will try the card again.')
  from company_billing b join client_accounts a on a.company_id = b.company_id join companies c on c.id = a.company_id
  where b.stripe_subscription_id = p_subscription and not a.sample $$;

-- ---------------------------------------------------------------- AI: the demo's small allowance is not for real clients
create table if not exists public.client_ai_spend (company_id uuid references public.companies(id) on delete cascade, month date, usd numeric not null default 0, primary key (company_id, month));
alter table public.client_ai_spend enable row level security;
revoke all on public.client_ai_spend from public, anon, authenticated;
-- Ask Volt a month, in US dollars of our own AI cost. null = not a real client (the demo rules apply).
create or replace function public.client_ai(p_company uuid, p_add numeric default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a client_accounts; v numeric; v_month date := date_trunc('month', now())::date;
begin
  select * into a from client_accounts where company_id = p_company and not sample;
  if not found then return null; end if;
  insert into client_ai_spend (company_id, month, usd) values (p_company, v_month, greatest(p_add, 0))
    on conflict (company_id, month) do update set usd = client_ai_spend.usd + greatest(p_add, 0) returning usd into v;
  return jsonb_build_object('left', case a.plan when 'starter' then 10 when 'pro' then 20 else 40 end - v,
    'questions', case a.plan when 'starter' then 30 when 'pro' then 100 end);
end $$;

-- ---------------------------------------------------------------- email: reminders to clients, news to the administrator
create or replace function public.deliver_client_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if new.account_id is null or not event_real(new.account_id, null) then return new; end if;
  if not (new.audience = 'client' or new.kind in ('trial_started', 'trial_ending', 'inactive', 'payment_failed')) then return new; end if;
  select value into v_url from private.app_config where key = 'notify_url';
  select value into v_secret from private.app_config where key = 'notify_secret';
  perform net.http_post(url := v_url, body := jsonb_build_object('action', 'client_event', 'id', new.id, 'secret', v_secret),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000);
  return new;
exception when others then
  raise warning 'client event % not emailed: %', new.id, sqlerrm;
  return new;
end $$;
drop trigger if exists trg_client_events_mail on public.client_events;
create trigger trg_client_events_mail after insert on public.client_events for each row execute function public.deliver_client_event();

-- ---------------------------------------------------------------- who may call what
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('real_company','event_real','guard_real_company','guard_real_person','demo_reset_base','demo_reset','demo_seed_clients','delete_company','create_company_and_owner','admin_real','assert_admin_for','admin_login','admin_set_password',
     'admin_overview','admin_approve','admin_dismiss','admin_mark_read','admin_set_access','admin_add_days','admin_set_plan','admin_set_discount','admin_record_payment','admin_undo_payment','admin_add_client','admin_reset_pins',
     'client_opened','client_join','client_find','client_enter','client_add_person','client_crew_link','client_reset_pin','notification_email','client_access','client_link','client_pay_demo','client_checkout','client_paid_card','client_card_failed','client_ai','deliver_client_event','lead_event')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('create_company_and_owner','admin_login','admin_set_password','admin_overview','admin_approve','admin_dismiss','admin_mark_read','admin_set_access','admin_add_days','admin_set_plan','admin_set_discount','admin_record_payment','admin_undo_payment','admin_add_client','admin_reset_pins',
      'client_join','client_crew_link','client_reset_pin','client_access','client_link','client_pay_demo') then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = 'client_link' then execute format('grant execute on function %s to anon', f.sig); end if;
    if f.proname in ('client_find','client_enter','client_add_person','client_checkout','client_paid_card','client_card_failed','client_ai','delete_company','notification_email','real_company') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
