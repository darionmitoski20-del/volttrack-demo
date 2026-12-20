-- ============================================================================
-- VoltTrack — 0045 Schedule (who goes to which job site on which day)
--
-- schedule_sites : one row per job site on a day (start time, note for the crew)
-- schedule_crew  : who goes there; one job site per person per day
--
-- Every member sees the company's schedule (so a worker sees who is with him).
-- Only the owner changes it. "Send to crew" notifies everyone on that day
-- (push goes out by the notifications trigger); a worker taps "Got it" to mark seen.
-- ============================================================================

create table if not exists public.schedule_sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  day date not null,
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  start_time time not null default '07:00',
  note text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, day, job_site_id)
);
create index if not exists idx_schedule_sites_day on public.schedule_sites(company_id, day);

create table if not exists public.schedule_crew (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedule_sites(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  day date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, day, user_id)
);
create index if not exists idx_schedule_crew_user on public.schedule_crew(user_id, day);
create index if not exists idx_schedule_crew_schedule on public.schedule_crew(schedule_id);

alter table public.schedule_sites enable row level security;
alter table public.schedule_crew enable row level security;

drop policy if exists schedule_sites_select on public.schedule_sites;
create policy schedule_sites_select on public.schedule_sites for select
  using (company_id in (select public.auth_company_ids()));
drop policy if exists schedule_sites_owner on public.schedule_sites;
create policy schedule_sites_owner on public.schedule_sites for all
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
grant select, insert, update, delete on public.schedule_sites to authenticated;

drop policy if exists schedule_crew_select on public.schedule_crew;
create policy schedule_crew_select on public.schedule_crew for select
  using (company_id in (select public.auth_company_ids()));
drop policy if exists schedule_crew_owner on public.schedule_crew;
create policy schedule_crew_owner on public.schedule_crew for all
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
grant select, insert, update, delete on public.schedule_crew to authenticated;

-- Owner: send the day to the crew. Every person on it gets a notification.
create or replace function public.schedule_send(p_company uuid, p_day date)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not public.is_company_owner(p_company) then raise exception 'Only the owner can send the schedule'; end if;
  update public.schedule_sites set sent_at = now() where company_id = p_company and day = p_day;
  insert into public.notifications (company_id, user_id, type, title, message)
  select p_company, c.user_id, 'schedule',
         'Schedule ' || to_char(p_day, 'Dy, Mon DD') || ': ' || js.name,
         'Start ' || to_char(s.start_time, 'FMHH12:MI AM') || coalesce(' · ' || js.address, '') || coalesce(' · ' || s.note, '')
  from public.schedule_crew c
  join public.schedule_sites s on s.id = c.schedule_id
  join public.job_sites js on js.id = s.job_site_id
  where c.company_id = p_company and c.day = p_day;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.schedule_send(uuid, date) from public, anon;
grant execute on function public.schedule_send(uuid, date) to authenticated;

-- Worker: "Got it" for a day.
create or replace function public.schedule_seen(p_company uuid, p_day date)
returns void language sql security definer set search_path = public as $$
  update public.schedule_crew set seen_at = coalesce(seen_at, now())
  where company_id = p_company and day = p_day and user_id = auth.uid();
$$;
revoke all on function public.schedule_seen(uuid, date) from public, anon;
grant execute on function public.schedule_seen(uuid, date) to authenticated;
