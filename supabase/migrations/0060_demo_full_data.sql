-- ============================================================================
-- Demo only: a fuller made-up company, so no page of the demo looks empty.
--   demo_fill()           more weeks of hours, materials, bids, punch lists, garage, vans, chat
--   demo_fill_employee()  hours, timesheets, materials, van and schedule for a visitor who opens the Employee side
--   demo_refresh_shifts() keeps "on the clock now" believable at any time of the day
-- Everything here is made up. Runs at the end of demo_reset().
-- This file only adds to the demo that is there now; the next nightly reset rebuilds it all.
-- ============================================================================

-- One worker, one week of finished shifts (weekdays before p_until) + the timesheet.
create or replace function public.demo_seed_week(p_company uuid, p_user uuid, p_week date, p_until date, p_sites uuid[], p_i int, p_status text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare tz text := 'America/New_York'; d date; t_in timestamptz; t_out timestamptz; e uuid; mins int := 0; doy int; ow uuid;
begin
  if exists (select 1 from timesheets where company_id = p_company and employee_id = p_user and week_start = p_week) then return; end if;
  for d in select generate_series(p_week, p_week + 4, interval '1 day')::date loop
    exit when d >= p_until;
    doy := extract(doy from d)::int;
    t_in := (d + time '07:00' + ((p_i % 3) * interval '15 min')) at time zone tz;
    t_out := t_in + interval '8 hours 30 min' + ((p_i * 5 + doy) % 4) * interval '15 min' + case when (p_i + doy) % 5 = 0 then interval '1 hour' else interval '0' end;
    insert into time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, status, employee_note)
    values (p_company, p_user, p_sites[1 + (p_i * 2 + doy) % array_length(p_sites, 1)], t_in, t_out, 'completed',
      (array['Rough-in, 2nd floor classrooms','Pulled wire to panel LP-2','Set boxes and mud rings','Trim-out: devices and plates','Hung light fixtures, east wing','Fire alarm devices','Bent and hung 3/4" EMT','Panel terminations and labels'])[1 + (p_i + doy) % 8])
    returning id into e;
    insert into breaks (company_id, time_entry_id, employee_id, started_at, ended_at)
    values (p_company, e, p_user, t_in + interval '5 hours', t_in + interval '5 hours 30 min');
    mins := mins + extract(epoch from t_out - t_in)::int / 60 - 30;
  end loop;
  if mins > 0 and p_status is not null then
    select user_id into ow from company_members where company_id = p_company and role = 'owner' order by created_at limit 1;
    insert into timesheets (company_id, employee_id, week_start, week_end, regular_minutes, overtime_minutes, status, submitted_at, reviewed_at, reviewed_by)
    values (p_company, p_user, p_week, p_week + 6, least(mins, 2400), greatest(mins - 2400, 0), p_status,
            (p_week + 4 + time '17:00') at time zone tz, case when p_status = 'approved' then (p_week + 5 + time '09:00') at time zone tz end, case when p_status = 'approved' then ow end);
  end if;
end $$;
revoke all on function public.demo_seed_week(uuid, uuid, date, date, uuid[], int, text) from public, anon, authenticated;

-- Open shifts of the made-up crew never get older than a few hours.
create or replace function public.demo_refresh_shifts() returns void
language sql security definer set search_path = public as $$
  with a as (
    select t.id, row_number() over (order by p.full_name) rn
    from time_entries t join profiles p on p.id = t.employee_id
    where t.company_id = public.demo_company_id() and t.status = 'active' and p.email like '%@crew.volttrack-demo.example'
      and t.clock_in < now() - interval '7 hours')
  update time_entries t set clock_in = now() - interval '2 hours' - a.rn * interval '13 minutes' from a where a.id = t.id;
$$;
revoke all on function public.demo_refresh_shifts() from public, anon, authenticated;

create or replace function public.demo_fill() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  c uuid := public.demo_company_id(); tz text := 'America/New_York'; today date := (now() at time zone 'America/New_York')::date;
  wk date := date_trunc('week', now() at time zone 'America/New_York')::date;
  crew uuid[]; s_west uuid; s_riv uuid; s_oak uuid; s_lin uuid; s_main uuid; s_ced uuid; b1 uuid; b2 uuid; b3 uuid; lost uuid;
  sites uuid[]; k int; i int; d date; sch uuid; v uuid; p uuid; ch uuid; g record;
begin
  select array_agg(m.user_id order by array_position(array['Mike Torres','Jake Sullivan','Carlos Rivera','Danny Kowalski','Luis Ortega','Ryan Mitchell'], pr.full_name))
    into crew from company_members m join profiles pr on pr.id = m.user_id
    where m.company_id = c and pr.email like '%@crew.volttrack-demo.example';
  select id into s_west from job_sites where company_id = c and name = 'Westfield Elementary';
  select id into s_riv  from job_sites where company_id = c and name = 'Riverside High School';
  select id into s_oak  from job_sites where company_id = c and name = 'Oak Street Medical Office';
  select id into s_lin  from job_sites where company_id = c and name = 'Lincoln Elementary Gym';
  select id into s_main from job_sites where company_id = c and name = 'Main Street Retail Center';
  select id into s_ced  from job_sites where company_id = c and name = 'Cedar Grove Library';
  select id into b1 from job_sites where company_id = c and name = 'Maple Avenue Fire Station';
  select id into b2 from job_sites where company_id = c and name = 'Harbor View Apartments';
  select id into b3 from job_sites where company_id = c and name = 'Hillside Middle School Addition';
  sites := array[s_west, s_riv, s_west, s_lin, s_riv, s_oak, s_lin, s_main, s_west, s_ced];

  update companies set name = 'VoltTracking Demo', email = 'office@volttracking-demo.example' where id = c;
  update job_sites set start_date = today - 90 where id in (s_west, s_riv);
  update job_sites set start_date = today - 60 where id in (s_oak, s_lin, s_main);
  update job_sites set status = 'active', start_date = today - 40 where id = s_ced;

  -- hours: four more weeks behind the two that are already there
  for k in 2..5 loop
    for i in 1..array_length(crew, 1) loop
      perform public.demo_seed_week(c, crew[i], wk - 7 * k, today, sites, i + k, 'approved');
    end loop;
  end loop;
  -- the library was only planned: give it a crew and this/last week's hours
  insert into job_site_assignments (company_id, job_site_id, employee_id)
    select c, s_ced, x from unnest(array[crew[2], crew[5]]) x on conflict do nothing;

  -- materials: more of them, on every site, dated when they were bought
  update materials set created_at = clock_in where company_id = c;
  insert into materials (company_id, job_site_id, added_by, category_name, name, quantity, unit, price, clock_in, created_at)
  select c, x.site, x.who, x.cat, x.nm, x.q, 'pcs', x.price, now() - x.ago * interval '1 day', now() - x.ago * interval '1 day'
  from (values
    (s_west, crew[1], 'Conduit & fittings', '1" EMT, 10 ft sticks', 60, 13.40, 9),
    (s_west, crew[2], 'Lighting', '2x2 LED flat panel, 4000K', 48, 62.00, 12),
    (s_west, crew[4], 'Boxes', '4" square box with bracket', 100, 3.85, 15),
    (s_riv,  crew[3], 'Wire & cable', 'THHN #10 copper, 500 ft spool', 5, 268.00, 8),
    (s_riv,  crew[1], 'Lighting', 'LED high bay, 150W', 24, 118.00, 11),
    (s_riv,  crew[5], 'Conduit & fittings', '3/4" EMT, 10 ft sticks', 90, 8.90, 18),
    (s_oak,  crew[4], 'Devices', 'Hospital grade duplex receptacle, 20A', 42, 11.75, 7),
    (s_oak,  crew[2], 'Wire & cable', 'MC cable 12/2, 250 ft coil', 6, 147.00, 13),
    (s_lin,  crew[6], 'Lighting', 'LED gym fixture with wire guard', 18, 214.00, 6),
    (s_lin,  crew[3], 'Wire & cable', 'THHN #12 copper, 500 ft spool', 4, 214.00, 10),
    (s_main, crew[5], 'Boxes', '1-gang old work box', 75, 2.40, 5),
    (s_main, crew[1], 'Lighting', 'LED downlight 6", 3000K', 40, 21.50, 9),
    (s_ced,  crew[2], 'Conduit & fittings', '3/4" EMT, 10 ft sticks', 50, 8.90, 4),
    (s_ced,  crew[5], 'Lighting', 'LED linear pendant, 4 ft', 16, 156.00, 3),
    (b1, crew[1], 'Lighting', 'Estimate: apparatus bay LED high bays', 14, 132.00, 3),
    (b2, crew[1], 'Wire & cable', 'Estimate: NM-B 12/2, 250 ft coil', 96, 118.00, 2),
    (b3, crew[1], 'Devices', 'Estimate: receptacles and plates, new wing', 210, 4.60, 9)
  ) as x(site, who, cat, nm, q, price, ago);

  -- bids: won and lost ones this year, and a due date close by
  insert into bids (company_id, job_site_id, gc_name, scope, due_at, status, amount, submitted_at, decided_at) values
    (c, s_west, 'Summit General Contractors', 'Classroom wing: power, lighting, fire alarm', now() - interval '100 days', 'won', 185000, now() - interval '101 days', greatest(date_trunc('year', now()) + interval '1 hour', now() - interval '92 days')),
    (c, s_riv, 'Harbor Construction Group', 'Gym and labs: lighting and panels', now() - interval '98 days', 'won', 142000, now() - interval '99 days', greatest(date_trunc('year', now()) + interval '1 hour', now() - interval '91 days')),
    (c, s_lin, 'Summit General Contractors', 'Gym lighting and controls', now() - interval '70 days', 'won', 96000, now() - interval '71 days', greatest(date_trunc('year', now()) + interval '1 hour', now() - interval '61 days'))
  on conflict do nothing;
  insert into job_sites (company_id, name, client_name, address, status) values (c, 'Park Avenue Dental', 'Bayview Properties', '88 Park Avenue, Rutherford, NJ', 'archived') returning id into lost;
  insert into bids (company_id, job_site_id, gc_name, scope, due_at, status, amount, submitted_at, decided_at)
    values (c, lost, 'Bayview Properties', 'Fit-out: 6 rooms, lighting and data', now() - interval '40 days', 'lost', 38400, now() - interval '41 days', greatest(date_trunc('year', now()) + interval '1 hour', now() - interval '30 days'));
  update bids set amount = 124000, due_at = (today + 2 + time '14:00') at time zone tz where job_site_id = b1;
  update bids set amount = 312000, status = 'estimating' where job_site_id = b2;

  -- inspections already passed, and one more to come
  insert into inspections (company_id, job_site_id, type, inspection_date, inspection_time, inspector, status, notes, assignee_ids) values
    (c, s_west, 'Rough electrical', today - 12, '10:00', 'R. Alvarez', 'passed', 'Passed. No corrections.', array[crew[1], crew[2]]),
    (c, s_lin, 'Rough electrical', today - 6, '08:30', 'T. Nguyen', 'passed', 'Passed. Fire caulk checked.', array[crew[3]]),
    (c, s_main, 'Service', today + 4, '11:00', 'R. Alvarez', 'scheduled', null, array[crew[5], crew[6]]);

  -- crew schedule for the next working days
  for d in select x::date from generate_series(today, today + 7, interval '1 day') x where extract(isodow from x) < 6 or x::date = today loop
    continue when exists (select 1 from schedule_sites where company_id = c and day = d);
    for i in 1..3 loop
      insert into schedule_sites (company_id, day, job_site_id, start_time, note, sent_at)
      values (c, d, (array[s_west, s_riv, s_lin, s_oak, s_main])[1 + (i + extract(doy from d)::int) % 5], time '07:00',
              (array['Bring the lift. Ceiling grid is up.','Panel LP-2 terminations','Trim-out rooms 220-226','Hang fixtures, east wing'])[1 + (i + extract(doy from d)::int) % 4], now())
      returning id into sch;
      insert into schedule_crew (schedule_id, company_id, day, user_id) values (sch, c, d, crew[2 * i - 1]), (sch, c, d, crew[2 * i]) on conflict do nothing;
    end loop;
  end loop;

  -- punch lists with items marked on the plan
  insert into punch_lists (company_id, job_site_id, title, from_name, received_on, due_on, notes, created_by)
    values (c, s_west, 'Punch list #1 - Classrooms 101-108', 'Summit General Contractors', today - 3, today + 5, 'Please finish before the final walkthrough.', crew[1]) returning id into p;
  insert into plan_issues (company_id, job_site_id, sheet, x, y, note, status, created_by, created_at, fixed_by, fixed_at, punch_list_id) values
    (c, s_west, 'E1.01', 658.8, 422.9, 'Room 101: receptacle plate missing', 'open', crew[1], now() - interval '3 days', null, null, p),
    (c, s_west, 'E1.01', 1093.8, 422.9, 'Room 102: quad receptacle not level', 'open', crew[1], now() - interval '3 days', null, null, p),
    (c, s_west, 'E1.02', 1697.9, 781.2, 'Room 103: occupancy sensor not working', 'fixed', crew[1], now() - interval '3 days', crew[2], now() - interval '1 day', p),
    (c, s_west, 'E1.02', 2225.0, 1110.4, 'Room 104: emergency light needs a label', 'fixed', crew[1], now() - interval '3 days', crew[4], now() - interval '1 day', p);
  for k in 1..3 loop
    insert into punch_lists (company_id, job_site_id, title, from_name, received_on, due_on, notes, created_by)
    values (c, (array[s_riv, s_oak, s_lin])[k], (array['Punch list - Science labs','Punch list - Exam rooms','Punch list - Gym lighting'])[k],
            (array['Harbor Construction Group','Keystone Builders','Summit General Contractors'])[k], today - k, today + 6 + k,
            (array['Label panel RP-3. Two covers missing in lab 2.','Replace damaged troffer in exam room 4.','Aim the two fixtures over the scoreboard.'])[k], crew[1]);
  end loop;

  -- what the crew already finished on the plan
  insert into plan_work (company_id, job_site_id, item_uid, done, user_id, created_at)
    select c, s_west, x.uid, true, crew[1 + (x.rn % 4)::int], now() - ((x.rn % 9) || ' days')::interval
    from (select i2.uid, row_number() over (order by i2.sheet, i2.x, i2.y) rn from plan_items i2 where i2.company_id = c and i2.job_site_id = s_west) x
    where x.rn % 5 < 3;

  -- garage: who took what
  for g in select id, name, row_number() over (order by name) rn from garage_items where company_id = c loop
    insert into garage_moves (item_id, company_id, user_id, change, kind, job_site_id, note, created_at) values
      (g.id, c, crew[1 + (g.rn % 6)::int], -2, 'take', (array[s_west, s_riv, s_oak, s_lin, s_main])[1 + (g.rn % 5)::int], null, now() - (g.rn || ' days')::interval),
      (g.id, c, crew[1], 10, 'add', null, 'Restocked', now() - ((g.rn + 6) || ' days')::interval);
  end loop;

  -- vans: costs this month and a third van
  for v in select id from vehicles where company_id = c loop
    insert into vehicle_expenses (vehicle_id, company_id, kind, expense_date, amount, gallons, vendor, added_by) values
      (v, c, 'fuel', today - 1, 68.20, 20.1, 'Gas station', crew[3]), (v, c, 'fuel', today - 6, 74.10, 21.8, 'Gas station', crew[3]), (v, c, 'insurance', today - 2, 186.00, null, 'Fleet insurance', crew[1]);
  end loop;
  insert into vehicles (company_id, name, make_model, year, plate, reg_expires, ins_expires, insp_expires)
    values (c, 'Van 3', 'Ram ProMaster 2500', 2022, 'DEMO-03', today + 210, today + 160, today + 95) returning id into v;
  insert into vehicle_services (vehicle_id, company_id, service_date, work, is_oil_change, odometer, shop, cost, added_by)
    values (v, c, today - 35, 'Oil and filter change, tire rotation', true, 31480, 'Main Street Auto', 129.90, crew[5]);
  insert into vehicle_expenses (vehicle_id, company_id, kind, expense_date, amount, gallons, vendor, added_by)
    values (v, c, 'fuel', today - 1, 64.80, 19.2, 'Gas station', crew[5]), (v, c, 'fuel', today - 8, 70.35, 20.9, 'Gas station', crew[5]);

  -- crew chat
  select id into ch from chat_channels where company_id = c and name = 'Crew' and type = 'group' limit 1;
  insert into chat_messages (channel_id, sender_id, content, created_at) values
    (ch, crew[1], 'Good. Danny and Luis, start in the exam rooms. I will bring the lift.', now() - interval '14 hours'),
    (ch, crew[5], 'Fixtures are staged in the hallway, 36 pieces, all counted.', now() - interval '9 hours'),
    (ch, crew[2], 'Westfield room 103 sensor is fixed. Marked it on the plan.', now() - interval '4 hours'),
    (ch, crew[6], 'Need one box of 3/4 connectors from the garage, I will log it.', now() - interval '80 minutes'),
    (ch, crew[1], 'Perfect. Send your hours before you leave today.', now() - interval '35 minutes');
  insert into chat_channels (company_id, type, name, created_by) values (c, 'group', 'Westfield Elementary', crew[1]) returning id into ch;
  insert into chat_channel_members (channel_id, user_id) select ch, unnest(crew) on conflict do nothing;
  insert into chat_messages (channel_id, sender_id, content, created_at) values
    (ch, crew[2], 'Inspector is coming for the ceiling, rooms 101 to 105 are ready.', now() - interval '26 hours'),
    (ch, crew[4], 'Panel LP-1 is labeled. Photos are in the job site.', now() - interval '3 hours');
end $$;
revoke all on function public.demo_fill() from public, anon, authenticated;

-- A visitor on the Employee side sees his own history, not zeros.
create or replace function public.demo_fill_employee(p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  c uuid := public.demo_company_id(); tz text := 'America/New_York'; today date := (now() at time zone 'America/New_York')::date;
  wk date := date_trunc('week', now() at time zone 'America/New_York')::date; k int; s uuid[]; t0 timestamptz; t1 timestamptz; r record;
begin
  if exists (select 1 from time_entries where company_id = c and employee_id = p_user) then return; end if;
  select array_agg(id order by name desc) into s from job_sites where company_id = c and name in ('Westfield Elementary', 'Riverside High School', 'Lincoln Elementary Gym');
  if s is null then return; end if;
  insert into employee_rates (company_id, user_id, hourly_rate) values (c, p_user, 35) on conflict do nothing;
  for k in 1..5 loop perform public.demo_seed_week(c, p_user, wk - 7 * k, today, s, k, 'approved'); end loop;
  perform public.demo_seed_week(c, p_user, wk, today, s, 1, null);
  -- a finished morning shift today, so "Today's shift" is not 00:00:00
  t1 := now() - interval '25 minutes';
  t0 := greatest(t1 - interval '3 hours 45 minutes', (today + time '00:05') at time zone tz);
  if t1 > t0 + interval '10 minutes' then
    insert into time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, status, employee_note)
    values (c, p_user, s[1], t0, t1, 'completed', 'Rooms 101-104: receptacles and plates');
  end if;
  insert into materials (company_id, job_site_id, added_by, category_name, name, quantity, unit, price, clock_in, created_at) values
    (c, s[1], p_user, 'Devices', '20A tamper-resistant receptacle, white', 40, 'pcs', 3.90, now() - interval '1 day', now() - interval '1 day'),
    (c, s[1], p_user, 'Boxes', '4" square box with mud ring', 30, 'pcs', 4.30, now() - interval '2 days', now() - interval '2 days'),
    (c, s[2], p_user, 'Wire & cable', 'MC cable 12/2, 250 ft coil', 2, 'pcs', 147.00, now() - interval '4 days', now() - interval '4 days');
  update vehicles set driver_id = p_user where company_id = c and name = 'Van 3';
  for r in select distinct on (day) id, day from schedule_sites where company_id = c order by day, (job_site_id = s[1]) desc loop
    insert into schedule_crew (schedule_id, company_id, day, user_id) values (r.id, c, r.day, p_user) on conflict do nothing;
  end loop;
  update inspections set assignee_ids = array_append(assignee_ids, p_user)
    where company_id = c and status = 'scheduled' and not (p_user = any(assignee_ids));
  insert into chat_channel_members (channel_id, user_id) select id, p_user from chat_channels where company_id = c and type = 'group' on conflict do nothing;
  insert into notifications (company_id, user_id, type, title, message) values
    (c, p_user, 'schedule', 'New schedule', 'You are on Westfield Elementary tomorrow at 7:00 AM.'),
    (c, p_user, 'timesheet', 'Timesheet approved', 'Your hours from last week were approved.');
end $$;
revoke all on function public.demo_fill_employee(uuid) from public, anon, authenticated;

-- hook both into the functions that already exist (their bodies stay as they are)
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'demo_reset_seeded') then alter function public.demo_reset() rename to demo_reset_seeded; end if;
  if not exists (select 1 from pg_proc where proname = 'demo_join_base') then alter function public.demo_join(text) rename to demo_join_base; end if;
end $$;
revoke all on function public.demo_reset_seeded() from public, anon, authenticated;
revoke all on function public.demo_join_base(text) from public, anon, authenticated;

create or replace function public.demo_reset() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.demo_reset_seeded();
  perform public.demo_fill();
  delete from notifications where company_id = public.demo_company_id();
end $$;
revoke all on function public.demo_reset() from public, anon, authenticated;

create or replace function public.demo_join(p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.demo_join_base(p_role);
  perform public.demo_refresh_shifts();
  insert into public.chat_channel_members (channel_id, user_id)
    select id, auth.uid() from public.chat_channels where company_id = public.demo_company_id() and type = 'group' on conflict do nothing;
  if p_role = 'employee' then perform public.demo_fill_employee(auth.uid()); end if;
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'demo-refresh-shifts';
exception when others then null;
end $$;
select cron.schedule('demo-refresh-shifts', '15 * * * *', 'select public.demo_refresh_shifts()');

select public.demo_fill();
select public.demo_refresh_shifts();
