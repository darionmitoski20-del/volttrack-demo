-- ============================================================================
-- VoltTracking: client companies, 14-day trial, payments, and turning the app off.
--
-- One row in client_accounts = one company that uses the app. Its access is worked out from dates:
--   trial    14 days from the first time somebody opens the company's link, then 3 more days
--   paid     until paid_until, then 7 more days
--   off      the administrator switched it off
-- When access ends, every member's status becomes 'locked'. All security rules and functions in the
-- app ask for status 'active', so the whole company is closed on the server, not only on the screen.
-- Nothing is deleted. Turning it on makes the same people 'active' again.
--
-- Only admin_* functions show or change this, and only for an address in private.app_admins
-- that signed in with Google.
-- ============================================================================
alter table public.company_members drop constraint if exists company_members_status_check;
alter table public.company_members add constraint company_members_status_check
  check (status in ('active', 'inactive', 'suspended', 'removed', 'locked'));

create table if not exists public.client_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  lead_id uuid unique references public.site_leads(id) on delete set null,
  contact_name text not null default '',
  email text not null default '',
  phone text,
  crew_size text,
  plan text not null default 'starter' check (plan in ('starter', 'pro', 'business')),
  owner_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  crew_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  trial_days int not null default 14 check (trial_days between 0 and 365),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  paid_until timestamptz,
  discount_percent int not null default 0 check (discount_percent between 0 and 100),  -- next payment only
  off_at timestamptz,
  locked boolean not null default false,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.client_payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.client_accounts(id) on delete cascade,
  paid_at timestamptz not null default now(),
  amount numeric(10,2) not null check (amount >= 0),
  method text not null,
  plan text not null,
  period_start timestamptz not null,
  period_end timestamptz not null,
  previous_paid_until timestamptz,
  source text not null default 'manual' check (source in ('manual', 'stripe', 'demo'))
);
create index if not exists client_payments_account_idx on public.client_payments (account_id, paid_at desc);
-- What happened, and which reminders are due. audience: who the message is for.
create table if not exists public.client_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.client_accounts(id) on delete cascade,
  lead_id uuid references public.site_leads(id) on delete cascade,
  audience text not null default 'admin' check (audience in ('admin', 'client')),
  kind text not null,
  ref text not null default '',
  title text not null,
  message text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists client_events_once on public.client_events (account_id, kind, ref) where ref <> '';
create index if not exists client_events_recent on public.client_events (created_at desc);
alter table public.site_leads add column if not exists dismissed_at timestamptz;

create table if not exists private.app_admins (email text primary key check (email = lower(email)), created_at timestamptz not null default now());

alter table public.client_accounts enable row level security;
alter table public.client_payments enable row level security;
alter table public.client_events enable row level security;
revoke all on public.client_accounts, public.client_payments, public.client_events from public, anon, authenticated;
revoke all on private.app_admins from public, anon, authenticated;

-- ---------------------------------------------------------------- who is the administrator
-- The address must come from Google AND this session must have been opened through Google:
-- anybody can make a password account with somebody else's address.
create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
    and jsonb_path_exists(coalesce(auth.jwt() -> 'amr', '[]'::jsonb), '$[*] ? (@.method == "oauth")')
    and exists (
      select 1 from auth.identities i join private.app_admins a on a.email = lower(i.identity_data ->> 'email')
      where i.user_id = auth.uid() and i.provider = 'google') $$;

create or replace function public.assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not public.is_app_admin() then raise exception 'Not allowed' using errcode = '42501'; end if; end $$;

create or replace function public.clients_demo() returns boolean
language sql stable security definer set search_path = private as $$
  select exists (select 1 from private.app_config where key = 'clients_demo' and value = '1') $$;

-- ---------------------------------------------------------------- access
create or replace function public.plan_price(p_plan text) returns numeric language sql immutable as $$
  select case p_plan when 'starter' then 99 when 'pro' then 199 when 'business' then 399 end::numeric $$;

create or replace function public.client_state(a public.client_accounts, out status text, out locked boolean, out ends_at timestamptz, out locks_at timestamptz)
language plpgsql stable set search_path = public as $$
begin
  if a.paid_until is not null then
    ends_at := a.paid_until; locks_at := a.paid_until + interval '7 days';
    status := case when now() <= ends_at then 'paid' else 'expired' end;
  else
    ends_at := a.trial_ends_at; locks_at := a.trial_ends_at + interval '3 days';
    status := case when ends_at is null or now() <= ends_at then 'trial' else 'expired' end;
  end if;
  locked := locks_at is not null and now() > locks_at;
  if a.off_at is not null then status := 'off'; locked := true; end if;
end $$;

create or replace function public.client_event(p_account uuid, p_audience text, p_kind text, p_ref text, p_title text, p_message text) returns void
language sql security definer set search_path = public as $$
  insert into client_events (account_id, audience, kind, ref, title, message) values (p_account, p_audience, p_kind, coalesce(p_ref, ''), p_title, coalesce(p_message, ''))
  on conflict (account_id, kind, ref) where ref <> '' do nothing $$;

-- Puts the result of client_state on the company: members and plan.
create or replace function public.client_apply(p_account uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts; s record; v_name text;
begin
  select * into a from client_accounts where id = p_account for update;
  if not found then return; end if;
  select * into s from client_state(a);
  if s.locked is distinct from a.locked then
    if s.locked then   -- a shift that is still running ends now, so it does not count hours while the app is off
      update breaks b set ended_at = greatest(now(), b.started_at + interval '1 second') from time_entries t
        where t.id = b.time_entry_id and t.company_id = a.company_id and t.clock_out is null and b.ended_at is null;
      update time_entries set clock_out = greatest(now(), clock_in + interval '1 second'), status = 'completed' where company_id = a.company_id and clock_out is null;
    end if;
    update client_accounts set locked = s.locked where id = a.id;   -- the guards below read it
    if s.locked then update company_members set status = 'locked' where company_id = a.company_id and status = 'active';
    else update company_members set status = 'active' where company_id = a.company_id and status = 'locked'; end if;
    select name into v_name from companies where id = a.company_id;
    perform client_event(a.id, 'admin', case when s.locked then 'turned_off' else 'turned_on' end, null,
      v_name || case when s.locked then ' is turned off' else ' is turned on' end,
      case when not s.locked then 'The crew can use the app again.' when a.off_at is not null then 'You turned it off.'
           when a.paid_until is not null then 'The monthly payment did not come.' else 'The free trial ended without a payment.' end);
  end if;
  insert into company_billing as b (company_id, plan, reads_per_month, status, current_period_end, trial_end, updated_at)
  values (a.company_id, a.plan, case a.plan when 'starter' then 6 when 'pro' then 15 else 40 end,
    case s.status when 'trial' then 'trialing' when 'paid' then 'active' when 'expired' then 'past_due' else 'canceled' end, a.paid_until, a.trial_ends_at, now())
  on conflict (company_id) do update set plan = excluded.plan, reads_per_month = excluded.reads_per_month, status = excluded.status,
    current_period_end = excluded.current_period_end, trial_end = excluded.trial_end, updated_at = now()
  where (b.plan, b.status, b.current_period_end, b.trial_end) is distinct from (excluded.plan, excluded.status, excluded.current_period_end, excluded.trial_end);
end $$;

-- Nobody becomes active in a company that is turned off (new link, accepted invitation...).
create or replace function public.keep_locked_company() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'active' and exists (select 1 from client_accounts where company_id = new.company_id and locked) then new.status := 'locked'; end if;
  return new;
end $$;
drop trigger if exists trg_members_keep_locked on public.company_members;
create trigger trg_members_keep_locked before insert or update of status on public.company_members
  for each row execute function public.keep_locked_company();

-- The crew chat and a person's own shifts had rules of their own that did not ask for an active member.
create or replace function public.is_chat_member(p_channel_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_channel_members cm join chat_channels ch on ch.id = cm.channel_id
      join company_members m on m.company_id = ch.company_id and m.user_id = cm.user_id and m.status = 'active'
    where cm.channel_id = p_channel_id and cm.user_id = auth.uid()) $$;
drop policy if exists chat_messages_active on public.chat_messages;
create policy chat_messages_active on public.chat_messages as restrictive for select using (public.is_chat_member(channel_id));
drop policy if exists notifications_active on public.notifications;
create policy notifications_active on public.notifications as restrictive for select using (company_id in (select public.auth_company_ids()));

create or replace function public.block_locked_company() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from client_accounts where company_id = coalesce(new.company_id, old.company_id) and locked) then
    raise exception 'The app is turned off for your company';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_entries_block_locked on public.time_entries;
create trigger trg_entries_block_locked before insert or update or delete on public.time_entries for each row execute function public.block_locked_company();
drop trigger if exists trg_breaks_block_locked on public.breaks;
create trigger trg_breaks_block_locked before insert or update or delete on public.breaks for each row execute function public.block_locked_company();

-- These answered for any company. Now only for your own.
create or replace function public.get_material_costs_by_employee(p_company uuid, p_start_date date default null, p_end_date date default null)
returns table (employee_id uuid, employee_name text, total_cost numeric, material_count bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, coalesce(sum(m.price * m.quantity), 0), count(m.id)
  from profiles p join materials m on m.added_by = p.id
  where m.company_id = p_company and is_company_member(p_company)
    and (p_start_date is null or m.created_at::date >= p_start_date) and (p_end_date is null or m.created_at::date <= p_end_date)
  group by p.id, p.full_name order by 3 desc $$;
create or replace function public.get_material_costs_by_job_site(p_company uuid, p_start_date date default null, p_end_date date default null)
returns table (job_site_id uuid, job_site_name text, total_cost numeric, material_count bigint)
language sql stable security definer set search_path = public as $$
  select js.id, js.name, coalesce(sum(m.price * m.quantity), 0), count(m.id)
  from job_sites js left join materials m on m.job_site_id = js.id
  where js.company_id = p_company and is_company_member(p_company)
    and (p_start_date is null or (m.created_at::date >= p_start_date or m.id is null)) and (p_end_date is null or (m.created_at::date <= p_end_date or m.id is null))
  group by js.id, js.name order by 3 desc $$;

-- ---------------------------------------------------------------- the company's link
create or replace function public.client_link(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('company', c.name, 'role', case when a.owner_token = p_token then 'owner' else 'employee' end, 'demo', clients_demo())
  from client_accounts a join companies c on c.id = a.company_id
  where p_token <> '' and p_token in (a.owner_token, a.crew_token) $$;

create or replace function public.client_join(p_token text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare a client_accounts; v_role text; v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Sign out first, then open the link again'; end if;
  if v_name = '' then raise exception 'Please enter your name'; end if;
  select * into a from client_accounts where p_token <> '' and p_token in (owner_token, crew_token) for update;
  if not found then raise exception 'This link does not work. Ask your company for a new one.'; end if;
  v_role := case when a.owner_token = p_token then 'owner' else 'employee' end;

  if a.trial_started_at is null then   -- the first person to open the app starts the 14 days
    update client_accounts set trial_started_at = now(), trial_ends_at = now() + make_interval(days => trial_days) where id = a.id;
    perform client_event(a.id, 'admin', 'trial_started', 'first', (select name from companies where id = a.company_id) || ' started the free trial', v_name || ' opened the app for the first time.');
  end if;
  update client_accounts set last_seen_at = now() where id = a.id;
  perform client_apply(a.id);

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
end $$;

-- ---------------------------------------------------------------- what the app asks when it opens
-- null = not a client company. Works while the company is turned off, that is what it is for.
create or replace function public.client_access() returns jsonb
language plpgsql security definer set search_path = public as $$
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
    'demo', clients_demo())
    || case when m.role = 'owner' then jsonb_build_object('reason', case when a.off_at is not null then 'off' when a.paid_until is not null then 'payment' else 'trial' end, 'plan', a.plan, 'amount', client_amount(a), 'full_price', plan_price(a.plan), 'ends_at', s.ends_at, 'locks_at', s.locks_at) else '{}'::jsonb end;
end $$;

-- What the next month costs: the first one is 50% off; a discount from the administrator counts when it is bigger.
create or replace function public.client_amount(a public.client_accounts) returns numeric
language sql stable security definer set search_path = public as $$
  select round(plan_price(a.plan) * (100 - greatest(a.discount_percent, case when exists (select 1 from client_payments p where p.account_id = a.id) then 0 else 50 end)) / 100, 2) $$;

-- The owner can always take the company's data, also when the app is off.
create or replace function public.client_export() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c companies;
begin
  select co.* into c from company_members m join companies co on co.id = m.company_id
    where m.user_id = auth.uid() and m.role = 'owner' and m.status in ('active', 'locked') order by m.created_at limit 1;
  if not found then raise exception 'Only the owner can download the data'; end if;
  return jsonb_build_object('company', c.name,
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('Employee', p.full_name, 'Job site', j.name,
        'Date', to_char(t.clock_in at time zone c.timezone, 'YYYY-MM-DD'), 'In', to_char(t.clock_in at time zone c.timezone, 'HH24:MI'),
        'Out', to_char(t.clock_out at time zone c.timezone, 'HH24:MI'),
        'Break minutes', b.mins, 'Hours', round((extract(epoch from t.clock_out - t.clock_in) / 60 - b.mins)::numeric / 60, 2), 'Note', t.employee_note) order by t.clock_in), '[]')
      from time_entries t left join profiles p on p.id = t.employee_id left join job_sites j on j.id = t.job_site_id
      cross join lateral (select coalesce(round(sum(extract(epoch from br.ended_at - br.started_at)) / 60), 0)::int as mins from breaks br where br.time_entry_id = t.id) b
      where t.company_id = c.id),
    'materials', (select coalesce(jsonb_agg(jsonb_build_object('Date', to_char(mt.created_at at time zone c.timezone, 'YYYY-MM-DD'), 'Job site', j.name, 'Material', mt.name,
        'Category', mt.category_name, 'Quantity', mt.quantity, 'Unit', mt.unit, 'Price each', mt.price, 'Added by', p.full_name) order by mt.created_at), '[]')
      from materials mt left join job_sites j on j.id = mt.job_site_id left join profiles p on p.id = mt.added_by where mt.company_id = c.id));
end $$;

-- ---------------------------------------------------------------- payments
-- One way in for every payment. Free days that are left are kept; a company that was off starts today.
create or replace function public.client_pay(p_account uuid, p_amount numeric, p_method text, p_months int, p_source text) returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts; s record; v_from timestamptz; v_to timestamptz;
begin
  if p_months is null or p_months not between 1 and 24 then raise exception 'Choose 1 to 24 months'; end if;
  if p_amount is null or p_amount < 0 or p_amount > 100000 then raise exception 'Enter the amount'; end if;
  select * into a from client_accounts where id = p_account for update;
  if not found then raise exception 'Company not found'; end if;
  select * into s from client_state(a);
  v_from := case when s.ends_at is null or s.locks_at < now() then now() when a.paid_until is null then greatest(s.ends_at, now()) else s.ends_at end;
  v_to := v_from + make_interval(months => p_months);
  insert into client_payments (account_id, amount, method, plan, period_start, period_end, previous_paid_until, source)
    values (a.id, p_amount, p_method, a.plan, v_from, v_to, a.paid_until, p_source);
  update client_accounts set paid_until = v_to, off_at = null, discount_percent = 0, trial_started_at = coalesce(trial_started_at, now()), trial_ends_at = coalesce(trial_ends_at, now()) where id = a.id;
  perform client_event(a.id, 'admin', 'paid', null, (select name from companies where id = a.company_id) || ' paid $' || trim(to_char(p_amount, 'FM999990.00')), 'Paid until ' || to_char(v_to, 'Mon FMDD, YYYY') || '.');
  perform client_apply(a.id);
end $$;

-- "Pay now" in the demo: no card and no money. The real version opens Stripe instead.
create or replace function public.client_pay_demo() returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts;
begin
  if not clients_demo() then raise exception 'Card payments are not connected yet'; end if;
  select ca.* into a from client_accounts ca join company_members m on m.company_id = ca.company_id
    where m.user_id = auth.uid() and m.role = 'owner' and m.status in ('active', 'locked') order by m.created_at limit 1;
  if not found then raise exception 'Only the owner can pay'; end if;
  perform client_pay(a.id, client_amount(a), 'Card', 1, 'demo');
end $$;

-- ---------------------------------------------------------------- every 10 minutes: dates and reminders
create or replace function public.run_client_checks() returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts; s record; v_name text; d numeric; late numeric; v_ref text;
begin
  for a in select * from client_accounts loop
    perform client_apply(a.id);
    select * into a from client_accounts where id = a.id;
    select * into s from client_state(a);
    select name into v_name from companies where id = a.company_id;
    continue when s.locked or s.ends_at is null;
    d := extract(epoch from s.ends_at - now()) / 86400; late := -d; v_ref := to_char(s.ends_at, 'YYYY-MM-DD');
    if s.status = 'trial' then
      if d <= 3 then
        perform client_event(a.id, 'client', 'trial_3_days', v_ref, 'Your free trial ends in 3 days', 'Keep VoltTracking for your crew: the first month is 50% off.');
        perform client_event(a.id, 'admin', 'trial_ending', v_ref, v_name || ': trial ends ' || to_char(s.ends_at, 'Mon FMDD'), 'A good day to call ' || coalesce(nullif(a.contact_name, ''), 'them') || '.');
      elsif d <= 7 then
        perform client_event(a.id, 'client', 'trial_7_days', v_ref, 'Your free trial ends in 7 days', 'Your hours, jobs and materials stay where they are when you continue.');
      end if;
    elsif s.status = 'expired' and a.paid_until is not null then
      perform client_event(a.id, 'client', 'payment_late', v_ref || '/' || case when late < 3 then 1 when late < 6 then 2 else 3 end,
        'Your monthly payment did not go through', 'The app turns off on ' || to_char(s.locks_at, 'Mon FMDD') || ' if it is not paid.');
    end if;
    if a.last_seen_at < now() - interval '3 days' then
      perform client_event(a.id, 'admin', 'inactive', to_char(a.last_seen_at, 'YYYY-MM-DD'), v_name || ' stopped using the app', 'Last opened ' || to_char(a.last_seen_at, 'Mon FMDD') || '.');
    end if;
  end loop;
end $$;
do $$ begin perform cron.unschedule(jobid) from cron.job where jobname = 'client-checks'; exception when others then null; end $$;
select cron.schedule('client-checks', '*/10 * * * *', 'select public.run_client_checks()');

-- A new request from the website. It must never stop the sign-up itself.
create or replace function public.lead_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.source, '') <> 'website-package' then
    insert into client_events (lead_id, kind, title, message) values (new.id, 'new_request', coalesce(nullif(new.company, ''), new.name) || ' wants a free trial', new.name || ', ' || new.email);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_site_leads_event on public.site_leads;
create trigger trg_site_leads_event after insert on public.site_leads for each row execute function public.lead_event();

-- ---------------------------------------------------------------- the admin panel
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
        'crew', l.crew, 'plan', l.plan, 'can_approve', not v_demo or l.email like '%.example') order by l.created_at desc), '[]')
      from site_leads l where l.dismissed_at is null and coalesce(l.source, '') <> 'website-package' and not exists (select 1 from client_accounts a where a.lead_id = l.id)),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]') from
      (select id, account_id, audience, kind, title, message, read_at, created_at from client_events order by created_at desc limit 60) e),
    'unread', (select count(*) from client_events where audience = 'admin' and read_at is null),
    'month_income', (select coalesce(sum(amount), 0) from client_payments where date_trunc('month', paid_at at time zone 'America/New_York') = date_trunc('month', now() at time zone 'America/New_York')));
end $$;

create or replace function public.admin_approve(p_lead uuid, p_plan text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare l site_leads; v_company uuid; v_id uuid; v_plan text;
begin
  perform assert_admin();
  select * into l from site_leads where id = p_lead for update;
  if not found then raise exception 'Request not found'; end if;
  if exists (select 1 from client_accounts where lead_id = l.id) then raise exception 'This request is already approved'; end if;
  if clients_demo() and l.email not like '%.example' then
    raise exception 'This is a real person. The demo is wiped every morning, so approve them in the real version.';
  end if;
  v_plan := lower(coalesce(p_plan, l.plan, 'starter'));
  if plan_price(v_plan) is null then v_plan := 'starter'; end if;
  insert into companies (name, timezone, email, phone) values (coalesce(nullif(l.company, ''), l.name), 'America/New_York', l.email, l.phone) returning id into v_company;
  insert into client_accounts (company_id, lead_id, contact_name, email, phone, crew_size, plan) values (v_company, l.id, l.name, l.email, l.phone, l.crew, v_plan) returning id into v_id;
  perform client_apply(v_id);
  return v_id;
end $$;

create or replace function public.admin_dismiss(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform assert_admin(); update site_leads set dismissed_at = now() where id = p_lead; end $$;

-- The big switch. Turning on a company whose time is over gives it 7 days, otherwise it would turn off again at once.
create or replace function public.admin_set_access(p_account uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a client_accounts;
begin
  perform assert_admin();
  if p_on is null then raise exception 'On or off?'; end if;
  update client_accounts set off_at = case when p_on then null else coalesce(off_at, now()) end where id = p_account returning * into a;
  if not found then raise exception 'Company not found'; end if;
  if p_on and (select s.locked from client_state(a) s) then perform admin_add_days(p_account, 7); end if;
  perform client_apply(p_account);
end $$;

-- More trial days, or for a company that already pays, more paid days.
create or replace function public.admin_add_days(p_account uuid, p_days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if p_days is null or p_days not between 1 and 90 then raise exception 'Choose 1 to 90 days'; end if;
  update client_accounts set
    paid_until = case when paid_until is not null then greatest(paid_until, now()) + make_interval(days => p_days) end,
    trial_ends_at = case when paid_until is null and trial_ends_at is not null then greatest(trial_ends_at, now()) + make_interval(days => p_days) else trial_ends_at end,
    trial_days = case when trial_started_at is null then least(trial_days + p_days, 365) else trial_days end
  where id = p_account;
  if not found then raise exception 'Company not found'; end if;
  perform client_apply(p_account);
end $$;

create or replace function public.admin_set_plan(p_account uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if plan_price(p_plan) is null then raise exception 'Unknown plan'; end if;
  update client_accounts set plan = p_plan where id = p_account;
  if not found then raise exception 'Company not found'; end if;
  perform client_apply(p_account);
end $$;

create or replace function public.admin_set_discount(p_account uuid, p_percent int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if p_percent is null or p_percent not between 0 and 100 then raise exception 'Choose 0 to 100 percent'; end if;
  update client_accounts set discount_percent = p_percent where id = p_account;
  if not found then raise exception 'Company not found'; end if;
end $$;

create or replace function public.admin_record_payment(p_account uuid, p_amount numeric, p_method text, p_months int default 1) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  perform client_pay(p_account, p_amount, coalesce(nullif(left(trim(p_method), 40), ''), 'Card'), p_months, 'manual');
end $$;

-- Takes back the newest payment that was typed in by hand (a mistake).
create or replace function public.admin_undo_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p client_payments;
begin
  perform assert_admin();
  select * into p from client_payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  if p.source <> 'manual' then raise exception 'A card payment cannot be deleted here'; end if;
  if exists (select 1 from client_payments q where q.account_id = p.account_id and q.paid_at > p.paid_at) then raise exception 'Only the newest payment can be deleted'; end if;
  delete from client_payments where id = p.id;
  update client_accounts set paid_until = p.previous_paid_until where id = p.account_id;
  perform client_apply(p.account_id);
end $$;

create or replace function public.admin_mark_read() returns void
language plpgsql security definer set search_path = public as $$
begin perform assert_admin(); update client_events set read_at = now() where read_at is null; end $$;

-- ---------------------------------------------------------------- who may call what
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('is_app_admin','assert_admin','clients_demo','client_state','client_event','client_apply','keep_locked_company','block_locked_company','client_link','client_join','client_access','client_amount','client_export','client_pay','client_pay_demo',
     'run_client_checks','lead_event','admin_overview','admin_approve','admin_dismiss','admin_set_access','admin_add_days','admin_set_plan','admin_set_discount','admin_record_payment','admin_undo_payment','admin_mark_read')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'admin\_%' or f.proname in ('is_app_admin', 'client_link', 'client_join', 'client_access', 'client_export', 'client_pay_demo') then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = 'client_link' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
-- These build a full copy of a company and check nobody, so only the database itself may call them.
revoke all on function public.build_company_backup(uuid) from public, anon, authenticated;
revoke all on function public.run_monthly_backups() from public, anon, authenticated;
revoke all on function public.notify(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.write_audit(uuid, text, text, uuid, jsonb, jsonb) from public, anon, authenticated;
