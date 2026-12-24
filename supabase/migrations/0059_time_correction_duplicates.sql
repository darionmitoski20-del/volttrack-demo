-- An employee could send the same "forgot to clock out" request twice; the second approval then failed
-- with "this shift is already closed". Refuse a second pending request for the same shift.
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
    if exists (select 1 from public.time_corrections where entry_id = a.id and status = 'pending') then
      raise exception 'you already sent a request for this shift';
    end if;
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
    if exists (select 1 from public.time_corrections
               where employee_id = auth.uid() and kind = 'in' and status = 'pending'
                 and requested_in = p_in and requested_out = p_out) then
      raise exception 'you already sent this request';
    end if;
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
