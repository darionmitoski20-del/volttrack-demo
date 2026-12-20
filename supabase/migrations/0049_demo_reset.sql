-- ============================================================================
-- VoltTrack DEMO — 0049 made-up data + nightly reset
--
-- demo_reset() throws away everything visitors entered and builds the demo
-- company again: made-up crew, job sites, hours, bids, garage, vehicles, chat.
-- It runs every morning at 11:30 UTC (6:30 AM in New York, 7:30 in summer), so the crew looks freshly clocked in. Nothing here is real.
-- ============================================================================

create or replace function public.demo_company_id() returns uuid
language sql immutable as $$ select 'de300000-0000-4000-8000-000000000001'::uuid $$;

create or replace function public.demo_reset()
returns void
language plpgsql
security definer set search_path = public, extensions
as $$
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
  delete from time_entries; delete from materials; delete from companies;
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
$$;
revoke all on function public.demo_reset() from public, anon, authenticated;

-- One tap on Owner / Employee. Several visitors can use the demo at the same
-- time: an earlier demo session is folded into the new one only after 2 hours.
create or replace function public.demo_join(p_role text)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid := public.demo_company_id();
  v_old uuid;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'Demo access is only for demo sessions';
  end if;
  if p_role not in ('owner', 'employee') then raise exception 'Unknown role'; end if;

  update public.profiles
  set full_name = case p_role when 'owner' then 'Demo Owner' else 'Demo Employee' end
  where id = v_uid;

  for v_old in
    select m.user_id from public.company_members m
    join auth.users u on u.id = m.user_id
    where m.company_id = v_company and m.role = p_role and m.user_id <> v_uid
      and coalesce(u.is_anonymous, false) and m.updated_at < now() - interval '2 hours'
  loop
    perform public.demo_move_user(v_old, v_uid);
    delete from public.company_members where company_id = v_company and user_id = v_old;
  end loop;

  insert into public.company_members (company_id, user_id, role, status)
  values (v_company, v_uid, p_role, 'active')
  on conflict (company_id, user_id) do update set role = excluded.role, status = 'active', updated_at = now();

  insert into public.chat_channel_members (channel_id, user_id)
  select id, v_uid from public.chat_channels where company_id = v_company and type = 'group' and name = 'Crew'
  on conflict do nothing;

  if p_role = 'employee' then
    insert into public.job_site_assignments (company_id, job_site_id, employee_id)
    select v_company, js.id, v_uid from public.job_sites js
    where js.company_id = v_company and js.status in ('planned', 'active', 'paused')
    on conflict (job_site_id, employee_id) do nothing;
  end if;
end;
$$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;

select public.demo_reset();

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'demo-reset-nightly';
exception when others then null;
end $$;
select cron.schedule('demo-reset-nightly', '30 11 * * *', 'select public.demo_reset()');

-- ---------------------------------------------------------------------------
-- One small AI allowance per day for ALL demo visitors together (the link is
-- public). Kept outside the demo company, so visitors and the nightly reset
-- cannot clear it. Only the plan-ai edge function (service role) uses it.
-- ---------------------------------------------------------------------------
create table if not exists public.demo_ai_daily (
  day date not null, kind text not null, used int not null default 0,
  primary key (day, kind)
);
alter table public.demo_ai_daily enable row level security;
revoke all on public.demo_ai_daily from anon, authenticated;

create or replace function public.demo_ai_take(p_kind text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_max int := case p_kind when 'plan' then 3 else 30 end;  -- plan readings / everything else, per day
  v_used int;
begin
  insert into demo_ai_daily (day, kind, used) values (current_date, p_kind, 1)
  on conflict (day, kind) do update set used = demo_ai_daily.used + 1 where demo_ai_daily.used < v_max
  returning used into v_used;
  return v_used is not null;
end;
$$;
revoke all on function public.demo_ai_take(text) from public, anon, authenticated;
grant execute on function public.demo_ai_take(text) to service_role;
