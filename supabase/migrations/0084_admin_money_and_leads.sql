-- 0084: admin panel. What each client's AI money goes to, where people come from and how far they get, notes and the next call.

-- ---------------------------------------------------------------- 1. AI cost: who used it and for what
alter table public.ai_costs add column if not exists user_id uuid;
alter table public.ai_costs add column if not exists what text not null default '';

-- "what" says which tool and which plan, never the words of a question: those stay between the client and the app.
drop function if exists public.ai_record(uuid, text, text, text, int, int, numeric);
create or replace function public.ai_record(p_company uuid, p_id text, p_kind text, p_model text, p_in int, p_out int, p_usd numeric, p_user uuid default null, p_action text default null, p_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid := p_user; v_what text; v_ref uuid; v_version uuid;
begin
  begin v_ref := nullif(p_ref, '')::uuid; exception when others then v_ref := null; end;
  if p_action in ('start', 'poll') then
    -- the answer is picked up by whoever has the page open; the money was spent by the one who started it
    select coalesce(v.created_by, v_user), 'Plan ' || v.file_name || coalesce(', ' || s.name, '') into v_user, v_what
      from plan_versions v left join job_sites s on s.id = v.job_site_id where v.id = v_ref and v.company_id = p_company;
  elsif p_action = 'poll_ask' then
    select coalesce(q.user_id, v_user), q.version_id into v_user, v_version from plan_ai_questions q where q.id = v_ref and q.company_id = p_company;
  elsif p_action = 'ask' then v_version := v_ref;
  end if;
  if p_action in ('ask', 'poll_ask') then
    select 'Question about the plans' || coalesce(', ' || s.name, '') into v_what from plan_versions v left join job_sites s on s.id = v.job_site_id where v.id = v_version and v.company_id = p_company;
  end if;
  v_what := coalesce(v_what, case p_action when 'start' then 'Plan' when 'poll' then 'Plan' when 'images' then 'Legend pages of a plan' when 'ask' then 'Question about the plans' when 'poll_ask' then 'Question about the plans'
    when 'assistant' then 'Ask Volt' when 'parse_receipt' then 'Store receipt' when 'vehicle_scan' then 'Vehicle photo' when 'garage_ask' then 'Question about storage' when 'garage_scan' then 'Shelf photo'
    when 'parse_punch' then 'Punch list' when 'parse_invite' then 'Bid email' else case p_kind when 'scans' then 'Shelf photo' when 'plans' then 'Plan' when 'questions' then 'Question about the plans' else 'Ask Volt' end end);
  insert into ai_costs (id, company_id, kind, model, input_tokens, output_tokens, usd, user_id, what)
  select p_id, p_company, p_kind, coalesce(p_model, ''), greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0), greatest(coalesce(p_usd, 0), 0), v_user, left(v_what, 160)
  where exists (select 1 from client_accounts where company_id = p_company)
  on conflict (id) do nothing;
end $$;

create or replace function public.admin_ai(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a client_accounts; tz text := 'America/New_York'; m0 timestamptz := date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York';
begin
  perform assert_admin();
  select * into a from client_accounts where id = p_account;
  if not found or not (a.sample or admin_real()) then raise exception 'Not found'; end if;
  return jsonb_build_object(
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'usd', (select coalesce(sum(usd), 0) from ai_costs c where c.company_id = a.company_id and date_trunc('month', c.created_at at time zone tz) = m)) order by m), '[]')
      from generate_series(date_trunc('month', now() at time zone tz) - interval '5 months', date_trunc('month', now() at time zone tz), interval '1 month') m),
    'kinds', (select coalesce(jsonb_agg(x order by x.usd desc), '[]') from (select kind, count(*) as n, sum(usd) as usd from ai_costs where company_id = a.company_id and created_at >= m0 group by kind) x),
    'people', (select coalesce(jsonb_agg(x order by x.usd desc), '[]') from (select coalesce(nullif(p.full_name, ''), 'Unknown') as name, count(*) as n, sum(c.usd) as usd from ai_costs c left join profiles p on p.id = c.user_id
      where c.company_id = a.company_id and c.created_at >= m0 group by c.user_id, p.full_name) x),
    'uses', (select coalesce(jsonb_agg(x order by x.at desc), '[]') from (select c.created_at as at, coalesce(nullif(p.full_name, ''), 'Unknown') as name, c.kind, c.what, c.model, c.usd from ai_costs c left join profiles p on p.id = c.user_id
      where c.company_id = a.company_id order by c.created_at desc limit 60) x));
end $$;

-- The example companies: many small uses by different people instead of four big lumps.
create or replace function public.demo_seed_usage() returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_site uuid; v_idle uuid; k int; crew uuid[]; n int; q int;
begin
  for r in select a.id, a.company_id, a.owner_token as link, x.plans, x.usd from client_accounts a join (values
      ('demo-bright-owner', 2, 3.10), ('demo-palisade-owner', 6, 21.40), ('demo-hudson-owner', 4, 9.80), ('demo-ridgeway-owner', 1, 1.20), ('demo-northside-owner', 1, 0.90)) as x(link, plans, usd) on x.link = a.owner_token
    where a.sample loop
    select id into v_site from job_sites where company_id = r.company_id order by created_at limit 1;
    select array_agg(user_id order by user_id) into crew from company_members where company_id = r.company_id;
    n := coalesce(array_length(crew, 1), 0);
    for k in 1..r.plans loop
      insert into plan_versions (company_id, job_site_id, n, file_name, status, sheet_count, created_by)
      select r.company_id, v_site, k, 'Electrical set ' || k || '.pdf', 'done', 12, m.user_id from company_members m where m.company_id = r.company_id limit 1;
      insert into ai_costs (id, company_id, kind, model, usd, user_id, what, created_at) values
        ('sample-p-' || k || '-' || r.id, r.company_id, 'plans', 'gpt-6.1-sol', round(r.usd * 0.7 / r.plans, 4), crew[1], 'Plan Electrical set ' || k || '.pdf', now() - k * interval '3 hours');
    end loop;
    update companies set address = '120 Main Street, Clifton, NJ' where id = r.company_id;
    q := 4 + r.plans * 2;
    for k in 1..q loop
      insert into ai_costs (id, company_id, kind, model, usd, user_id, what, created_at) values
        ('sample-q-' || k || '-' || r.id, r.company_id, 'questions', 'gpt-6.1-terra', round(r.usd * 0.1 / q, 4), crew[1 + k % n], 'Question about the plans', now() - k * interval '100 minutes'),
        ('sample-v-' || k || '-' || r.id, r.company_id, 'ask_volt', 'gpt-6.1-terra', round(r.usd * 0.15 / q, 4), crew[1 + (k * 2) % n], 'Ask Volt', now() - k * interval '80 minutes'),
        ('sample-s-' || k || '-' || r.id, r.company_id, 'scans', 'gpt-5-nano', round(r.usd * 0.05 / q, 4), crew[1 + (k * 3) % n], (array['Store receipt', 'Shelf photo', 'Vehicle photo'])[1 + k % 3], now() - k * interval '130 minutes');
    end loop;
  end loop;
  -- one that opened the app and stopped right there
  select company_id into v_idle from client_accounts where sample and owner_token = 'demo-garden-owner';
  delete from materials where company_id = v_idle;
  delete from time_entries where company_id = v_idle;
  delete from job_sites where company_id = v_idle;
end $$;

-- ---------------------------------------------------------------- 2. where people come from
-- The first time only: whoever came from Facebook and later types the address himself is still "facebook".
alter table public.demo_emails add column if not exists came_from text;
alter table public.demo_emails add column if not exists ad text;
alter table public.site_leads add column if not exists came_from text;
alter table public.site_leads add column if not exists ad text;

create or replace function public.clean_from(p text) returns text language sql immutable as $$
  select nullif(left(btrim(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9 ._-]+', ' ', 'g')), 40), '') $$;

drop function if exists public.demo_email(text, text);
create or replace function public.demo_email(p_email text, p_role text, p_from text default null, p_ad text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(coalesce(p_email, ''))); v_net text; v_who text[];
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Only for the demo'; end if;
  if v like '%.example' then return; end if;   -- our own test scripts
  if not demo_email_ok(v) then raise exception 'Enter a valid email.' using errcode = '22023'; end if;
  v_net := nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');

  -- A script must not fill the list: 12 a day for one visitor, 80 a day for one network. Over that nothing is saved and the demo still opens.
  v_who := array_remove(array['user ' || auth.uid(), 'net ' || v_net], null);
  if exists (select 1 from demo_ai_used where who = any(v_who) and day = current_date and kind = 'email' and used >= case when who like 'user %' then 12 else 80 end) then return; end if;
  insert into demo_ai_used (who, kind, used) select x, 'email', 1 from unnest(v_who) x
    on conflict (who, day, kind) do update set used = demo_ai_used.used + 1;

  insert into demo_emails as d (email, role, came_from, ad) values (v, case when p_role in ('owner', 'manager', 'employee') then p_role else 'none' end, clean_from(p_from), clean_from(p_ad))
    on conflict (email) do update set role = case when excluded.role = 'none' then d.role else excluded.role end, last_at = now(),
      visits = d.visits + case when d.last_at < now() - interval '30 minutes' then 1 else 0 end;
end $$;

create or replace function public.admin_demo_emails() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'email', d.email, 'role', d.role, 'visits', d.visits, 'first_at', d.first_at, 'last_at', d.last_at, 'opted_out', d.opted_out_at is not null,
      'phone', d.phone, 'phone_at', d.phone_at, 'called', d.called_at is not null, 'from', d.came_from, 'ad', d.ad,
      'stage', case
        when exists (select 1 from client_accounts a join client_payments p on p.account_id = a.id where not a.sample and lower(a.email) = d.email) then 'paid'
        when exists (select 1 from client_accounts a where not a.sample and lower(a.email) = d.email) or exists (select 1 from site_leads l where lower(l.email) = d.email) then 'trial'
        else 'demo' end) order by d.last_at desc), '[]') from demo_emails d);
end $$;

-- One line per person (by email), without the email: the week he first showed up, where from, and how far he got.
create or replace function public.admin_funnel() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then return '[]'::jsonb; end if;
  return (with seen as (
      select d.email, d.first_at as at, d.came_from, d.ad, true as demo, d.phone is not null as phone from demo_emails d
      union all select lower(l.email), l.created_at, coalesce(l.came_from, case l.source when 'admin' then 'added by you' end), l.ad, false, coalesce(l.phone, '') <> '' from site_leads l
        where l.email not like '%.example' and coalesce(l.source, '') not in ('website-package', 'test')
      union all select lower(a.email), a.created_at, null, null, false, coalesce(a.phone, '') <> '' from client_accounts a where not a.sample and a.email not like '%.example'
    ), one as (
      select email, min(at) as at, (array_agg(came_from order by at) filter (where came_from is not null))[1] as came_from, (array_agg(ad order by at) filter (where came_from is not null))[1] as ad, bool_or(demo) as demo, bool_or(phone) as phone from seen group by email
    ), full_one as (
      select o.*, t.trial, coalesce(p.usd, 0) as usd from one o
        cross join lateral (select coalesce(bool_or(a.trial_started_at is not null), false) as trial from client_accounts a where not a.sample and lower(a.email) = o.email) t
        cross join lateral (select sum(p.amount) as usd from client_payments p join client_accounts a on a.id = p.account_id where not a.sample and lower(a.email) = o.email) p
    ) select coalesce(jsonb_agg(jsonb_build_object('week', to_char(date_trunc('week', at at time zone 'America/New_York'), 'YYYY-MM-DD'), 'from', came_from, 'ad', ad, 'demo', demo, 'phone', phone, 'trial', trial, 'usd', usd) order by at desc), '[]')
      from full_one where at > now() - interval '1 year');
end $$;

-- ---------------------------------------------------------------- 3. notes and the next call, one per person whether he only saw the demo, asked for a trial or is a client
create table if not exists public.crm_contacts (
  email text primary key check (email = lower(email)),
  status text not null default 'new' check (status in ('new', 'interested', 'call_again', 'not_interested')),
  next_call date,
  updated_at timestamptz not null default now()
);
create table if not exists public.crm_notes (
  id uuid primary key default gen_random_uuid(),
  email text not null references public.crm_contacts(email) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists idx_crm_notes_email on public.crm_notes (email, created_at desc);
alter table public.crm_contacts enable row level security;   -- no policies: only through the functions below
alter table public.crm_notes enable row level security;
revoke all on public.crm_contacts, public.crm_notes from public, anon, authenticated;

create or replace function public.admin_crm() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('email', c.email, 'status', c.status, 'next_call', c.next_call,
      'name', coalesce(a.name, l.name), 'company', coalesce(a.company, l.company), 'phone', coalesce(d.phone, a.phone, l.phone),
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'at', n.created_at) order by n.created_at desc), '[]') from crm_notes n where n.email = c.email)) order by c.next_call nulls last, c.updated_at desc), '[]')
    from crm_contacts c
      left join demo_emails d on d.email = c.email
      left join lateral (select x.contact_name as name, co.name as company, nullif(x.phone, '') as phone from client_accounts x join companies co on co.id = x.company_id where not x.sample and lower(x.email) = c.email order by x.created_at desc limit 1) a on true
      left join lateral (select y.name, nullif(y.company, '') as company, nullif(y.phone, '') as phone from site_leads y where lower(y.email) = c.email order by y.created_at desc limit 1) l on true);
end $$;

-- Saves everything the form shows: how it stands, when to call next (empty = no call), and a note when one was written.
create or replace function public.admin_contact_save(p_email text, p_status text, p_next date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(btrim(coalesce(p_email, ''))); v_next date := case when p_status = 'not_interested' then null else p_next end;
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not (exists (select 1 from demo_emails where email = v) or exists (select 1 from site_leads where lower(email) = v) or exists (select 1 from client_accounts where lower(email) = v and not sample)) then raise exception 'This person is not on your list anymore.'; end if;
  insert into crm_contacts (email, status, next_call) values (v, p_status, v_next)
    on conflict (email) do update set status = excluded.status, next_call = excluded.next_call, updated_at = now();
  if btrim(coalesce(p_note, '')) <> '' then insert into crm_notes (email, body) values (v, left(btrim(p_note), 2000)); end if;
  update demo_emails set called_at = now() where email = v and phone is not null and called_at is null;   -- it is on the list now, with a date or a decision
end $$;

create or replace function public.admin_note_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from crm_notes where id = p_id;
end $$;

-- Deleting a demo email also deletes the notes about that person, unless he asked for a trial or is a client.
create or replace function public.admin_demo_email_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from demo_emails where id = p_id returning email into v;
  delete from crm_contacts where email = v and not exists (select 1 from site_leads l where lower(l.email) = v) and not exists (select 1 from client_accounts a where lower(a.email) = v);
end $$;

-- ---------------------------------------------------------------- who may call what
revoke all on function public.ai_record(uuid, text, text, text, int, int, numeric, uuid, text, text), public.admin_ai(uuid), public.demo_seed_usage(), public.clean_from(text), public.demo_email(text, text, text, text), public.admin_demo_emails(),
  public.admin_funnel(), public.admin_crm(), public.admin_contact_save(text, text, date, text), public.admin_note_delete(uuid), public.admin_demo_email_delete(uuid) from public, anon, authenticated;
grant execute on function public.ai_record(uuid, text, text, text, int, int, numeric, uuid, text, text) to service_role;
grant execute on function public.admin_ai(uuid), public.demo_email(text, text, text, text), public.admin_demo_emails(), public.admin_funnel(), public.admin_crm(), public.admin_contact_save(text, text, date, text), public.admin_note_delete(uuid), public.admin_demo_email_delete(uuid) to authenticated;

select public.demo_seed_clients();
