-- Admin panel: how far each company really uses the app, and what its AI costs us.

-- ---------------------------------------------------------------- AI cost: one row for each answer of the AI
create table if not exists public.ai_costs (
  id text primary key,                     -- the provider's own id of the answer, so asking for the same answer twice counts once
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('plans', 'questions', 'ask_volt', 'scans')),
  model text not null default '',
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_costs_company on public.ai_costs (company_id, created_at);
alter table public.ai_costs enable row level security;   -- no policies: only the server reads it
revoke all on public.ai_costs from public, anon, authenticated;

create or replace function public.ai_record(p_company uuid, p_id text, p_kind text, p_model text, p_in int, p_out int, p_usd numeric) returns void
language sql security definer set search_path = public as $$
  insert into ai_costs (id, company_id, kind, model, input_tokens, output_tokens, usd)
  select p_id, p_company, p_kind, coalesce(p_model, ''), greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0), greatest(coalesce(p_usd, 0), 0)
  where exists (select 1 from client_accounts where company_id = p_company)
  on conflict (id) do nothing;
$$;

create or replace function public.client_ai_cost(p_company uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with c as (select kind, usd, date_trunc('month', created_at at time zone 'America/New_York') = date_trunc('month', now() at time zone 'America/New_York') as this_month from ai_costs where company_id = p_company)
  select jsonb_build_object('month', coalesce(sum(usd) filter (where this_month), 0), 'total', coalesce(sum(usd), 0),
    'plans', coalesce(sum(usd) filter (where this_month and kind = 'plans'), 0), 'questions', coalesce(sum(usd) filter (where this_month and kind = 'questions'), 0),
    'ask_volt', coalesce(sum(usd) filter (where this_month and kind = 'ask_volt'), 0), 'scans', coalesce(sum(usd) filter (where this_month and kind = 'scans'), 0)) from c;
$$;

-- ---------------------------------------------------------------- the same five steps the owner sees in the app (src/hooks/useSetupSteps.ts)
create or replace function public.client_usage(p_company uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sites', (select count(*) from job_sites where company_id = p_company and status <> 'bid'),
    'plans', (select count(*) from plan_versions where company_id = p_company),
    'crew', (select count(*) from company_members where company_id = p_company and role = 'employee') + (select count(*) from employee_invitations where company_id = p_company),
    'shifts', (select count(*) from time_entries where company_id = p_company),
    'details', (select coalesce(address, '') <> '' and coalesce(phone, '') <> '' from companies where id = p_company),
    'week_hours', (select round(coalesce(sum(extract(epoch from clock_out - clock_in)) / 3600, 0)::numeric, 1) from time_entries where company_id = p_company and clock_out is not null and clock_in > now() - interval '7 days'),
    'week_people', (select count(distinct employee_id) from time_entries where company_id = p_company and clock_in > now() - interval '7 days'),
    'last_hours', (select max(clock_in) from time_entries where company_id = p_company));
$$;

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
        'usage', client_usage(a.company_id), 'ai', client_ai_cost(a.company_id),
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

-- ---------------------------------------------------------------- the made-up companies get something to show
create or replace function public.demo_seed_usage() returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_site uuid; v_idle uuid; k int;
begin
  for r in select a.id, a.company_id, a.owner_token as link, x.plans, x.usd from client_accounts a join (values
      ('demo-bright-owner', 2, 3.10), ('demo-palisade-owner', 6, 21.40), ('demo-hudson-owner', 4, 9.80), ('demo-ridgeway-owner', 1, 1.20), ('demo-northside-owner', 1, 0.90)) as x(link, plans, usd) on x.link = a.owner_token
    where a.sample loop
    select id into v_site from job_sites where company_id = r.company_id order by created_at limit 1;
    for k in 1..r.plans loop
      insert into plan_versions (company_id, job_site_id, n, file_name, status, sheet_count, created_by)
      select r.company_id, v_site, k, 'Electrical set ' || k || '.pdf', 'done', 12, m.user_id from company_members m where m.company_id = r.company_id limit 1;
    end loop;
    update companies set address = '120 Main Street, Clifton, NJ' where id = r.company_id;
    insert into ai_costs (id, company_id, kind, usd) values
      ('sample-p-' || r.id, r.company_id, 'plans', round(r.usd * 0.7, 2)), ('sample-q-' || r.id, r.company_id, 'questions', round(r.usd * 0.1, 2)),
      ('sample-v-' || r.id, r.company_id, 'ask_volt', round(r.usd * 0.15, 2)), ('sample-s-' || r.id, r.company_id, 'scans', round(r.usd * 0.05, 2));
  end loop;
  -- one that opened the app and stopped right there
  select company_id into v_idle from client_accounts where sample and owner_token = 'demo-garden-owner';
  delete from materials where company_id = v_idle;
  delete from time_entries where company_id = v_idle;
  delete from job_sites where company_id = v_idle;
end $$;

do $$ declare v text := pg_get_functiondef('public.demo_seed_clients()'::regprocedure); begin
  if v not like '%demo_seed_usage%' then
    if v not like '%perform run_client_checks();%' then raise exception 'demo_seed_clients has changed, add demo_seed_usage by hand'; end if;
    execute replace(v, 'perform run_client_checks();', 'perform demo_seed_usage();' || chr(10) || '  perform run_client_checks();');
  end if;
end $$;

-- ---------------------------------------------------------------- who may call what
revoke all on function public.ai_record(uuid, text, text, text, int, int, numeric), public.client_ai_cost(uuid), public.client_usage(uuid), public.demo_seed_usage() from public, anon, authenticated;
grant execute on function public.ai_record(uuid, text, text, text, int, int, numeric) to service_role;
revoke all on function public.admin_overview(), public.demo_seed_clients() from public, anon, authenticated;
grant execute on function public.admin_overview() to authenticated;

select public.demo_seed_clients();
