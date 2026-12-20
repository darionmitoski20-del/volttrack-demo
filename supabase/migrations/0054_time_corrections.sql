-- An employee forgot to clock in or out: they send a request, the owner approves or rejects it.
create table if not exists public.time_corrections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),            -- in = forgot to clock in (whole shift), out = forgot to clock out (open shift)
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  entry_id uuid references public.time_entries(id) on delete set null,
  requested_in timestamptz,
  requested_out timestamptz not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  owner_note text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists time_corrections_company_idx on public.time_corrections(company_id, status, created_at desc);
alter table public.time_corrections enable row level security;
drop policy if exists time_corrections_select on public.time_corrections;
create policy time_corrections_select on public.time_corrections for select to authenticated
  using (employee_id = auth.uid() or public.is_company_owner(company_id));
grant select on public.time_corrections to authenticated;

create or replace function public.request_time_correction(
  p_kind text, p_job_site_id uuid, p_in timestamptz, p_out timestamptz, p_note text default null
) returns public.time_corrections
language plpgsql security definer set search_path = public as $$
declare s public.job_sites; a public.time_entries; r public.time_corrections; nm text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_out is null or p_out > now() + interval '5 minutes' then raise exception 'the end time cannot be in the future'; end if;
  if p_kind = 'out' then
    select * into a from public.time_entries where employee_id = auth.uid() and status = 'active';
    if not found then raise exception 'you have no open shift'; end if;
    if p_out <= a.clock_in then raise exception 'the end time must be after the shift started'; end if;
    select * into s from public.job_sites where id = a.job_site_id;
    insert into public.time_corrections (company_id, employee_id, kind, job_site_id, entry_id, requested_in, requested_out, note)
    values (a.company_id, auth.uid(), 'out', a.job_site_id, a.id, a.clock_in, p_out, nullif(trim(p_note), '')) returning * into r;
  elsif p_kind = 'in' then
    select * into s from public.job_sites where id = p_job_site_id;
    if not found then raise exception 'job site not found'; end if;
    if not exists (select 1 from public.job_site_assignments where job_site_id = p_job_site_id and employee_id = auth.uid()) then
      raise exception 'you are not assigned to this job site';
    end if;
    if p_in is null or p_out <= p_in then raise exception 'the end time must be after the start time'; end if;
    insert into public.time_corrections (company_id, employee_id, kind, job_site_id, requested_in, requested_out, note)
    values (s.company_id, auth.uid(), 'in', p_job_site_id, p_in, p_out, nullif(trim(p_note), '')) returning * into r;
  else
    raise exception 'bad kind';
  end if;
  select full_name into nm from public.profiles where id = auth.uid();
  perform public.notify_owners(s.company_id, 'time_correction', 'Hours correction request', coalesce(nm, 'An employee') || ' asked to fix hours at ' || s.name || '.');
  return r;
end $$;
grant execute on function public.request_time_correction(text, uuid, timestamptz, timestamptz, text) to authenticated;

create or replace function public.decide_time_correction(p_id uuid, p_approve boolean, p_owner_note text default null)
returns public.time_corrections
language plpgsql security definer set search_path = public as $$
declare r public.time_corrections; e public.time_entries; ne public.time_entries;
begin
  select * into r from public.time_corrections where id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if not public.is_company_owner(r.company_id) then raise exception 'not authorized'; end if;
  if r.status <> 'pending' then raise exception 'this request was already decided'; end if;
  if p_approve then
    if r.kind = 'out' then
      select * into e from public.time_entries where id = r.entry_id for update;
      if not found or e.clock_out is not null then raise exception 'this shift is already closed'; end if;
      update public.time_entries set clock_out = r.requested_out, status = 'edited', owner_note = coalesce(nullif(trim(p_owner_note), ''), 'Clock out added after request') where id = e.id returning * into ne;
      perform public.write_audit(r.company_id, 'time_entry.correction', 'time_entry', ne.id, to_jsonb(e), to_jsonb(ne));
    else
      insert into public.time_entries (company_id, employee_id, job_site_id, clock_in, clock_out, employee_note, owner_note, status)
      values (r.company_id, r.employee_id, r.job_site_id, r.requested_in, r.requested_out, r.note, coalesce(nullif(trim(p_owner_note), ''), 'Added after request'), 'edited')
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
end $$;
grant execute on function public.decide_time_correction(uuid, boolean, text) to authenticated;
