-- ============================================================================
-- Notifications also go out by email and as a phone alert (push).
--
--   new row in notifications -> trigger -> edge function "notify" -> email (Resend) + push
--
-- * Employees are reminded only when their hours for the week are not submitted yet.
-- * The owner is told that the reminder went out, who submitted, and when all hours are in.
-- * Emails go to the sign-in address (auth.users), never to one somebody typed into a profile.
--   The demo's made-up crew (@….example) and demo visitors have no real address, so the demo sends no emails.
-- ============================================================================
create extension if not exists pg_net;

-- Settings only the database and the edge function may read. The keys are made here, nobody has to copy them.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_config (key text primary key, value text not null);
insert into private.app_config values
  ('notify_url', 'https://yifstssweklevbuvzdnc.supabase.co/functions/v1/notify'),
  ('notify_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

create or replace function public.notify_config() returns jsonb
language sql stable security definer set search_path = private as $$ select jsonb_object_agg(key, value) from private.app_config $$;
revoke all on function public.notify_config() from public, anon, authenticated;
grant execute on function public.notify_config() to service_role;

create or replace function public.notify_set_push_keys(p_public text, p_private text) returns void
language sql security definer set search_path = private as $$
  insert into private.app_config values ('push_keys', jsonb_build_object('public', p_public, 'private', p_private)::text) on conflict (key) do nothing $$;
revoke all on function public.notify_set_push_keys(text, text) from public, anon, authenticated;
grant execute on function public.notify_set_push_keys(text, text) to service_role;

-- ---------------------------------------------------------------- phones
-- One phone belongs to whoever is signed in on it now. Only the real push services are accepted as an address.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/' then
    raise exception 'This browser is not supported for phone alerts.';
  end if;
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
drop policy if exists push_subscriptions_insert on public.push_subscriptions;

-- ---------------------------------------------------------------- delivery
alter table public.notifications add column if not exists emailed_at timestamptz;
alter table public.notifications add column if not exists pushed_at timestamptz;

create or replace function public.notification_email(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select u.email from auth.users u where u.id = p_user and not coalesce(u.is_anonymous, false)
    and u.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and u.email not like '%.example' $$;
revoke all on function public.notification_email(uuid) from public, anon, authenticated;
grant execute on function public.notification_email(uuid) to service_role;

-- Phones of a person. In the demo only a visitor who was here in the last 3 hours gets alerts.
create or replace function public.push_targets(p_user uuid, p_company uuid)
returns table (id uuid, endpoint text, p256dh text, auth text) language sql stable security definer set search_path = public as $$
  select s.id, s.endpoint, s.p256dh, s.auth from push_subscriptions s
  where s.user_id = p_user and (p_company <> demo_company_id() or s.created_at > now() - interval '3 hours') $$;
revoke all on function public.push_targets(uuid, uuid) from public, anon, authenticated;
grant execute on function public.push_targets(uuid, uuid) to service_role;

-- Email is for hours only (reminders, submitted, approved, sent back, corrections). Everything else is a phone alert and the bell.
create or replace function public.notification_wants_email(p_type text) returns boolean language sql immutable as $$
  select p_type like 'timesheet\_%' or p_type in ('reminder_sent', 'time_correction') $$;

create or replace function public.deliver_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if current_setting('vt.quiet', true) = '1' then return new; end if;
  if not exists (select 1 from push_targets(new.user_id, new.company_id))
     and (not notification_wants_email(new.type) or notification_email(new.user_id) is null) then return new; end if;
  select value into v_url from private.app_config where key = 'notify_url';
  select value into v_secret from private.app_config where key = 'notify_secret';
  perform net.http_post(url := v_url, body := jsonb_build_object('action', 'deliver', 'id', new.id, 'secret', v_secret),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000);
  return new;
exception when others then
  raise warning 'notification % not delivered: %', new.id, sqlerrm;  -- never block the work that caused it
  return new;
end $$;
revoke all on function public.deliver_notification() from public, anon, authenticated;
drop trigger if exists trg_notifications_deliver on public.notifications;
create trigger trg_notifications_deliver after insert on public.notifications for each row execute function public.deliver_notification();

-- ---------------------------------------------------------------- words
create or replace function public.week_label(p_start date) returns text language sql immutable as $$
  select to_char(p_start, 'Mon FMDD') || '-' || case when extract(month from p_start) = extract(month from p_start + 6) then to_char(p_start + 6, 'FMDD') else to_char(p_start + 6, 'Mon FMDD') end $$;
create or replace function public.hours_label(p_minutes int) returns text language sql immutable as $$
  select (p_minutes / 60) || 'h' || case when p_minutes % 60 > 0 then ' ' || lpad((p_minutes % 60)::text, 2, '0') || 'm' else '' end $$;

-- Which week does a day send? Monday to Wednesday: last week (it is finished). Thursday to Sunday: this week.
create or replace function public.auto_submit_week(p_day date) returns date language sql immutable as $$
  select date_trunc('week', p_day)::date - case when extract(isodow from p_day) <= 3 then 7 else 0 end $$;

-- ---------------------------------------------------------------- remind the crew
drop function if exists public.request_timesheet_submission(uuid, text);

create or replace function public.send_hours_reminder(p_company uuid, p_week date, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare v_tz text; e record; n int := 0; n_mail int := 0; n_push int := 0; m int; has_mail boolean; has_push boolean;
begin
  select timezone into v_tz from companies where id = p_company;
  for e in
    select cm.user_id from company_members cm
    where cm.company_id = p_company and cm.role = 'employee' and cm.status = 'active'
      and not exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = cm.user_id and t.week_start = p_week and t.status in ('submitted', 'approved', 'exported'))
  loop
    m := calc_worked_minutes(e.user_id, p_company, v_tz, p_week, p_week + 6);
    insert into notifications (company_id, user_id, type, title, message)
    values (p_company, e.user_id, 'timesheet_reminder', 'Submit your hours',
      'Your hours for ' || week_label(p_week) || ' are not submitted yet. '
      || case when m > 0 then hours_label(m) || ' recorded so far. Check them and tap Submit.' else 'Nothing is recorded yet. Add your hours and tap Submit.' end
      || coalesce(' ' || p_note, ''));
    has_mail := notification_email(e.user_id) is not null;
    has_push := exists (select 1 from push_targets(e.user_id, p_company));
    n := n + 1; n_mail := n_mail + has_mail::int; n_push := n_push + has_push::int;
  end loop;
  if n > 0 then
    perform notify_owners(p_company, 'reminder_sent', 'Reminder sent',
      n || case when n = 1 then ' crew member was' else ' crew members were' end || ' asked to submit hours for ' || week_label(p_week)
      || '. By email: ' || n_mail || '. Phone alert: ' || n_push || '.');
  end if;
  return n;
end $$;
revoke all on function public.send_hours_reminder(uuid, date, text) from public, anon, authenticated;

-- The owner's button. Returns how many people were reminded (0 = everybody has submitted).
-- Monday to Wednesday it asks for last week first, because that is the week still being closed.
create function public.request_timesheet_submission(p_company uuid, p_message text default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_today date; v_note text := nullif(left(trim(p_message), 300), ''); n int := 0;
begin
  if not is_company_owner(p_company) then raise exception 'not authorized'; end if;
  if p_company <> demo_company_id() and exists (select 1 from notifications where company_id = p_company and type = 'timesheet_reminder' and created_at > now() - interval '15 minutes') then
    raise exception 'A reminder went out a few minutes ago. Please wait 15 minutes.';
  end if;
  select (now() at time zone timezone)::date into v_today from companies where id = p_company;
  if p_company = demo_company_id() then v_note := null; end if;  -- demo visitors cannot send their own words to each other
  if exists (select 1 from company_members m join companies c on c.id = m.company_id
      where m.company_id = p_company and m.role = 'employee' and m.status = 'active'
        and not exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = m.user_id and t.week_start = auto_submit_week(v_today) and t.status in ('submitted', 'approved', 'exported'))
        and calc_worked_minutes(m.user_id, p_company, c.timezone, auto_submit_week(v_today), auto_submit_week(v_today) + 6) > 0) then
    n := send_hours_reminder(p_company, auto_submit_week(v_today), v_note);
  end if;
  if n = 0 then n := send_hours_reminder(p_company, date_trunc('week', v_today)::date, v_note); end if;
  return n;
end $$;
revoke all on function public.request_timesheet_submission(uuid, text) from public, anon;
grant execute on function public.request_timesheet_submission(uuid, text) to authenticated;

-- Who got the last reminder: by email, on the phone, opened it, submitted since.
create or replace function public.last_reminder(p_company uuid)
returns table (sent_at timestamptz, user_id uuid, full_name text, emailed boolean, pushed boolean, seen boolean, submitted boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_last timestamptz;
begin
  if not is_company_owner(p_company) then raise exception 'not authorized'; end if;
  select max(created_at) into v_last from notifications n where n.company_id = p_company and n.type = 'timesheet_reminder' and n.created_at > now() - interval '7 days';
  return query
    select n.created_at, n.user_id, p.full_name, n.emailed_at is not null, n.pushed_at is not null, n.is_read,
      exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = n.user_id and t.submitted_at > n.created_at)
    from notifications n join profiles p on p.id = n.user_id
    where n.company_id = p_company and n.type = 'timesheet_reminder' and n.created_at = v_last order by p.full_name;
end $$;
revoke all on function public.last_reminder(uuid) from public, anon;
grant execute on function public.last_reminder(uuid) to authenticated;

-- ---------------------------------------------------------------- tell the owner that hours came in
create or replace function public.submit_timesheet(p_timesheet_id uuid, p_comment text default null) returns public.timesheets
language plpgsql security definer set search_path = public as $$
declare v_ts public.timesheets; v_prev jsonb; v_name text; v_left int; v_tz text; v_msg text;
begin
  select * into v_ts from public.timesheets where id = p_timesheet_id;
  if not found then raise exception 'timesheet not found'; end if;
  if v_ts.employee_id <> auth.uid() then raise exception 'not your timesheet'; end if;
  if v_ts.status not in ('draft', 'rejected') then raise exception 'timesheet cannot be submitted from status %', v_ts.status; end if;

  v_prev := to_jsonb(v_ts);
  update public.timesheets set status = 'submitted', submitted_at = now(), employee_comment = nullif(trim(p_comment), '')
  where id = v_ts.id returning * into v_ts;
  perform public.write_audit(v_ts.company_id, 'timesheet.submitted', 'timesheet', v_ts.id, v_prev, to_jsonb(v_ts));

  select coalesce(nullif(full_name, ''), 'A crew member') into v_name from profiles where id = v_ts.employee_id;
  select timezone into v_tz from companies where id = v_ts.company_id;
  -- active crew with hours in that week who did not submit yet
  select count(*) into v_left from company_members m
    where m.company_id = v_ts.company_id and m.role = 'employee' and m.status = 'active'
      and not exists (select 1 from timesheets t where t.company_id = m.company_id and t.employee_id = m.user_id and t.week_start = v_ts.week_start and t.status in ('submitted', 'approved', 'exported'))
      and calc_worked_minutes(m.user_id, m.company_id, v_tz, v_ts.week_start, v_ts.week_end) > 0;
  v_msg := v_name || ' submitted ' || hours_label(v_ts.regular_minutes + v_ts.overtime_minutes) || ' for ' || week_label(v_ts.week_start) || '.';
  if v_left = 0 then
    perform public.notify_owners(v_ts.company_id, 'timesheet_submitted', 'All hours are in', v_msg || ' Everybody with hours that week has submitted. You can approve them now.');
  else
    perform public.notify_owners(v_ts.company_id, 'timesheet_submitted', v_name || ' submitted hours', v_msg || ' Still waiting for ' || v_left || '.');
  end if;
  return v_ts;
end $$;

-- ---------------------------------------------------------------- the weekly schedule
-- No empty timesheets for people who did not work.
create or replace function public.system_submit_company_timesheets(p_company uuid, p_week_start date) returns integer
language plpgsql security definer set search_path = public as $$
declare v_tz text; emp record; m int; v_id uuid; n int := 0;
begin
  select timezone into v_tz from companies where id = p_company;
  if v_tz is null then return 0; end if;
  for emp in select user_id from company_members where company_id = p_company and role = 'employee' and status = 'active' loop
    m := calc_worked_minutes(emp.user_id, p_company, v_tz, p_week_start, p_week_start + 6);
    continue when m = 0;
    v_id := null;
    insert into timesheets (company_id, employee_id, week_start, week_end, regular_minutes, overtime_minutes, status, submitted_at)
    values (p_company, emp.user_id, p_week_start, p_week_start + 6, least(m, 2400), greatest(m - 2400, 0), 'submitted', now())
    on conflict (company_id, employee_id, week_start) do update
      set regular_minutes = excluded.regular_minutes, overtime_minutes = excluded.overtime_minutes, status = 'submitted', submitted_at = now(), updated_at = now()
      where timesheets.status in ('draft', 'rejected')
    returning id into v_id;
    if v_id is not null then
      n := n + 1;
      perform notify(p_company, emp.user_id, 'timesheet_auto_submitted', 'Your hours were submitted',
        hours_label(m) || ' for ' || week_label(p_week_start) || ' went to your manager automatically.');
    end if;
  end loop;
  if n > 0 then
    perform notify_owners(p_company, 'timesheet_auto_submitted', 'Hours are ready to approve',
      n || case when n = 1 then ' timesheet' else ' timesheets' end || ' for ' || week_label(p_week_start) || ' came in automatically.');
  end if;
  return n;
end $$;

create or replace function public.run_scheduled_timesheet_automation() returns void
language plpgsql security definer set search_path = public as $$
declare c record; v_local timestamp;
begin
  for c in select id, timezone, auto_submit_day d, auto_submit_hour h from companies where auto_submit_day is not null and auto_submit_hour is not null loop
    v_local := now() at time zone c.timezone;
    continue when extract(hour from v_local)::int <> c.h;
    if extract(isodow from v_local)::int = c.d then
      perform system_submit_company_timesheets(c.id, auto_submit_week(v_local::date));
    elsif extract(isodow from v_local::date + 1)::int = c.d then
      perform send_hours_reminder(c.id, auto_submit_week(v_local::date + 1), 'They are sent automatically tomorrow.');
    end if;
  end loop;
end $$;
revoke all on function public.run_scheduled_timesheet_automation() from public, anon, authenticated;
revoke all on function public.system_submit_company_timesheets(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------- demo
-- One visitor plays both sides: whoever sent a reminder as Owner sees it after switching to Employee.
create or replace function public.demo_join(p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid := public.demo_company_id(); v_last timestamptz; v_msg text;
begin
  perform public.demo_join_base(p_role);
  if p_role = 'owner' then
    update company_members m set status = 'active' from profiles p
      where p.id = m.user_id and m.company_id = c and m.status <> 'active' and p.email like '%@crew.volttrack-demo.example';
  end if;
  perform public.demo_refresh_shifts();
  insert into public.chat_channel_members (channel_id, user_id)
    select id, auth.uid() from public.chat_channels where company_id = c and type = 'group' on conflict do nothing;
  if p_role = 'employee' then
    perform set_config('vt.quiet', '1', true);  -- example messages do not ring the phone
    perform public.demo_fill_employee(auth.uid());
    perform set_config('vt.quiet', '', true);
    select created_at, message into v_last, v_msg from notifications where company_id = c and type = 'timesheet_reminder' and created_at > now() - interval '12 hours' order by created_at desc limit 1;
    if v_last is not null and not exists (select 1 from notifications where user_id = auth.uid() and type = 'timesheet_reminder' and created_at >= v_last) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, auth.uid(), 'timesheet_reminder', 'Submit your hours', 'Your hours for this week are not submitted yet. Check them and tap Submit.', v_last);
    end if;
  end if;
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;
