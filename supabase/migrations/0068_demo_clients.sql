-- ============================================================================
-- DEMO ONLY: made-up companies for the admin panel. Do not run this in the real version.
-- demo_reset() wipes every company each morning; these are built again right after it.
-- The links below are public on purpose: there is nothing real behind them.
-- ============================================================================
insert into private.app_config values ('clients_demo', '1') on conflict (key) do update set value = '1';

create or replace function public.demo_seed_clients() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare r record; c uuid; a uuid; u uuid; i int; k int; d date; s1 uuid; s2 uuid; e uuid; t timestamptz; em text; crew uuid[];
  first text[] := array['Tony','Marcus','Eddie','Victor','Sam','Ray','Omar','Pete','Nick','Hector','Leo','Frank'];
  last text[] := array['Bianchi','Hall','Novak','Reyes','Porter','Quinn','Haddad','Walsh','Russo','Mendez','Fischer','Doyle'];
begin
  delete from companies where id in (select company_id from client_accounts);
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
    insert into client_accounts (company_id, contact_name, email, phone, plan, owner_token, crew_token, trial_started_at, trial_ends_at, paid_until, off_at, last_seen_at, created_at)
    values (c, r.contact, 'office@' || replace(r.link, 'demo-', '') || '.example', '(555) 010-01' || lpad((length(r.company) * 3)::text, 2, '0'), r.plan, r.link || '-owner', r.link || '-crew',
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
  delete from notifications where company_id in (select company_id from client_accounts);
  perform run_client_checks();
end $$;
revoke all on function public.demo_seed_clients() from public, anon, authenticated;

create or replace function public.demo_reset() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.demo_reset_seeded();
  perform public.demo_fill();
  delete from job_sites where company_id = public.demo_company_id() and status = 'bid';  -- the bids go with them
  delete from bids where company_id = public.demo_company_id();
  delete from notifications where company_id = public.demo_company_id();
  perform public.demo_seed_clients();
end $$;
revoke all on function public.demo_reset() from public, anon, authenticated;

select public.demo_seed_clients();
