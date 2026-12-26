-- ============================================================================
-- The admin panel opens with a user name and a password instead of Google.
--
-- The password is kept only as a bcrypt hash in private.app_config ('admin_login'). A right answer marks this
-- browser's session as administrator for 30 days. Without a saved password nobody can get in.
--
-- DEMO: admin / admin, known to everybody. That is fine only because the demo panel shows made-up companies:
-- people who really asked for a trial on the website are left out of it (real_lead below).
-- ============================================================================
create table if not exists private.admin_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '30 days'
);
create table if not exists private.admin_attempts (at timestamptz not null default now());
alter table private.admin_sessions enable row level security;
alter table private.admin_attempts enable row level security;
revoke all on private.admin_sessions, private.admin_attempts from public, anon, authenticated;

create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from private.admin_sessions where user_id = auth.uid() and expires_at > now()) $$;
drop table if exists private.app_admins;

-- true = in. A wrong answer is slow, and in the real version 10 wrong answers close the door for 15 minutes.
create or replace function public.admin_login(p_user text, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v_login jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not clients_demo() and (select count(*) from private.admin_attempts where at > now() - interval '15 minutes') >= 10 then
    raise exception 'Too many wrong passwords. Try again in 15 minutes.';
  end if;
  select value::jsonb into v_login from private.app_config where key = 'admin_login';
  if v_login is not null and lower(trim(p_user)) = v_login ->> 'user' and crypt(coalesce(p_password, ''), v_login ->> 'hash') = v_login ->> 'hash' then
    delete from private.admin_sessions where expires_at < now();
    insert into private.admin_sessions (user_id) values (auth.uid()) on conflict (user_id) do update set expires_at = excluded.expires_at;
    delete from private.admin_attempts;
    return true;
  end if;
  insert into private.admin_attempts default values;
  perform pg_sleep(0.5);
  return false;
end $$;
revoke all on function public.admin_login(text, text) from public, anon;
grant execute on function public.admin_login(text, text) to authenticated;

create or replace function public.admin_logout() returns void
language sql security definer set search_path = public as $$ delete from private.admin_sessions where user_id = auth.uid() $$;
revoke all on function public.admin_logout() from public, anon;
grant execute on function public.admin_logout() to authenticated;

create or replace function public.real_lead(p_lead uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from site_leads where id = p_lead and email not like '%.example') $$;
revoke all on function public.real_lead(uuid) from public, anon, authenticated;

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_demo boolean := clients_demo();
begin
  perform assert_admin();
  perform client_apply(id) from client_accounts;
  return jsonb_build_object('demo', v_demo, 'now', now(),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'company', c.name, 'contact', a.contact_name, 'email', a.email, 'phone', a.phone, 'plan', a.plan, 'price', plan_price(a.plan),
        'status', s.status, 'locked', s.locked, 'ends_at', s.ends_at, 'locks_at', s.locks_at, 'trial_started_at', a.trial_started_at, 'trial_days', a.trial_days, 'paid_until', a.paid_until,
        'discount', a.discount_percent, 'next_amount', client_amount(a), 'owner_token', a.owner_token, 'crew_token', a.crew_token, 'last_seen_at', a.last_seen_at, 'created_at', a.created_at,
        'workers', (select count(*) from company_members m where m.company_id = a.company_id and m.role = 'employee' and m.status in ('active', 'locked')),
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'paid_at', p.paid_at, 'amount', p.amount, 'method', p.method, 'plan', p.plan,
            'period_start', p.period_start, 'period_end', p.period_end, 'source', p.source) order by p.paid_at desc), '[]') from client_payments p where p.account_id = a.id)
      ) order by a.created_at desc), '[]') from client_accounts a join companies c on c.id = a.company_id cross join lateral client_state(a) s),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'created_at', l.created_at, 'name', l.name, 'email', l.email, 'company', l.company, 'phone', l.phone,
        'crew', l.crew, 'plan', l.plan) order by l.created_at desc), '[]')
      from site_leads l where (not v_demo or l.email like '%.example') and l.dismissed_at is null and coalesce(l.source, '') <> 'website-package' and not exists (select 1 from client_accounts a where a.lead_id = l.id)),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]') from
      (select id, account_id, audience, kind, title, message, read_at, created_at from client_events ev where not v_demo or not real_lead(ev.lead_id) order by created_at desc limit 60) e),
    'unread', (select count(*) from client_events where audience = 'admin' and read_at is null and (not v_demo or not real_lead(lead_id))),
    'month_income', (select coalesce(sum(amount), 0) from client_payments where date_trunc('month', paid_at at time zone 'America/New_York') = date_trunc('month', now() at time zone 'America/New_York')));
end $$;

create or replace function public.admin_dismiss(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if clients_demo() and real_lead(p_lead) then raise exception 'Request not found'; end if;
  update site_leads set dismissed_at = now() where id = p_lead;
end $$;

-- DEMO ONLY (does nothing in the real version)
insert into private.app_config (key, value)
  select 'admin_login', jsonb_build_object('user', 'admin', 'hash', extensions.crypt('admin', extensions.gen_salt('bf')))::text where public.clients_demo()
  on conflict (key) do update set value = excluded.value;
