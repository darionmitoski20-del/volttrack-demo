-- ============================================================================
-- Public demo: the visitor gives an email first, then picks Owner or Employee.
--
-- The emails stay. They are not tied to the visitor's session, so the nightly reset of the demo does not touch them.
-- Only the administrator with his own password sees them (admin_demo_emails). Real client companies are not affected.
-- ============================================================================

create table if not exists public.demo_emails (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  role text not null default 'owner',              -- the side they opened last
  visits int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  opted_out_at timestamptz                         -- asked not to get emails
);
alter table public.demo_emails enable row level security;
revoke all on public.demo_emails from anon, authenticated;

create or replace function public.demo_email_ok(p_email text) returns boolean
language sql immutable as $$
  select p_email ~ '^[^\s@,;<>"]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' and char_length(p_email) <= 200
    and split_part(p_email, '@', 2) !~ '^(example\.(com|org|net)|test\.com|domain\.com|mailinator\.com|yopmail\.com|guerrillamail\.com|10minutemail\.com|temp-mail\.org|tempmail\.com|trashmail\.com)$' $$;

-- Called by the sign-in page of the demo, right before demo_join. Says nothing about whether the email was already there.
create or replace function public.demo_email(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(coalesce(p_email, ''))); v_net text; v_who text[];
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Only for the demo'; end if;
  if v like '%.example' then return; end if;   -- our own test scripts
  if not demo_email_ok(v) then raise exception 'Enter a valid email.' using errcode = '22023'; end if;
  v_net := nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');

  -- A script must not fill the list: 6 a day for one visitor, 40 a day for one network. Over that nothing is saved and the demo still opens.
  v_who := array_remove(array['user ' || auth.uid(), 'net ' || v_net], null);
  if exists (select 1 from demo_ai_used where who = any(v_who) and day = current_date and kind = 'email' and used >= case when who like 'user %' then 6 else 40 end) then return; end if;
  insert into demo_ai_used (who, kind, used) select x, 'email', 1 from unnest(v_who) x
    on conflict (who, day, kind) do update set used = demo_ai_used.used + 1;

  insert into demo_emails as d (email, role) values (v, case when p_role = 'employee' then 'employee' else 'owner' end)
    on conflict (email) do update set role = excluded.role, last_at = now(),
      visits = d.visits + case when d.last_at < now() - interval '30 minutes' then 1 else 0 end;
end $$;

-- For the administrator. "stage" says how far this person is: has a paid company, has a company or asked for a trial, or only saw the demo.
create or replace function public.admin_demo_emails() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'email', d.email, 'role', d.role, 'visits', d.visits, 'first_at', d.first_at, 'last_at', d.last_at, 'opted_out', d.opted_out_at is not null,
      'stage', case
        when exists (select 1 from client_accounts a join client_payments p on p.account_id = a.id where not a.sample and lower(a.email) = d.email) then 'paid'
        when exists (select 1 from client_accounts a where not a.sample and lower(a.email) = d.email) or exists (select 1 from site_leads l where lower(l.email) = d.email) then 'trial'
        else 'demo' end) order by d.last_at desc), '[]') from demo_emails d);
end $$;

create or replace function public.admin_demo_email_opt_out(p_id uuid, p_out boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update demo_emails set opted_out_at = case when p_out then now() end where id = p_id;
end $$;

create or replace function public.admin_demo_email_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  delete from demo_emails where id = p_id;
end $$;

revoke all on function public.demo_email_ok(text), public.demo_email(text, text), public.admin_demo_emails(), public.admin_demo_email_opt_out(uuid, boolean), public.admin_demo_email_delete(uuid) from public, anon, authenticated;
grant execute on function public.demo_email(text, text), public.admin_demo_emails(), public.admin_demo_email_opt_out(uuid, boolean), public.admin_demo_email_delete(uuid) to authenticated;
