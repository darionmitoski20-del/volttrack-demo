-- ============================================================================
-- Schedule: a worker gets his alert (bell + phone) the moment the owner picks him for a job site.
--
-- * Moved to another job site, or taken off a day he already knew about: he is told that too.
-- * Days in the past are never announced.
-- * "Send" is left for what is not announced yet: a copied day, a new start time or note.
--   It goes only to the people who do not have the latest version.
-- * The demo's crew is made up and has no phones, so the visitor's own phone shows what the worker would get
--   (only when he turned on phone alerts).
-- ============================================================================
alter table public.schedule_crew add column if not exists notified_at timestamptz;
alter table public.schedule_sites add column if not exists changed_at timestamptz;

create or replace function public.schedule_site_changed() returns trigger language plpgsql set search_path = public as $$
begin
  if new.start_time is distinct from old.start_time or new.note is distinct from old.note then new.changed_at := clock_timestamp(); end if;
  return new;
end $$;
drop trigger if exists trg_schedule_site_changed on public.schedule_sites;
create trigger trg_schedule_site_changed before update on public.schedule_sites for each row execute function public.schedule_site_changed();

-- Tell one person where he works that day (as it is now). Returns: phone / app / demo / none.
create or replace function public.schedule_tell(p_company uuid, p_day date, p_user uuid, p_again boolean) returns text
language plpgsql security definer set search_path = public as $$
declare r record; v_day text := to_char(p_day, 'Dy, Mon FMDD'); v_title text; v_text text; v_demo boolean; v_name text;
begin
  if p_day < (select (now() at time zone timezone)::date from companies where id = p_company) then return 'none'; end if;
  select c.id, js.name, js.address, s.start_time, s.note into r
    from schedule_crew c join schedule_sites s on s.id = c.schedule_id join job_sites js on js.id = s.job_site_id
    where c.company_id = p_company and c.day = p_day and c.user_id = p_user;
  if not found and not p_again then return 'none'; end if;
  v_title := case when p_again then 'Schedule changed, ' else 'Schedule, ' end || v_day || coalesce(': ' || r.name, '');
  v_text := case when r.id is null then 'You are not on the schedule this day anymore.'
    else 'Start ' || to_char(r.start_time, 'FMHH12:MI AM') || coalesce(' · ' || nullif(r.address, ''), '') || coalesce(' · ' || nullif(r.note, ''), '') end;
  insert into notifications (company_id, user_id, type, title, message) values (p_company, p_user, 'schedule', v_title, v_text);
  update schedule_crew set notified_at = clock_timestamp(), seen_at = null where id = r.id;

  v_demo := is_demo_company(p_company);
  if v_demo and p_user <> auth.uid() and exists (select 1 from push_targets(auth.uid(), p_company)) then
    select split_part(coalesce(nullif(full_name, ''), 'Your worker'), ' ', 1) into v_name from profiles where id = p_user;
    insert into notifications (company_id, user_id, type, title, message) values (p_company, auth.uid(), 'schedule', v_name || ' gets: ' || v_title, v_text);
  end if;
  return case when v_demo then 'demo' when exists (select 1 from push_targets(p_user, p_company)) then 'phone' else 'app' end;
end $$;
revoke all on function public.schedule_tell(uuid, date, uuid, boolean) from public, anon, authenticated;

-- Owner: this person works at this job site that day (or nowhere, when p_schedule is null).
create or replace function public.schedule_assign(p_company uuid, p_day date, p_user uuid, p_schedule uuid) returns text
language plpgsql security definer set search_path = public as $$
declare old record; v_knew boolean;
begin
  if not is_company_owner(p_company) then raise exception 'Only the owner can change the schedule'; end if;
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
end $$;
revoke all on function public.schedule_assign(uuid, date, uuid, uuid) from public, anon;
grant execute on function public.schedule_assign(uuid, date, uuid, uuid) to authenticated;

-- Owner: take a job site off a day. The people who knew about it are told.
create or replace function public.schedule_remove_site(p_schedule uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s schedule_sites; people uuid[]; u uuid;
begin
  select * into s from schedule_sites where id = p_schedule;
  if not found then return; end if;
  if not is_company_owner(s.company_id) then raise exception 'Only the owner can change the schedule'; end if;
  select array_agg(user_id) into people from schedule_crew where schedule_id = s.id and coalesce(notified_at, s.sent_at) is not null;
  delete from schedule_sites where id = s.id;
  foreach u in array coalesce(people, '{}') loop perform schedule_tell(s.company_id, s.day, u, true); end loop;
end $$;
revoke all on function public.schedule_remove_site(uuid) from public, anon;
grant execute on function public.schedule_remove_site(uuid) to authenticated;

-- Owner: send what is not announced yet. Returns how many people were told.
create or replace function public.schedule_send(p_company uuid, p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare c record; n int := 0;
begin
  if not is_company_owner(p_company) then raise exception 'Only the owner can send the schedule'; end if;
  for c in select x.user_id, coalesce(x.notified_at, s.sent_at) as told from schedule_crew x join schedule_sites s on s.id = x.schedule_id
    where x.company_id = p_company and x.day = p_day
      and (coalesce(x.notified_at, s.sent_at) is null or s.changed_at > coalesce(x.notified_at, s.sent_at)) loop
    perform schedule_tell(p_company, p_day, c.user_id, c.told is not null);
    n := n + 1;
  end loop;
  update schedule_sites set sent_at = now() where company_id = p_company and day = p_day;
  return n;
end $$;
revoke all on function public.schedule_send(uuid, date) from public, anon;
grant execute on function public.schedule_send(uuid, date) to authenticated;
