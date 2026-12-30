-- 0081: managers. Owner > manager > crew.
-- A manager stays a worker (role 'employee'): he logs his own hours like everybody. On top of that he has a row in "managers"
-- with what the owner lets him do, and only for the people who report to him (company_members.manager_id).
--   live      sees who of his people is working now, and their hours of this week
--   hours     approves and corrects the hours of his people, never his own
--   schedule  plans his people (and himself) on his own job sites
-- Everything is checked here, not only in the app. A company without managers works exactly as before.

create table if not exists public.managers (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  perms text[] not null default '{}' check (perms <@ array['live', 'hours', 'schedule']),
  all_sites boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create table if not exists public.manager_sites (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  primary key (company_id, user_id, job_site_id),
  foreign key (company_id, user_id) references public.managers(company_id, user_id) on delete cascade
);
create index if not exists idx_manager_sites_site on public.manager_sites (job_site_id);

-- who he reports to; empty = straight to the owner. Linked to managers, not to profiles: a second link to profiles would break the crew lists.
alter table public.company_members add column if not exists manager_id uuid;
alter table public.company_members add constraint company_members_manager_fkey foreign key (company_id, manager_id)
  references public.managers(company_id, user_id) on delete set null (manager_id);
create index if not exists idx_members_manager on public.company_members (company_id, manager_id) where manager_id is not null;
-- who corrected a shift
alter table public.time_entries add column if not exists edited_by uuid;

alter table public.managers enable row level security;
alter table public.manager_sites enable row level security;
revoke all on public.managers, public.manager_sites from anon, authenticated;
grant select on public.managers, public.manager_sites to authenticated;
create policy managers_select on public.managers for select to authenticated using (user_id = auth.uid() or is_company_owner(company_id));
create policy manager_sites_select on public.manager_sites for select to authenticated using (user_id = auth.uid() or is_company_owner(company_id));

-- ---------------------------------------------------------------- who may do what
-- Managers are part of Pro and Business.
create or replace function public.managers_on(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from client_accounts where company_id = p_company and not sample and plan = 'starter') $$;

-- The people the signed-in manager may do this for. Never himself.
create or replace function public.managed_people(p_perms text[]) returns table (company_id uuid, user_id uuid)
language sql stable security definer set search_path = public as $$
  select t.company_id, t.user_id from managers g
    join company_members me on me.company_id = g.company_id and me.user_id = g.user_id and me.status = 'active'
    join company_members t on t.company_id = g.company_id and t.manager_id = g.user_id and t.role = 'employee' and t.user_id <> g.user_id
  where g.user_id = auth.uid() and g.perms && p_perms and managers_on(g.company_id) $$;

create or replace function public.manages(p_company uuid, p_user uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from managed_people(array[p_perm]) m where m.company_id = p_company and m.user_id = p_user) $$;

create or replace function public.manages_site(p_company uuid, p_site uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from managers g
    join company_members me on me.company_id = g.company_id and me.user_id = g.user_id and me.status = 'active'
    join job_sites s on s.id = p_site and s.company_id = g.company_id and s.status <> 'bid'
    where g.company_id = p_company and g.user_id = auth.uid() and p_perm = any(g.perms) and managers_on(p_company)
      and (g.all_sites or exists (select 1 from manager_sites x where x.company_id = g.company_id and x.user_id = g.user_id and x.job_site_id = p_site))) $$;

-- Whom the signed-in person may put on the schedule: the owner everybody, a manager his people and himself.
create or replace function public.can_plan(p_company uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_company_owner(p_company) or manages(p_company, p_user, 'schedule')
    or (p_user = auth.uid() and managers_on(p_company) and exists (select 1 from managers g join company_members me on me.company_id = g.company_id and me.user_id = g.user_id and me.status = 'active'
      where g.company_id = p_company and g.user_id = p_user and 'schedule' = any(g.perms))) $$;

-- The manager who approves the hours of the signed-in worker. Empty = the owner does.
create or replace function public.my_boss(p_company uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select g.user_id from company_members t
    join managers g on g.company_id = t.company_id and g.user_id = t.manager_id and 'hours' = any(g.perms)
    join company_members b on b.company_id = g.company_id and b.user_id = g.user_id and b.status = 'active'
  where t.company_id = p_company and t.user_id = auth.uid() and g.user_id <> auth.uid() and managers_on(p_company) $$;

-- What the signed-in person may do as a manager; empty when he is not one.
create or replace function public.my_manager(p_company uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('perms', to_jsonb(g.perms), 'all_sites', g.all_sites,
    'sites', coalesce((select jsonb_agg(x.job_site_id) from manager_sites x where x.company_id = g.company_id and x.user_id = g.user_id), '[]'),
    'people', coalesce((select jsonb_agg(t.user_id) from company_members t where t.company_id = g.company_id and t.manager_id = g.user_id and t.status in ('active', 'inactive', 'suspended')), '[]'))
  from managers g join company_members me on me.company_id = g.company_id and me.user_id = g.user_id and me.status = 'active'
  where g.company_id = p_company and g.user_id = auth.uid() and managers_on(p_company) $$;

revoke all on function public.managers_on(uuid), public.managed_people(text[]), public.manages(uuid, uuid, text), public.manages_site(uuid, uuid, text),
  public.can_plan(uuid, uuid), public.my_boss(uuid), public.my_manager(uuid) from public, anon;
grant execute on function public.managers_on(uuid), public.managed_people(text[]), public.manages(uuid, uuid, text), public.manages_site(uuid, uuid, text),
  public.can_plan(uuid, uuid), public.my_boss(uuid), public.my_manager(uuid) to authenticated;

-- ---------------------------------------------------------------- what a manager can read (added to the rules that are already there)
create policy entries_manager_select on public.time_entries for select to authenticated using (
  (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['hours']) m)
  or (clock_in > now() - interval '8 days' and (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['live']) m)));
create policy breaks_manager_select on public.breaks for select to authenticated using (
  (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['hours']) m)
  or (started_at > now() - interval '8 days' and (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['live']) m)));
create policy timesheets_manager_select on public.timesheets for select to authenticated using (
  (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['hours']) m));
create policy time_corrections_manager_select on public.time_corrections for select to authenticated using (
  (company_id, employee_id) in (select m.company_id, m.user_id from managed_people(array['hours']) m));
-- a job site on a day: only his own job sites. People go through schedule_assign.
create policy schedule_sites_manager_insert on public.schedule_sites for insert to authenticated with check (manages_site(company_id, job_site_id, 'schedule'));
create policy schedule_sites_manager_update on public.schedule_sites for update to authenticated using (manages_site(company_id, job_site_id, 'schedule')) with check (manages_site(company_id, job_site_id, 'schedule'));

-- Nobody approves his own hours, not even by calling the database directly: until now the worker's own rule did not look at the new status.
drop policy if exists timesheets_emp_update on public.timesheets;
create policy timesheets_emp_update on public.timesheets for update
  using (employee_id = auth.uid() and status in ('draft', 'rejected')) with check (employee_id = auth.uid() and status in ('draft', 'rejected'));

-- ---------------------------------------------------------------- requests go to the manager first, to the owner when nobody else may decide
create or replace function public.notify_owners(p_company uuid, p_type text, p_title text, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare v_boss uuid := case when p_type in ('timesheet_submitted', 'time_correction', 'manual_time_entry') then my_boss(p_company) end;  -- sent by the worker himself
begin
  if v_boss is not null then
    perform notify(p_company, v_boss, case p_type when 'timesheet_submitted' then 'crew_timesheet' when 'time_correction' then 'crew_correction' else p_type end, p_title, p_message);
    return;
  end if;
  insert into public.notifications (company_id, user_id, type, title, message)
  select p_company, m.user_id, p_type, p_title, p_message
  from public.company_members m
  where m.company_id = p_company and m.role = 'owner' and m.status = 'active';
end $$;

-- ---------------------------------------------------------------- hours: the same functions as before, the manager may now use them for his own people
CREATE OR REPLACE FUNCTION public.review_timesheet(p_timesheet_id uuid, p_approve boolean, p_comment text DEFAULT NULL::text)
 RETURNS timesheets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ts public.timesheets; v_prev jsonb; v_owner boolean; v_by uuid; v_name text;
begin
  select * into v_ts from public.timesheets where id = p_timesheet_id;
  if not found then raise exception 'timesheet not found'; end if;
  v_owner := is_company_owner(v_ts.company_id);
  if not (v_owner or manages(v_ts.company_id, v_ts.employee_id, 'hours')) then raise exception 'not authorized'; end if;
  -- the owner can also change a decision that was already made
  if v_ts.status <> 'submitted' and not (v_owner and v_ts.status = case when p_approve then 'rejected' else 'approved' end) then raise exception 'only submitted timesheets can be reviewed'; end if;
  if not p_approve and coalesce(trim(p_comment), '') = '' then
    raise exception 'a comment is required when rejecting';
  end if;

  v_prev := to_jsonb(v_ts); v_by := v_ts.reviewed_by;
  update public.timesheets
    set status = case when p_approve then 'approved' else 'rejected' end,
        owner_comment = nullif(trim(p_comment), ''),
        reviewed_at = now(), reviewed_by = auth.uid()
  where id = v_ts.id returning * into v_ts;

  perform public.write_audit(v_ts.company_id,
    case when p_approve then 'timesheet.approved' else 'timesheet.rejected' end,
    'timesheet', v_ts.id, v_prev, to_jsonb(v_ts));
  perform public.notify(v_ts.company_id, v_ts.employee_id,
    case when p_approve then 'timesheet_approved' else 'timesheet_rejected' end,
    case when p_approve then 'Timesheet approved' else 'Timesheet rejected' end,
    coalesce(nullif(trim(p_comment), ''), 'Your weekly timesheet was reviewed.'));
  -- a manager hears about it when the owner changes his decision
  if v_prev ->> 'status' <> 'submitted' and v_by is distinct from auth.uid() and exists (select 1 from managers where company_id = v_ts.company_id and user_id = v_by) then
    select full_name into v_name from profiles where id = v_ts.employee_id;
    perform notify(v_ts.company_id, v_by, 'crew_timesheet', 'The owner changed your decision', coalesce(v_name, 'A worker') || ', ' || week_label(v_ts.week_start) || ': ' || case when p_approve then 'approved' else 'sent back' end || '.');
  end if;
  return v_ts;
end;
$function$;
CREATE OR REPLACE FUNCTION public.decide_time_correction(p_id uuid, p_approve boolean, p_owner_note text DEFAULT NULL::text)
 RETURNS time_corrections
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.time_corrections; e public.time_entries; ne public.time_entries;
begin
  select * into r from public.time_corrections where id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if not (is_company_owner(r.company_id) or manages(r.company_id, r.employee_id, 'hours')) then raise exception 'not authorized'; end if;
  if r.status <> 'pending' then raise exception 'this request was already decided'; end if;
  if p_approve then
    if r.kind = 'out' then
      select * into e from public.time_entries where id = r.entry_id for update;
      if not found or e.clock_out is not null then raise exception 'this shift is already closed'; end if;
      update public.time_entries set clock_out = r.requested_out, status = 'edited', owner_note = coalesce(nullif(trim(p_owner_note), ''), 'Clock out added after request'), edited_by = auth.uid() where id = e.id returning * into ne;
      perform public.write_audit(r.company_id, 'time_entry.correction', 'time_entry', ne.id, to_jsonb(e), to_jsonb(ne));
    else
      insert into public.time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, employee_note, owner_note, status, edited_by)
      values (r.company_id, r.employee_id, r.job_site_id, r.requested_in, r.requested_out, r.note, coalesce(nullif(trim(p_owner_note), ''), 'Added after request'), 'edited', auth.uid())
      returning * into ne;
      perform public.write_audit(r.company_id, 'time_entry.correction', 'time_entry', ne.id, null, to_jsonb(ne));
    end if;
  end if;
  update public.time_corrections set status = case when p_approve then 'approved' else 'rejected' end, owner_note = nullif(trim(p_owner_note), ''), decided_by = auth.uid(), decided_at = now()
    where id = p_id returning * into r;
  insert into public.notifications (company_id, user_id, type, title, message)
  values (r.company_id, r.employee_id, 'time_correction', case when p_approve then 'Hours correction approved' else 'Hours correction rejected' end,
          case when p_approve then 'Your manager fixed your hours.' else coalesce('Your manager did not approve it: ' || r.owner_note, 'Your manager did not approve the request.') end);
  return r;
end $function$;
CREATE OR REPLACE FUNCTION public.edit_time_entry(p_id uuid, p_clock_in timestamp with time zone, p_clock_out timestamp with time zone DEFAULT NULL::timestamp with time zone, p_job_site_id uuid DEFAULT NULL::uuid, p_owner_note text DEFAULT NULL::text)
 RETURNS time_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prev public.time_entries;
  v_entry public.time_entries;
  v_status text;
begin
  select * into v_prev from public.time_entries where id = p_id;
  if not found then raise exception 'time entry not found'; end if;
  if not is_company_owner(v_prev.company_id) then
    if not manages(v_prev.company_id, v_prev.employee_id, 'hours') then raise exception 'not authorized'; end if;
    if p_job_site_id is distinct from v_prev.job_site_id and p_job_site_id is not null and not manages_site(v_prev.company_id, p_job_site_id, 'hours') then raise exception 'This job site is not one of yours.'; end if;
  end if;
  if p_clock_out is not null and p_clock_out <= p_clock_in then
    raise exception 'clock-out must be after clock-in';
  end if;

  v_status := case when p_clock_out is null then 'incomplete' else 'edited' end;

  update public.time_entries set
    clock_in = p_clock_in,
    clock_out = p_clock_out,
    job_site_id = coalesce(p_job_site_id, job_site_id),
    owner_note = p_owner_note,
    status = v_status,
    edited_by = auth.uid()
  where id = p_id
  returning * into v_entry;

  perform public.write_audit(v_prev.company_id, 'time_entry.edited', 'time_entry',
    v_entry.id, to_jsonb(v_prev), to_jsonb(v_entry));
  return v_entry;
end;
$function$;
CREATE OR REPLACE FUNCTION public.submit_timesheet(p_timesheet_id uuid, p_comment text DEFAULT NULL::text)
 RETURNS timesheets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ts public.timesheets; v_prev jsonb; v_name text; v_left int; v_tz text; v_msg text; v_boss uuid;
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
  v_boss := my_boss(v_ts.company_id);   -- his manager gets it, or the owner when there is none
  -- active crew with hours in that week who did not submit yet
  select count(*) into v_left from company_members m
    where m.company_id = v_ts.company_id and m.role = 'employee' and m.status = 'active' and (v_boss is null or m.manager_id = v_boss)
      and not exists (select 1 from timesheets t where t.company_id = m.company_id and t.employee_id = m.user_id and t.week_start = v_ts.week_start and t.status in ('submitted', 'approved', 'exported'))
      and calc_worked_minutes(m.user_id, m.company_id, v_tz, v_ts.week_start, v_ts.week_end) > 0;
  v_msg := v_name || ' submitted ' || hours_label(v_ts.regular_minutes + v_ts.overtime_minutes) || ' for ' || week_label(v_ts.week_start) || '.';
  if v_left = 0 then
    perform public.notify_owners(v_ts.company_id, 'timesheet_submitted', 'All hours are in', v_msg || ' Everybody with hours that week has submitted. You can approve them now.');
  else
    perform public.notify_owners(v_ts.company_id, 'timesheet_submitted', v_name || ' submitted hours', v_msg || ' Still waiting for ' || v_left || '.');
  end if;
  return v_ts;
end $function$;
CREATE OR REPLACE FUNCTION public.system_submit_company_timesheets(p_company uuid, p_week_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tz text; emp record; m int; v_id uuid; n int := 0; v_sent uuid[] := '{}'; b record;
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
      n := n + 1; v_sent := v_sent || emp.user_id::uuid;
      perform notify(p_company, emp.user_id, 'timesheet_auto_submitted', 'Your hours were submitted',
        hours_label(m) || ' for ' || week_label(p_week_start) || ' went to your manager automatically.');
    end if;
  end loop;
  if n > 0 then
    perform notify_owners(p_company, 'timesheet_auto_submitted', 'Hours are ready to approve',
      n || case when n = 1 then ' timesheet' else ' timesheets' end || ' for ' || week_label(p_week_start) || ' came in automatically.');
  end if;
  for b in select g.user_id, count(*) as c from managers g
      join company_members me on me.company_id = g.company_id and me.user_id = g.user_id and me.status = 'active'
      join company_members t on t.company_id = g.company_id and t.manager_id = g.user_id and t.user_id = any(v_sent)
      where g.company_id = p_company and 'hours' = any(g.perms) and managers_on(p_company) group by g.user_id loop
    perform notify(p_company, b.user_id, 'crew_timesheet', 'Hours are ready to approve',
      b.c || case when b.c = 1 then ' timesheet' else ' timesheets' end || ' from your crew for ' || week_label(p_week_start) || ' came in automatically.');
  end loop;
  return n;
end $function$;
drop function public.send_hours_reminder(uuid, date, text);
CREATE OR REPLACE FUNCTION public.send_hours_reminder(p_company uuid, p_week date, p_note text, p_only uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tz text; e record; n int := 0; n_mail int := 0; n_push int := 0; m int; has_mail boolean; has_push boolean; made_up boolean;
begin
  select timezone into v_tz from companies where id = p_company;
  for e in
    select cm.user_id from company_members cm
    where cm.company_id = p_company and cm.role = 'employee' and cm.status = 'active' and (p_only is null or cm.user_id = any(p_only))
      and not exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = cm.user_id and t.week_start = p_week and t.status in ('submitted', 'approved', 'exported'))
  loop
    m := calc_worked_minutes(e.user_id, p_company, v_tz, p_week, p_week + 6);
    made_up := is_demo_company(p_company) and exists (select 1 from profiles where id = e.user_id and email like '%@crew.volttrack-demo.example');
    insert into notifications (company_id, user_id, type, title, message, emailed_at, pushed_at)
    values (p_company, e.user_id, 'timesheet_reminder', 'Submit your hours',
      'Your hours for ' || week_label(p_week) || ' are not submitted yet. '
      || case when m > 0 then hours_label(m) || ' recorded so far. Check them and tap Submit.' else 'Nothing is recorded yet. Add your hours and tap Submit.' end
      || coalesce(' ' || p_note, ''), case when made_up then now() end, case when made_up then now() end);
    has_mail := made_up or notification_email(e.user_id) is not null;
    has_push := made_up or exists (select 1 from push_targets(e.user_id, p_company));
    n := n + 1; n_mail := n_mail + has_mail::int; n_push := n_push + has_push::int;
  end loop;
  if n > 0 and p_only is null then
    perform notify_owners(p_company, 'reminder_sent', 'Reminder sent',
      n || case when n = 1 then ' crew member was' else ' crew members were' end || ' asked to submit hours for ' || week_label(p_week)
      || '. By email: ' || n_mail || '. Phone alert: ' || n_push || '.');
  end if;
  return n;
end $function$;
revoke all on function public.send_hours_reminder(uuid, date, text, uuid[]) from public, anon, authenticated;
CREATE OR REPLACE FUNCTION public.request_timesheet_submission(p_company uuid, p_message text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_today date; v_note text := nullif(left(trim(p_message), 300), ''); n int := 0; v_only uuid[];
begin
  if not is_company_owner(p_company) then   -- a manager reminds only his own people
    select array_agg(m.user_id) into v_only from managed_people(array['hours']) m where m.company_id = p_company;
    if v_only is null then raise exception 'not authorized'; end if;
  end if;
  if not is_demo_company(p_company) and exists (select 1 from notifications where company_id = p_company and type = 'timesheet_reminder' and (v_only is null or user_id = any(v_only)) and created_at > now() - interval '15 minutes') then
    raise exception 'A reminder went out a few minutes ago. Please wait 15 minutes.';
  end if;
  select (now() at time zone timezone)::date into v_today from companies where id = p_company;
  if is_demo_company(p_company) then v_note := null; end if;  -- demo visitors cannot send their own words to each other
  if exists (select 1 from company_members m join companies c on c.id = m.company_id
      where m.company_id = p_company and m.role = 'employee' and m.status = 'active' and (v_only is null or m.user_id = any(v_only))
        and not exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = m.user_id and t.week_start = auto_submit_week(v_today) and t.status in ('submitted', 'approved', 'exported'))
        and calc_worked_minutes(m.user_id, p_company, c.timezone, auto_submit_week(v_today), auto_submit_week(v_today) + 6) > 0) then
    n := send_hours_reminder(p_company, auto_submit_week(v_today), v_note, v_only);
  end if;
  if n = 0 then n := send_hours_reminder(p_company, date_trunc('week', v_today)::date, v_note, v_only); end if;
  return n;
end $function$;
-- ---------------------------------------------------------------- schedule
CREATE OR REPLACE FUNCTION public.schedule_assign(p_company uuid, p_day date, p_user uuid, p_schedule uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare old record; v_knew boolean;
begin
  if not can_plan(p_company, p_user) then raise exception 'You can plan only your own people'; end if;
  if p_schedule is not null and not is_company_owner(p_company) and not exists (select 1 from schedule_sites x where x.id = p_schedule and manages_site(p_company, x.job_site_id, 'schedule')) then
    raise exception 'This job site is not one of yours.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company::text || p_day || p_user, 79));
  if p_schedule is not null then
    if not exists (select 1 from schedule_sites where id = p_schedule and company_id = p_company and day = p_day) then raise exception 'This job site is not on that day anymore. Refresh the page.'; end if;
    if not exists (select 1 from company_members where company_id = p_company and user_id = p_user and status = 'active') then raise exception 'This person is not on your crew anymore.'; end if;
  end if;
  select c.schedule_id, coalesce(c.notified_at, s.sent_at) is not null as told into old
    from schedule_crew c join schedule_sites s on s.id = c.schedule_id where c.company_id = p_company and c.day = p_day and c.user_id = p_user;
  if old.schedule_id is not distinct from p_schedule then return 'none'; end if;
  v_knew := coalesce(old.told, false);
  delete from schedule_crew where company_id = p_company and day = p_day and user_id = p_user;
  if p_schedule is not null then
    insert into schedule_crew (schedule_id, company_id, day, user_id) values (p_schedule, p_company, p_day, p_user);
  end if;
  return schedule_tell(p_company, p_day, p_user, v_knew);
end $function$;
CREATE OR REPLACE FUNCTION public.schedule_remove_site(p_schedule uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s schedule_sites; people uuid[]; u uuid;
begin
  select * into s from schedule_sites where id = p_schedule;
  if not found then return; end if;
  if not is_company_owner(s.company_id) then
    if not manages_site(s.company_id, s.job_site_id, 'schedule') then raise exception 'This job site is not one of yours.'; end if;
    if exists (select 1 from schedule_crew where schedule_id = s.id and not can_plan(s.company_id, user_id)) then raise exception 'Somebody from another crew is here too. Take off your own people instead.'; end if;
  end if;
  select array_agg(user_id) into people from schedule_crew where schedule_id = s.id and coalesce(notified_at, s.sent_at) is not null;
  delete from schedule_sites where id = s.id;
  foreach u in array coalesce(people, '{}') loop perform schedule_tell(s.company_id, s.day, u, true); end loop;
end $function$;
CREATE OR REPLACE FUNCTION public.schedule_send(p_company uuid, p_day date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c record; n int := 0; v_owner boolean := is_company_owner(p_company);
begin
  if not (v_owner or can_plan(p_company, auth.uid())) then raise exception 'not authorized'; end if;
  for c in select x.user_id, coalesce(x.notified_at, s.sent_at) as told from schedule_crew x join schedule_sites s on s.id = x.schedule_id
    where x.company_id = p_company and x.day = p_day and (v_owner or can_plan(p_company, x.user_id))
      and (coalesce(x.notified_at, s.sent_at) is null or s.changed_at > coalesce(x.notified_at, s.sent_at)) loop
    perform schedule_tell(p_company, p_day, c.user_id, c.told is not null);
    n := n + 1;
  end loop;
  if v_owner then update schedule_sites set sent_at = now() where company_id = p_company and day = p_day; end if;
  return n;
end $function$;
-- "Copy previous day" for a manager: his people, his job sites. Nobody is told until he taps Send.
create or replace function public.schedule_copy_mine(p_company uuid, p_from date, p_to date) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_row uuid; n int := 0;
begin
  if not can_plan(p_company, auth.uid()) then raise exception 'not authorized'; end if;
  for r in select s.job_site_id, s.start_time, s.note, c.user_id from schedule_sites s join schedule_crew c on c.schedule_id = s.id
    where s.company_id = p_company and s.day = p_from and can_plan(p_company, c.user_id) and manages_site(p_company, s.job_site_id, 'schedule')
      and not exists (select 1 from schedule_crew x where x.company_id = p_company and x.day = p_to and x.user_id = c.user_id)   -- who already has a place stays there
      and exists (select 1 from company_members m where m.company_id = p_company and m.user_id = c.user_id and m.status = 'active') loop
    insert into schedule_sites (company_id, day, job_site_id, start_time, note) values (p_company, p_to, r.job_site_id, r.start_time, r.note) on conflict (company_id, day, job_site_id) do nothing;
    select id into v_row from schedule_sites where company_id = p_company and day = p_to and job_site_id = r.job_site_id;
    insert into schedule_crew (schedule_id, company_id, day, user_id) values (v_row, p_company, p_to, r.user_id) on conflict do nothing;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to copy on that day.'; end if;
  return n;
end $$;

-- ---------------------------------------------------------------- the owner's form. Only the owner, never a manager.
create or replace function public.manager_save(p_company uuid, p_user uuid, p_perms text[], p_all_sites boolean, p_sites uuid[], p_people uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare old managers; v_member company_members; v_perms text[] := (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_perms, '{}')) x);
begin
  if not is_company_owner(p_company) then raise exception 'Only the owner can appoint a manager'; end if;
  if not managers_on(p_company) then raise exception 'Managers are part of the Pro and Business plans.'; end if;
  if not v_perms <@ array['live', 'hours', 'schedule'] then raise exception 'Unknown permission'; end if;
  select * into v_member from company_members where company_id = p_company and user_id = p_user for update;
  if not found or v_member.role <> 'employee' or v_member.status = 'removed' then raise exception 'This person is not on your crew anymore.'; end if;
  select * into old from managers where company_id = p_company and user_id = p_user for update;

  insert into managers (company_id, user_id, perms, all_sites) values (p_company, p_user, v_perms, coalesce(p_all_sites, true))
    on conflict (company_id, user_id) do update set perms = excluded.perms, all_sites = excluded.all_sites, updated_at = clock_timestamp();
  delete from manager_sites where company_id = p_company and user_id = p_user;
  if not coalesce(p_all_sites, true) then
    insert into manager_sites (company_id, user_id, job_site_id) select p_company, p_user, s.id from job_sites s where s.company_id = p_company and s.id = any(coalesce(p_sites, '{}'));
  end if;
  -- his people. A worker has one manager, and a manager answers to the owner.
  update company_members set manager_id = null where company_id = p_company and (user_id = p_user or (manager_id = p_user and not user_id = any(coalesce(p_people, '{}')))) and manager_id is not null;
  update company_members m set manager_id = p_user where m.company_id = p_company and m.role = 'employee' and m.status <> 'removed' and m.user_id = any(coalesce(p_people, '{}')) and m.user_id <> p_user
    and not exists (select 1 from managers g where g.company_id = p_company and g.user_id = m.user_id) and m.manager_id is distinct from p_user;

  perform write_audit(p_company, case when old.user_id is null then 'manager.added' else 'manager.changed' end, 'company_member', v_member.id,
    case when old.user_id is not null then to_jsonb(old) end, jsonb_build_object('perms', v_perms, 'all_sites', p_all_sites, 'sites', p_sites, 'people', p_people));
  if old.user_id is null then
    perform notify(p_company, p_user, 'manager', 'You are a manager now', 'Open My crew to see your people.');
  elsif not (old.perms @> v_perms and old.perms <@ v_perms) then
    perform notify(p_company, p_user, 'manager', 'Your manager rights changed', case when v_perms = '{}' then 'Everything is off for now.' else 'You can: '
      || (select string_agg(case x when 'live' then 'see who is working' when 'hours' then 'approve hours' else 'plan the schedule' end, ', ' order by x) from unnest(v_perms) x) || '.' end);
  end if;
end $$;

create or replace function public.manager_remove(p_company uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare old managers;
begin
  if not is_company_owner(p_company) then raise exception 'Only the owner can remove a manager'; end if;
  delete from managers where company_id = p_company and user_id = p_user returning * into old;   -- his people go back to the owner by themselves
  if old.user_id is null then return; end if;
  perform write_audit(p_company, 'manager.removed', 'company_member', (select id from company_members where company_id = p_company and user_id = p_user), to_jsonb(old), null);
  perform notify(p_company, p_user, 'manager', 'You are not a manager anymore', 'Your people report to the owner now. Your own hours stay as they are.');
end $$;

-- One worker to another manager, or straight to the owner (p_manager empty).
create or replace function public.member_set_manager(p_company uuid, p_user uuid, p_manager uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_company_owner(p_company) then raise exception 'Only the owner can change this'; end if;
  if p_manager is not null and (p_manager = p_user or not exists (select 1 from managers where company_id = p_company and user_id = p_manager)) then raise exception 'This person is not a manager.'; end if;
  if p_manager is not null and exists (select 1 from managers where company_id = p_company and user_id = p_user) then raise exception 'A manager reports to the owner.'; end if;
  update company_members set manager_id = p_manager where company_id = p_company and user_id = p_user and role = 'employee' and status <> 'removed';
end $$;

revoke all on function public.schedule_copy_mine(uuid, date, date), public.manager_save(uuid, uuid, text[], boolean, uuid[], uuid[]), public.manager_remove(uuid, uuid), public.member_set_manager(uuid, uuid, uuid),
  public.notify_owners(uuid, text, text, text) from public, anon;
revoke execute on function public.notify_owners(uuid, text, text, text) from authenticated;   -- only our own functions call it
grant execute on function public.schedule_copy_mine(uuid, date, date), public.manager_save(uuid, uuid, text[], boolean, uuid[], uuid[]), public.manager_remove(uuid, uuid), public.member_set_manager(uuid, uuid, uuid) to authenticated;

create or replace function public.notification_wants_email(p_type text) returns boolean language sql immutable as $$
  select p_type like 'timesheet\_%' or p_type in ('reminder_sent', 'time_correction', 'inspection_reminder', 'crew_timesheet', 'crew_correction') $$;

CREATE OR REPLACE FUNCTION public.remove_member(p_member_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.company_members; v_today date;
begin
  select * into m from company_members where id = p_member_id for update;
  if not found then raise exception 'Crew member not found'; end if;
  if not is_company_owner(m.company_id) then raise exception 'Only the owner can delete a crew member'; end if;
  if m.role = 'owner' then raise exception 'An owner cannot be deleted here'; end if;
  if m.status = 'removed' then return; end if;
  select (now() at time zone timezone)::date into v_today from companies where id = m.company_id;

  -- close a shift that is still running, so its hours are kept
  update breaks b set ended_at = greatest(now(), b.started_at + interval '1 second')
    from time_entries t where t.id = b.time_entry_id and t.company_id = m.company_id and t.employee_id = m.user_id
      and t.clock_out is null and b.ended_at is null;
  update time_entries set clock_out = greatest(now(), clock_in + interval '1 second'), status = 'completed'
    where company_id = m.company_id and employee_id = m.user_id and clock_out is null;

  -- nothing new is planned for them
  delete from job_site_assignments where company_id = m.company_id and employee_id = m.user_id;
  delete from schedule_crew where company_id = m.company_id and user_id = m.user_id and day >= v_today;
  update vehicles set driver_id = null where company_id = m.company_id and driver_id = m.user_id;
  update inspections set assignee_ids = array_remove(assignee_ids, m.user_id)
    where company_id = m.company_id and status = 'scheduled' and m.user_id = any(assignee_ids);
  delete from chat_channel_members cm using chat_channels ch
    where ch.id = cm.channel_id and ch.company_id = m.company_id and cm.user_id = m.user_id;

  delete from managers where company_id = m.company_id and user_id = m.user_id;  -- his people go back to the owner
  update company_members set status = 'removed' where id = m.id;
  perform write_audit(m.company_id, 'employee.removed', 'company_member', m.id, to_jsonb(m), null);
end $function$;
-- ---------------------------------------------------------------- the demo
CREATE OR REPLACE FUNCTION public.demo_copy_rows(p_table text, p_copy uuid, p_visitor uuid, p_crew uuid[], p_where text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_cols text; v_vals text; tpl constant text := quote_literal('de300000-0000-4000-8000-000000000001');
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
    string_agg(case
      when a.attname = 'company_id' then '$1'
      when a.attname = 'id' or r.ref in ('own') then format('md5(t.%1$I::text || $1::text)::uuid', a.attname)
      when r.ref = 'person' then format('case when t.%1$I is null then null when t.%1$I = any($3) then md5(t.%1$I::text || $1::text)::uuid else $2 end', a.attname)
      when a.attname in ('manager_id', 'edited_by') then format('case when t.%1$I = any($3) then md5(t.%1$I::text || $1::text)::uuid end', a.attname)  -- a person, but the column has no link to profiles of its own
      when a.atttypid = 'uuid[]'::regtype then format('(select coalesce(array_agg(md5(x::text || $1::text)::uuid), ''{}'') from unnest(t.%1$I) x where x = any($3))', a.attname)
      else format('t.%I', a.attname) end, ', ' order by a.attnum)
  into v_cols, v_vals
  from pg_attribute a
  left join lateral (
    select case when c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) then 'person' else 'own' end as ref
    from pg_constraint c where c.conrelid = a.attrelid and c.contype = 'f' and c.conkey = array[a.attnum] limit 1) r on true
  where a.attrelid = ('public.' || quote_ident(p_table))::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
  execute format('insert into public.%I (%s) select %s from public.%I t where %s', p_table, v_cols, v_vals, p_table, coalesce(p_where, 't.company_id = ' || tpl))
    using p_copy, p_visitor, p_crew;
end $function$;
CREATE OR REPLACE FUNCTION public.demo_copy_make(p_visitor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare tpl constant uuid := 'de300000-0000-4000-8000-000000000001'; c uuid := gen_random_uuid(); crew uuid[]; old uuid; t text;
begin
  for old in select company_id from demo_copies order by opened_at desc offset 59 for update skip locked loop perform demo_copy_delete(old); end loop;

  select array_agg(m.user_id) into crew from company_members m join profiles p on p.id = m.user_id
    where m.company_id = tpl and p.email like '%@crew.volttrack-demo.example';
  if crew is null then raise exception 'The demo is being rebuilt. Try again in a minute.'; end if;

  perform set_config('vt.quiet', '1', true);  -- nothing here rings a phone
  insert into companies select (jsonb_populate_record(x, jsonb_build_object('id', c, 'created_at', now(), 'updated_at', now()))).* from companies x where x.id = tpl;
  insert into demo_copies (company_id, user_id) values (c, p_visitor);

  -- the crew: made-up people without an email login. is_anonymous, so the nightly wipe takes them too.
  insert into auth.users (instance_id, id, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
    select '00000000-0000-0000-0000-000000000000', md5(p.id::text || c::text)::uuid, 'authenticated', 'authenticated', '{}', jsonb_build_object('full_name', p.full_name, 'demo_copy', c), now(), now(), true
    from profiles p where p.id = any(crew);
  insert into profiles select (jsonb_populate_record(x, jsonb_build_object('id', md5(x.id::text || c::text)))).* from profiles x where x.id = any(crew)
    on conflict (id) do update set full_name = excluded.full_name, email = excluded.email, phone = excluded.phone, avatar_url = excluded.avatar_url;

  foreach t in array array['managers', 'company_members', 'employee_rates', 'material_categories', 'job_sites', 'manager_sites', 'job_site_assignments', 'time_entries', 'breaks', 'timesheets', 'time_corrections', 'materials',
    'bids', 'inspections', 'schedule_sites', 'schedule_crew', 'garage_items', 'garage_moves', 'vehicles', 'vehicle_services', 'vehicle_expenses', 'vehicle_docs', 'vehicle_issues',
    'plan_versions', 'plan_sheets', 'plan_items', 'plan_work', 'punch_lists', 'plan_issues', 'plan_drawings', 'plan_ai_pages', 'plan_symbols', 'panels', 'panel_breakers', 'panel_links', 'chat_channels'] loop
    perform demo_copy_rows(t, c, p_visitor, crew, case
      when t in ('managers', 'manager_sites', 'company_members', 'employee_rates', 'schedule_crew') then format('t.company_id = %L and t.user_id = any($3)', tpl)
      when t in ('job_site_assignments', 'time_entries', 'breaks', 'timesheets', 'time_corrections') then format('t.company_id = %L and t.employee_id = any($3)', tpl) end);
  end loop;
  perform demo_copy_rows('chat_channel_members', c, p_visitor, crew, format('t.user_id = any($3) and t.channel_id in (select id from chat_channels where company_id = %L)', tpl));
  perform demo_copy_rows('chat_messages', c, p_visitor, crew, format('t.sender_id = any($3) and t.channel_id in (select id from chat_channels where company_id = %L)', tpl));
  delete from notifications where company_id = c;
  perform set_config('vt.quiet', '', true);
  return c;
end $function$;
CREATE OR REPLACE FUNCTION public.demo_email(p_email text, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  insert into demo_emails as d (email, role) values (v, case when p_role in ('owner', 'manager', 'employee') then p_role else 'none' end)
    on conflict (email) do update set role = case when excluded.role = 'none' then d.role else excluded.role end, last_at = now(),
      visits = d.visits + case when d.last_at < now() - interval '30 minutes' then 1 else 0 end;
end $function$;
CREATE OR REPLACE FUNCTION public.demo_reset()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  perform set_config('vt.wiping', '1', true);  -- from here on, any delete that touches a real company stops everything
  perform public.demo_reset_seeded();
  perform public.demo_fill();
  perform public.demo_seed_managers();
  delete from job_sites where company_id = public.demo_company_id() and status = 'bid';  -- the bids go with them
  delete from bids where company_id = public.demo_company_id();
  delete from notifications where company_id = public.demo_company_id();
  perform public.demo_seed_clients();
  perform set_config('vt.wiping', '', true);
end $function$;
CREATE OR REPLACE FUNCTION public.demo_join(p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); c uuid; v_last timestamptz; v_ts record;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Demo access is only for demo sessions'; end if;
  if p_role not in ('owner', 'manager', 'employee') then raise exception 'Unknown role'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 75));  -- a double tap makes one copy
  select company_id into c from demo_copies where user_id = v_uid;
  if c is null then c := demo_copy_make(v_uid); else update demo_copies set opened_at = now() where company_id = c; end if;
  perform set_config('vt.demo_copy', c::text, true);  -- the helpers below now work on this copy

  perform demo_manager_stop(c, v_uid);  -- the crew he ran a minute ago goes back to its manager
  update profiles set full_name = case p_role when 'owner' then 'Demo Owner' else 'Demo Employee' end where id = v_uid;
  delete from company_members where user_id = v_uid and company_id <> c;  -- the shared demo from before, or a sample company
  insert into company_members (company_id, user_id, role, status) values (c, v_uid, case p_role when 'owner' then 'owner' else 'employee' end, 'active')
    on conflict (company_id, user_id) do update set role = excluded.role, status = 'active', updated_at = now();
  insert into chat_channel_members (channel_id, user_id) select id, v_uid from chat_channels where company_id = c and type = 'group' on conflict do nothing;
  perform demo_refresh_shifts();
  if p_role = 'manager' then perform demo_manager_start(c, v_uid); end if;

  if p_role = 'owner' then
    -- hours this visitor sent as Employee are announced to him as Owner
    select week_start, regular_minutes + overtime_minutes as mins, submitted_at into v_ts from timesheets
      where company_id = c and employee_id = v_uid and status = 'submitted' and submitted_at > now() - interval '12 hours' order by submitted_at desc limit 1;
    if found and not exists (select 1 from notifications where user_id = v_uid and type = 'timesheet_submitted' and created_at >= v_ts.submitted_at) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, v_uid, 'timesheet_submitted', 'Demo Employee submitted hours', 'Demo Employee submitted ' || hours_label(v_ts.mins) || ' for ' || week_label(v_ts.week_start) || '. You can approve them now.', v_ts.submitted_at);
    end if;
  else
    insert into job_site_assignments (company_id, job_site_id, employee_id)
      select c, id, v_uid from job_sites where company_id = c and status in ('planned', 'active', 'paused') on conflict (job_site_id, employee_id) do nothing;
    perform set_config('vt.quiet', '1', true);  -- example messages do not ring the phone
    perform demo_fill_employee(v_uid);
    perform set_config('vt.quiet', '', true);
    select created_at into v_last from notifications where company_id = c and type = 'timesheet_reminder' and created_at > now() - interval '12 hours' order by created_at desc limit 1;
    if v_last is not null and not exists (select 1 from notifications where user_id = v_uid and type = 'timesheet_reminder' and created_at >= v_last) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, v_uid, 'timesheet_reminder', 'Submit your hours', 'Your hours for this week are not submitted yet. Check them and tap Submit.', v_last);
    end if;
  end if;
  perform demo_inspection_example();
end $function$;

-- In the demo the visitor can be Owner, Manager or Employee. As Manager he takes the place of the manager the owner changed last,
-- with that manager's people and rights, so what he switched off as Owner is really off when he comes back as Manager.
alter table public.demo_copies add column if not exists acting_for uuid;
alter table public.demo_copies add column if not exists acting_since timestamptz;

create or replace function public.demo_manager_stop(p_company uuid, p_visitor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d demo_copies;
begin
  select * into d from demo_copies where company_id = p_company;
  if d.acting_for is null then return; end if;
  if exists (select 1 from managers where company_id = p_company and user_id = d.acting_for) then
    update company_members set manager_id = d.acting_for where company_id = p_company and manager_id = p_visitor;
  end if;
  -- what he decided stays under the manager's name
  update timesheets set reviewed_by = d.acting_for where company_id = p_company and reviewed_by = p_visitor and reviewed_at >= d.acting_since;
  update time_corrections set decided_by = d.acting_for where company_id = p_company and decided_by = p_visitor and decided_at >= d.acting_since;
  update time_entries set edited_by = d.acting_for where company_id = p_company and edited_by = p_visitor and updated_at >= d.acting_since and employee_id <> p_visitor;
  delete from managers where company_id = p_company and user_id = p_visitor;
  update demo_copies set acting_for = null, acting_since = null where company_id = p_company;
end $$;

create or replace function public.demo_manager_start(p_company uuid, p_visitor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m managers;
begin
  select g.* into m from managers g join company_members x on x.company_id = g.company_id and x.user_id = g.user_id and x.status = 'active'
    where g.company_id = p_company and g.user_id <> p_visitor order by g.updated_at desc limit 1;
  if not found then raise exception 'There is no manager yet. Enter as Owner, open Crew and make somebody a manager.'; end if;
  insert into managers (company_id, user_id, perms, all_sites) values (p_company, p_visitor, m.perms, m.all_sites);
  insert into manager_sites (company_id, user_id, job_site_id) select company_id, p_visitor, job_site_id from manager_sites where company_id = p_company and user_id = m.user_id;
  update company_members set manager_id = null where company_id = p_company and user_id = p_visitor;
  update company_members set manager_id = p_visitor where company_id = p_company and manager_id = m.user_id;
  update demo_copies set acting_for = m.user_id, acting_since = clock_timestamp() where company_id = p_company;
  update profiles set full_name = (select full_name from profiles where id = m.user_id) where id = p_visitor;
end $$;

-- Sample teams: Mike Torres with three people and all rights, Luis Ortega with one and only a look at who is working.
create or replace function public.demo_seed_managers() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare c uuid := demo_company_id(); mike uuid; luis uuid; danny uuid; s uuid; tz text := 'America/New_York'; sat date := date_trunc('week', now() at time zone 'America/New_York')::date - 2;
begin
  if exists (select 1 from managers where company_id = c) then return; end if;
  select max(p.id::text) filter (where p.full_name = 'Mike Torres')::uuid, max(p.id::text) filter (where p.full_name = 'Luis Ortega')::uuid, max(p.id::text) filter (where p.full_name = 'Danny Kowalski')::uuid into mike, luis, danny
    from company_members m join profiles p on p.id = m.user_id where m.company_id = c and m.role = 'employee' and m.status = 'active' and p.email like '%@crew.volttrack-demo.example';
  if luis is not null then
    insert into managers (company_id, user_id, perms, all_sites, updated_at) values (c, luis, array['live'], false, now() - interval '1 hour');
    insert into manager_sites select c, luis, id from job_sites where company_id = c and name in ('Lincoln Elementary Gym', 'Main Street Retail Center');
    update company_members m set manager_id = luis from profiles p where p.id = m.user_id and m.company_id = c and m.role = 'employee' and p.full_name = 'Ryan Mitchell';
  end if;
  if mike is not null then
    insert into managers (company_id, user_id, perms, all_sites, created_at) values (c, mike, array['live', 'hours', 'schedule'], false, now() - interval '1 day');
    insert into manager_sites select c, mike, id from job_sites where company_id = c and name in ('Westfield Elementary', 'Oak Street Medical Office', 'Riverside High School');
    update company_members m set manager_id = mike from profiles p where p.id = m.user_id and m.company_id = c and m.role = 'employee' and p.full_name in ('Jake Sullivan', 'Carlos Rivera', 'Danny Kowalski');
    update timesheets t set reviewed_by = mike from company_members m where t.company_id = c and m.company_id = c and m.user_id = t.employee_id and m.manager_id = mike and t.status = 'approved' and t.reviewed_by is null;
    -- one request waiting for him
    select id into s from job_sites where company_id = c and name = 'Westfield Elementary';
    if danny is not null and s is not null and not exists (select 1 from time_corrections where company_id = c) then
      insert into time_corrections (company_id, employee_id, kind, job_site_id, requested_in, requested_out, note, created_at)
      values (c, danny, 'in', s, (sat + time '08:00') at time zone tz, (sat + time '12:00') at time zone tz, 'Saturday, labels on panel LP-2. I forgot to clock in.', now() - interval '3 hours');
    end if;
  end if;
end $$;
revoke all on function public.demo_manager_stop(uuid, uuid), public.demo_manager_start(uuid, uuid), public.demo_seed_managers() from public, anon, authenticated;

-- the demo that is open right now gets them too
do $$ declare r record; begin
  perform demo_seed_managers();
  for r in select company_id from demo_copies loop
    perform set_config('vt.demo_copy', r.company_id::text, true);
    perform demo_seed_managers();
  end loop;
  perform set_config('vt.demo_copy', '', true);
end $$;
