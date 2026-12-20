-- ============================================================================
-- VoltTrack — 0046 demo company keeps its crew
--
-- The demo company now has a made-up crew (real rows, not demo sessions).
-- demo_join used to fold EVERY other employee into the new demo session, which
-- would wipe that crew. Now only earlier anonymous demo sessions are folded in:
--   employee tap -> takes over the previous anonymous demo employee
--   owner tap    -> takes over the previous anonymous demo owner (one "Demo Owner")
-- Accounts that are not anonymous (the made-up crew, real owners) are left alone.
-- ============================================================================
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

  -- take over the earlier anonymous demo session with the same role (and anything it did)
  for v_old in
    select m.user_id from public.company_members m
    join auth.users u on u.id = m.user_id
    where m.company_id = v_company and m.role = p_role and m.user_id <> v_uid
      and coalesce(u.is_anonymous, false)
  loop
    perform public.demo_move_user(v_old, v_uid);
    delete from public.company_members where company_id = v_company and user_id = v_old;
  end loop;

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
