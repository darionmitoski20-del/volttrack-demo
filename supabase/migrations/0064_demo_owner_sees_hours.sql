-- Demo only: one visitor plays both sides. Hours sent as Employee show up as a message after switching to Owner.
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
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;
