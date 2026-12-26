-- ============================================================================
-- Owner only: remove a crew member, cancel the subscription, delete the account.
--
-- A removed crew member keeps a row with status 'removed'. That way they lose access and
-- disappear from the crew, but their name stays on old hours, timesheets and reports (payroll).
-- An invitation to the same email brings them back.
-- ============================================================================
alter table public.company_members drop constraint if exists company_members_status_check;
alter table public.company_members add constraint company_members_status_check
  check (status in ('active', 'inactive', 'suspended', 'removed'));

create or replace function public.remove_member(p_member_id uuid) returns void
language plpgsql security definer set search_path = public as $$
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

  update company_members set status = 'removed' where id = m.id;
  perform write_audit(m.company_id, 'employee.removed', 'company_member', m.id, to_jsonb(m), null);
end $$;
revoke all on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated;

-- set_member_status is for active / inactive / suspended; a removed person comes back only by invitation.
create or replace function public.keep_removed_members() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'removed' and new.status in ('inactive', 'suspended') then
    raise exception 'This crew member was deleted. Invite them again instead.';
  end if;
  return new;
end $$;
drop trigger if exists trg_members_keep_removed on public.company_members;
create trigger trg_members_keep_removed before update of status on public.company_members
  for each row execute function public.keep_removed_members();

-- ---------------------------------------------------------------- subscription
-- true = the owner cancelled; the plan runs until current_period_end and is not renewed.
alter table public.company_billing add column if not exists cancel_at_period_end boolean not null default false;

-- ---------------------------------------------------------------- delete the whole account
-- Called only by the billing edge function (service role), after it checked the owner,
-- cancelled the Stripe subscription and removed the files.
create or replace function public.delete_company(p_company uuid) returns void
language plpgsql security definer set search_path = public as $$
declare people uuid[];
begin
  if p_company = public.demo_company_id() then raise exception 'The demo company cannot be deleted'; end if;
  if not exists (select 1 from companies where id = p_company) then raise exception 'Company not found'; end if;
  select array_agg(user_id) into people from company_members where company_id = p_company;
  delete from time_entries where company_id = p_company;  -- they block deleting job sites
  delete from companies where id = p_company;             -- everything else goes with it
  -- logins that belong to no other company
  delete from auth.users u where u.id = any(people)
    and not exists (select 1 from company_members m where m.user_id = u.id);
end $$;
revoke all on function public.delete_company(uuid) from public, anon, authenticated;
grant execute on function public.delete_company(uuid) to service_role;

-- ---------------------------------------------------------------- demo
-- Visitors share one demo company. When somebody opens it as Owner, crew that an earlier visitor deleted is back.
create or replace function public.demo_join(p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.demo_join_base(p_role);
  if p_role = 'owner' then
    update company_members m set status = 'active' from profiles p
      where p.id = m.user_id and m.company_id = public.demo_company_id() and m.status <> 'active'
        and p.email like '%@crew.volttrack-demo.example';
  end if;
  perform public.demo_refresh_shifts();
  insert into public.chat_channel_members (channel_id, user_id)
    select id, auth.uid() from public.chat_channels where company_id = public.demo_company_id() and type = 'group' on conflict do nothing;
  if p_role = 'employee' then perform public.demo_fill_employee(auth.uid()); end if;
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;
