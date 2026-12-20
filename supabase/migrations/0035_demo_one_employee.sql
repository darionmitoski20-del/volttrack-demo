-- ============================================================================
-- VoltTrack — 0035 the demo company has ONE employee
--
-- Every tap on "Employee" signs in a new anonymous user, so the demo company
-- collected a new "Demo Employee" each time. Now demo_join('employee') moves
-- everything of the previous demo employee (hours, timesheets, chat, plan
-- work...) to the new session and removes the old membership, so the owner
-- always sees one employee with all of its history.
-- ============================================================================

-- Moves every row that points at p_old (any foreign key to profiles / auth.users)
-- to p_new. Rows that would clash with a unique key of p_new are dropped.
create or replace function public.demo_move_user(p_old uuid, p_new uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f'
      and array_length(c.conkey, 1) = 1
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
      and c.connamespace = 'public'::regnamespace
      and c.conrelid not in ('public.profiles'::regclass, 'public.company_members'::regclass)
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_new, p_old;
    exception
      when unique_violation then
        begin
          execute format('delete from %s where %I = $1', r.tbl, r.col) using p_old;
        exception when others then null;
        end;
      when others then null;  -- e.g. a trigger that locks approved rows: leave them
    end;
  end loop;
  update public.inspections set assignee_ids = array_replace(assignee_ids, p_old, p_new)
  where p_old = any(assignee_ids);
end;
$$;
revoke all on function public.demo_move_user(uuid, uuid) from public, anon, authenticated;

create or replace function public.demo_join(p_role text)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_old uuid;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'Demo access is only for demo sessions';
  end if;
  if p_role not in ('owner', 'employee') then raise exception 'Unknown role'; end if;

  select id into v_company from public.companies
  where name = 'VoltTrack Demo' order by created_at limit 1;
  if v_company is null then raise exception 'Demo company is missing'; end if;

  update public.profiles
  set full_name = case p_role when 'owner' then 'Demo Owner' else 'Demo Employee' end
  where id = v_uid;

  if p_role = 'employee' then
    -- take over the one demo employee (and anything it did)
    for v_old in
      select m.user_id from public.company_members m
      where m.company_id = v_company and m.role = 'employee' and m.user_id <> v_uid
    loop
      perform public.demo_move_user(v_old, v_uid);
      delete from public.company_members where company_id = v_company and user_id = v_old;
    end loop;
  end if;

  insert into public.company_members (company_id, user_id, role, status)
  values (v_company, v_uid, p_role, 'active')
  on conflict (company_id, user_id) do update set role = excluded.role, status = 'active';

  if p_role = 'employee' then
    insert into public.job_site_assignments (company_id, job_site_id, employee_id)
    select v_company, js.id, v_uid from public.job_sites js
    where js.company_id = v_company and js.status in ('planned', 'active', 'paused')
    on conflict (job_site_id, employee_id) do nothing;
  end if;
end;
$$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;

-- Clean up now: keep the newest demo employee, move the others' data to it.
do $$
declare
  v_company uuid;
  v_keep uuid;
  v_old uuid;
begin
  select id into v_company from public.companies where name = 'VoltTrack Demo' order by created_at limit 1;
  if v_company is null then return; end if;
  select m.user_id into v_keep from public.company_members m
  where m.company_id = v_company and m.role = 'employee'
  order by m.created_at desc limit 1;
  if v_keep is null then return; end if;
  for v_old in
    select user_id from public.company_members
    where company_id = v_company and role = 'employee' and user_id <> v_keep
  loop
    perform public.demo_move_user(v_old, v_keep);
    delete from public.company_members where company_id = v_company and user_id = v_old;
  end loop;
  update public.profiles set full_name = 'Demo Employee' where id = v_keep;
end;
$$;
