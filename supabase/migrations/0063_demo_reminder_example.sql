-- Demo only: the made-up crew has no real address or phone, so their reminders are shown as delivered (an example).
-- The screen says that no real emails go out. Real companies are not affected.
create or replace function public.send_hours_reminder(p_company uuid, p_week date, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare v_tz text; e record; n int := 0; n_mail int := 0; n_push int := 0; m int; has_mail boolean; has_push boolean; made_up boolean;
begin
  select timezone into v_tz from companies where id = p_company;
  for e in
    select cm.user_id from company_members cm
    where cm.company_id = p_company and cm.role = 'employee' and cm.status = 'active'
      and not exists (select 1 from timesheets t where t.company_id = p_company and t.employee_id = cm.user_id and t.week_start = p_week and t.status in ('submitted', 'approved', 'exported'))
  loop
    m := calc_worked_minutes(e.user_id, p_company, v_tz, p_week, p_week + 6);
    made_up := p_company = demo_company_id() and exists (select 1 from profiles where id = e.user_id and email like '%@crew.volttrack-demo.example');
    insert into notifications (company_id, user_id, type, title, message, emailed_at, pushed_at)
    values (p_company, e.user_id, 'timesheet_reminder', 'Submit your hours',
      'Your hours for ' || week_label(p_week) || ' are not submitted yet. '
      || case when m > 0 then hours_label(m) || ' recorded so far. Check them and tap Submit.' else 'Nothing is recorded yet. Add your hours and tap Submit.' end
      || coalesce(' ' || p_note, ''), case when made_up then now() end, case when made_up then now() end);
    has_mail := made_up or notification_email(e.user_id) is not null;
    has_push := made_up or exists (select 1 from push_targets(e.user_id, p_company));
    n := n + 1; n_mail := n_mail + has_mail::int; n_push := n_push + has_push::int;
  end loop;
  if n > 0 then
    perform notify_owners(p_company, 'reminder_sent', 'Reminder sent',
      n || case when n = 1 then ' crew member was' else ' crew members were' end || ' asked to submit hours for ' || week_label(p_week)
      || '. By email: ' || n_mail || '. Phone alert: ' || n_push || '.');
  end if;
  return n;
end $$;
