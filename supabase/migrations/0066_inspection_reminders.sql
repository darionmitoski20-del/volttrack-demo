-- ============================================================================
-- Inspection reminders: 3 days before and 1 day before, in the app, by email and as a phone alert.
--
-- * Who: the owner, the people picked for the inspection, and the crew of that job site.
-- * When: from 8 AM company time. An inspection added (or moved) when it is already close is announced right away.
-- * Once per step. If the date changes, the reminders start again for the new date.
-- * Passed, failed and cancelled inspections are left alone.
-- ============================================================================
create table if not exists public.inspection_reminders (
  inspection_id uuid not null references public.inspections(id) on delete cascade,
  inspection_date date not null,
  step int not null,                       -- 3 or 1 (days before)
  sent_at timestamptz not null default now(),
  primary key (inspection_id, inspection_date, step)
);
alter table public.inspection_reminders enable row level security;  -- no policy: only the database uses it
revoke all on public.inspection_reminders from anon, authenticated;

create or replace function public.notification_wants_email(p_type text) returns boolean language sql immutable as $$
  select p_type like 'timesheet\_%' or p_type in ('reminder_sent', 'time_correction', 'inspection_reminder') $$;

-- The words. "Inspection tomorrow: Rough-in" / "Westfield Elementary, Tue, Dec 29 at 9:00 AM. Inspector: J. Smith. ..."
create or replace function public.inspection_words(p_id uuid, p_today date, out title text, out message text)
language plpgsql stable security definer set search_path = public as $$
declare i record; d int; at text := '';
begin
  select x.*, s.name as site into i from inspections x join job_sites s on s.id = x.job_site_id where x.id = p_id;
  d := i.inspection_date - p_today;
  if i.inspection_time ~ '^([01]?\d|2[0-3]):[0-5]\d' then at := ' at ' || to_char(left(i.inspection_time, 5)::time, 'FMHH12:MI AM'); end if;
  title := 'Inspection ' || case when d <= 0 then 'today' when d = 1 then 'tomorrow' else 'in ' || d || ' days' end || ': ' || i.type;
  message := i.site || ', ' || to_char(i.inspection_date, 'Dy, Mon FMDD') || at || '.'
    || coalesce(' Inspector: ' || nullif(trim(i.inspector), '') || '.', '')
    || case when d <= 1 then ' Make sure everything is ready.' else ' There is still time to finish what is open.' end;
end $$;
revoke all on function public.inspection_words(uuid, date) from public, anon, authenticated;

-- Sends the step that is due now for one inspection. Returns how many people were told.
create or replace function public.remind_inspection(p_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare i record; d int; v_today date; v_step int; w record; u record; n int := 0; demo boolean;
begin
  select x.*, c.timezone as tz into i from inspections x join companies c on c.id = x.company_id where x.id = p_id;
  if not found or i.status <> 'scheduled' then return 0; end if;
  v_today := (now() at time zone i.tz)::date;
  d := i.inspection_date - v_today;
  if d < 0 or d > 3 then return 0; end if;
  v_step := case when d <= 1 then 1 else 3 end;
  insert into inspection_reminders (inspection_id, inspection_date, step) values (i.id, i.inspection_date, v_step) on conflict do nothing;
  if not found then return 0; end if;

  demo := i.company_id = demo_company_id();
  select * into w from inspection_words(i.id, v_today);
  for u in
    select m.user_id, p.email from company_members m join profiles p on p.id = m.user_id
    where m.company_id = i.company_id and m.status = 'active'
      and (m.role = 'owner' or m.user_id = any (coalesce(i.assignee_ids, '{}'))
        or exists (select 1 from job_site_assignments a where a.job_site_id = i.job_site_id and a.employee_id = m.user_id))
  loop
    if demo and u.user_id is distinct from auth.uid() and coalesce(u.email, '') not like '%.example' then
      -- demo visitors cannot send their own words to each other
      insert into notifications (company_id, user_id, type, title, message)
      values (i.company_id, u.user_id, 'inspection_reminder', 'Inspection ' || case when d <= 0 then 'today' when d = 1 then 'tomorrow' else 'in ' || d || ' days' end,
        to_char(i.inspection_date, 'Dy, Mon FMDD') || '. Open the app to see the job site and the time.');
    else
      insert into notifications (company_id, user_id, type, title, message) values (i.company_id, u.user_id, 'inspection_reminder', w.title, w.message);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.remind_inspection(uuid) from public, anon, authenticated;

-- Added or moved when it is already close: tell everybody now.
create or replace function public.inspection_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('vt.quiet', true), '') <> '1' then perform remind_inspection(new.id); end if;
  return new;
exception when others then
  raise warning 'inspection reminder %: %', new.id, sqlerrm;  -- never block saving the inspection
  return new;
end $$;
revoke all on function public.inspection_changed() from public, anon, authenticated;
drop trigger if exists trg_inspection_changed on public.inspections;
create trigger trg_inspection_changed after insert or update of inspection_date, status on public.inspections for each row execute function public.inspection_changed();

create or replace function public.run_inspection_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare i record;
begin
  for i in
    select x.id from inspections x join companies c on c.id = x.company_id
    where x.status = 'scheduled' and x.company_id is distinct from demo_company_id()
      and extract(hour from now() at time zone c.timezone) between 8 and 19
      and x.inspection_date between (now() at time zone c.timezone)::date and (now() at time zone c.timezone)::date + 3
  loop
    begin
      perform remind_inspection(i.id);
    exception when others then raise warning 'inspection reminder %: %', i.id, sqlerrm;
    end;
  end loop;
end $$;
revoke all on function public.run_inspection_reminders() from public, anon, authenticated;

do $$ begin perform cron.unschedule(jobid) from cron.job where jobname = 'inspection-reminders-hourly'; exception when others then null; end $$;
select cron.schedule('inspection-reminders-hourly', '5 * * * *', $$select public.run_inspection_reminders();$$);

-- ---------------------------------------------------------------- demo
-- A visitor finds one example reminder in the bell. It does not ring the phone.
create or replace function public.demo_inspection_example() returns void
language plpgsql security definer set search_path = public as $$
declare c uuid := demo_company_id(); v_today date := (now() at time zone 'America/New_York')::date; v_id uuid; w record;
begin
  if exists (select 1 from notifications where user_id = auth.uid() and company_id = c and type = 'inspection_reminder') then return; end if;
  select id into v_id from inspections where company_id = c and status = 'scheduled' and inspection_date between v_today and v_today + 3 order by inspection_date, created_at limit 1;
  if v_id is null then return; end if;
  select * into w from inspection_words(v_id, v_today);
  perform set_config('vt.quiet', '1', true);
  insert into notifications (company_id, user_id, type, title, message) values (c, auth.uid(), 'inspection_reminder', w.title, w.message);
  perform set_config('vt.quiet', '', true);
end $$;
revoke all on function public.demo_inspection_example() from public, anon, authenticated;

create or replace function public.demo_join(p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid := public.demo_company_id(); v_last timestamptz; v_ts record;
begin
  perform public.demo_join_base(p_role);
  if p_role = 'owner' then
    update company_members m set status = 'active' from profiles p
      where p.id = m.user_id and m.company_id = c and m.status <> 'active' and p.email like '%@crew.volttrack-demo.example';
    -- hours this visitor sent as Employee are announced to him as Owner
    select week_start, regular_minutes + overtime_minutes as mins, submitted_at into v_ts from timesheets
      where company_id = c and employee_id = auth.uid() and status = 'submitted' and submitted_at > now() - interval '12 hours' order by submitted_at desc limit 1;
    if found and not exists (select 1 from notifications where user_id = auth.uid() and type = 'timesheet_submitted' and created_at >= v_ts.submitted_at) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, auth.uid(), 'timesheet_submitted', 'Demo Employee submitted hours', 'Demo Employee submitted ' || hours_label(v_ts.mins) || ' for ' || week_label(v_ts.week_start) || '. You can approve them now.', v_ts.submitted_at);
    end if;
  end if;
  perform public.demo_refresh_shifts();
  insert into public.chat_channel_members (channel_id, user_id)
    select id, auth.uid() from public.chat_channels where company_id = c and type = 'group' on conflict do nothing;
  if p_role = 'employee' then
    perform set_config('vt.quiet', '1', true);  -- example messages do not ring the phone
    perform public.demo_fill_employee(auth.uid());
    perform set_config('vt.quiet', '', true);
    select created_at into v_last from notifications where company_id = c and type = 'timesheet_reminder' and created_at > now() - interval '12 hours' order by created_at desc limit 1;
    if v_last is not null and not exists (select 1 from notifications where user_id = auth.uid() and type = 'timesheet_reminder' and created_at >= v_last) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, auth.uid(), 'timesheet_reminder', 'Submit your hours', 'Your hours for this week are not submitted yet. Check them and tap Submit.', v_last);
    end if;
  end if;
  perform public.demo_inspection_example();
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;
