-- 0082: seven more notifications: chat, a shift that was never clocked out, inspection results, new plans, new punch lists,
-- hours changed by somebody else, storage below the minimum. The person who did it never gets one himself.

-- Where a tap leads, without the /app or /me in front (that depends on who opens it). Empty = by type, as before.
alter table public.notifications add column if not exists link text;

create or replace function public.notify_link(p_company uuid, p_user uuid, p_type text, p_title text, p_message text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (company_id, user_id, type, title, message, link) values (p_company, p_user, p_type, left(p_title, 140), left(p_message, 400), p_link) $$;

-- No alerts while the sample company is being built or copied for a visitor.
create or replace function public.alerts_off(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(current_setting('vt.quiet', true), '') = '1' or coalesce(current_setting('vt.demo_copy', true), '') <> ''
    or p_company = 'de300000-0000-4000-8000-000000000001'::uuid $$;

-- Everybody a job site is important for: its crew and the owner, without the person who did it.
create or replace function public.site_people(p_company uuid, p_site uuid, p_extra uuid[] default '{}') returns table (user_id uuid, role text)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.role::text from company_members m
  where m.company_id = p_company and m.status = 'active' and m.user_id is distinct from auth.uid()
    and (m.role = 'owner' or m.user_id = any (coalesce(p_extra, '{}'))
      or exists (select 1 from job_site_assignments a where a.job_site_id = p_site and a.employee_id = m.user_id)) $$;

-- ---------------------------------------------------------------- 1. chat
-- At most one alert per conversation in 3 minutes. What comes in between is collected by a check every 2 minutes, so nothing is lost.
alter table public.chat_channel_members add column if not exists alerted_at timestamptz;

create or replace function public.chat_alert(p_channel uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare ch chat_channels; n int; last record; v_text text; v_link text := '/chat?c=' || p_channel;
begin
  select * into ch from chat_channels where id = p_channel;
  if not found or is_demo_company(ch.company_id) or alerts_off(ch.company_id) then return false; end if;
  if not exists (select 1 from company_members where company_id = ch.company_id and user_id = p_user and status = 'active') then return false; end if;
  select count(*) into n from chat_messages x join chat_channel_members me on me.channel_id = x.channel_id and me.user_id = p_user
    where x.channel_id = p_channel and x.sender_id <> p_user and x.deleted_at is null and x.created_at > me.last_read_at;
  select x.content, x.attachment_type, coalesce(nullif(p.full_name, ''), 'Somebody') as who into last from chat_messages x left join profiles p on p.id = x.sender_id
    where x.channel_id = p_channel and x.sender_id <> p_user and x.deleted_at is null order by x.created_at desc limit 1;
  if n = 0 or not found then return false; end if;
  v_text := coalesce(nullif(regexp_replace(btrim(last.content), '\s+', ' ', 'g'), ''), case when last.attachment_type = 'image' then 'Sent a photo' else 'Sent a file' end);
  if length(v_text) > 140 then v_text := left(v_text, 139) || '…'; end if;
  if ch.type = 'group' then v_text := split_part(last.who, ' ', 1) || ': ' || v_text; end if;
  -- one line per conversation in the bell, the newest
  delete from notifications where user_id = p_user and type = 'chat' and link = v_link;
  update chat_channel_members set alerted_at = clock_timestamp() where channel_id = p_channel and user_id = p_user;
  perform notify_link(ch.company_id, p_user, 'chat', case when ch.type = 'group' then coalesce(nullif(ch.name, ''), 'Group') else last.who end || case when n > 1 then ' (' || n || ' new)' else '' end, v_text, v_link);
  return true;
end $$;

create or replace function public.chat_message_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  for m in select user_id from chat_channel_members where channel_id = new.channel_id and user_id <> new.sender_id
      and last_read_at < now() - interval '30 seconds'                              -- he is not in this chat right now
      and (alerted_at is null or alerted_at < now() - interval '3 minutes') loop
    perform chat_alert(new.channel_id, m.user_id);
  end loop;
  return new;
exception when others then
  raise warning 'chat alert %: %', new.id, sqlerrm;  -- a message is always sent, alert or not
  return new;
end $$;
drop trigger if exists trg_chat_message_alert on public.chat_messages;
create trigger trg_chat_message_alert after insert on public.chat_messages for each row execute function public.chat_message_alert();

create or replace function public.run_chat_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare m record; n int := 0;
begin
  for m in select distinct cm.channel_id, cm.user_id from chat_messages x join chat_channel_members cm on cm.channel_id = x.channel_id and cm.user_id <> x.sender_id
    where x.created_at > now() - interval '1 hour' and x.created_at < now() - interval '30 seconds' and x.deleted_at is null
      and x.created_at > cm.last_read_at and (cm.alerted_at is null or (x.created_at > cm.alerted_at and cm.alerted_at < now() - interval '3 minutes')) loop
    begin
      if chat_alert(m.channel_id, m.user_id) then n := n + 1; end if;
    exception when others then raise warning 'chat alert %: %', m.channel_id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- Opening the conversation clears its line in the bell.
create or replace function public.chat_read_clears_bell() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update notifications set is_read = true where user_id = new.user_id and not is_read and type = 'chat' and link = '/chat?c=' || new.channel_id;
  return new;
end $$;
drop trigger if exists trg_chat_read_clears_bell on public.chat_channel_members;
create trigger trg_chat_read_clears_bell after update of last_read_at on public.chat_channel_members for each row execute function public.chat_read_clears_bell();

-- ---------------------------------------------------------------- 2. a shift that was never clocked out: the worker after 10 hours, the owner (and his manager) after 12
create table if not exists public.shift_alerts (
  entry_id uuid not null references public.time_entries(id) on delete cascade,
  step int not null,
  created_at timestamptz not null default now(),
  primary key (entry_id, step)
);
alter table public.shift_alerts enable row level security;
revoke all on public.shift_alerts from anon, authenticated;

create or replace function public.run_shift_checks() returns integer
language plpgsql security definer set search_path = public as $$
declare e record; b record; v_since text; n int := 0;
begin
  for e in select t.id, t.company_id, t.employee_id, t.clock_in, s.name as site, c.timezone as tz, coalesce(nullif(p.full_name, ''), 'A worker') as who, now() - t.clock_in as open_for
    from time_entries t join companies c on c.id = t.company_id join job_sites s on s.id = t.job_site_id join profiles p on p.id = t.employee_id
      join company_members m on m.company_id = t.company_id and m.user_id = t.employee_id and m.status = 'active'
    where t.clock_out is null and t.status = 'active' and t.clock_in between now() - interval '3 days' and now() - interval '10 hours' and not is_demo_company(t.company_id) loop
    begin
      v_since := to_char(e.clock_in at time zone e.tz, case when (e.clock_in at time zone e.tz)::date = (now() at time zone e.tz)::date then 'FMHH12:MI AM' else 'Dy FMHH12:MI AM' end);
      insert into shift_alerts (entry_id, step) values (e.id, 10) on conflict do nothing;
      if found then
        perform notify_link(e.company_id, e.employee_id, 'shift_open', 'Are you still working?', 'You are clocked in at ' || e.site || ' since ' || v_since || '. If you are done, clock out.', '');
        n := n + 1;
      end if;
      if e.open_for >= interval '12 hours' then
        insert into shift_alerts (entry_id, step) values (e.id, 12) on conflict do nothing;
        if found then
          for b in select m.user_id, m.role from company_members m where m.company_id = e.company_id and m.status = 'active' and m.user_id <> e.employee_id
              and (m.role = 'owner' or (managers_on(e.company_id) and exists (select 1 from managers g join company_members t on t.company_id = g.company_id and t.manager_id = g.user_id
                where g.company_id = m.company_id and g.user_id = m.user_id and t.user_id = e.employee_id and g.perms && array['live', 'hours']))) loop
            perform notify_link(e.company_id, b.user_id, 'shift_open', e.who || ' is still clocked in', 'At ' || e.site || ' since ' || v_since || '. If they forgot to clock out, call them or correct the hours.',
              case when b.role = 'owner' then '/live-hours' else '/crew' end);
            n := n + 1;
          end loop;
        end if;
      end if;
    exception when others then raise warning 'shift check %: %', e.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- 3. inspection results
-- Whoever goes to the inspection can enter the result on the spot, not only the owner.
create or replace function public.inspection_set_result(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare i inspections;
begin
  if p_status not in ('scheduled', 'passed', 'failed', 'partial') then raise exception 'Unknown result'; end if;
  select * into i from inspections where id = p_id for update;
  if not found or not (is_company_owner(i.company_id) or (auth.uid() = any (coalesce(i.assignee_ids, '{}')) and i.company_id in (select auth_company_ids()))) then
    raise exception 'Only the owner and the people who go to the inspection can enter the result.';
  end if;
  update inspections set status = p_status, updated_at = now() where id = p_id;
end $$;

create or replace function public.inspection_result_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare u record; v_site text; v_by text;
begin
  if new.status is not distinct from old.status or new.status not in ('passed', 'failed', 'partial') or alerts_off(new.company_id) then return new; end if;
  select name into v_site from job_sites where id = new.job_site_id;
  select nullif(full_name, '') into v_by from profiles where id = auth.uid();
  for u in select * from site_people(new.company_id, new.job_site_id, new.assignee_ids) loop
    perform notify_link(new.company_id, u.user_id, 'inspection_result', 'Inspection ' || case new.status when 'partial' then 'partly passed' else new.status end || ': ' || new.type,
      coalesce(v_site, 'Job site') || ', ' || to_char(new.inspection_date, 'Dy, Mon FMDD') || '.' || coalesce(' Entered by ' || v_by || '.', ''), '/inspections');
  end loop;
  return new;
exception when others then raise warning 'inspection result %: %', new.id, sqlerrm; return new;
end $$;
drop trigger if exists trg_inspection_result on public.inspections;
create trigger trg_inspection_result after update of status on public.inspections for each row execute function public.inspection_result_alert();

-- ---------------------------------------------------------------- 4. plans: ready to open (the crew), or could not be read (who uploaded them)
create or replace function public.plan_ready_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare u record; v_site text; v_link text := '/job-sites/' || new.job_site_id || '/plans'; v_title text;
begin
  if new.status is not distinct from old.status or new.status not in ('done', 'error') or alerts_off(new.company_id) then return new; end if;
  select name into v_site from job_sites where id = new.job_site_id;
  if new.status = 'error' then
    perform notify_link(new.company_id, new.created_by, 'plan_ready', 'The plans could not be read: ' || v_site, 'Open them and try again.', v_link);
    return new;
  end if;
  v_title := case when new.n > 1 then 'New version of the plans: ' else 'Plans are ready: ' end || v_site;
  for u in select user_id from site_people(new.company_id, new.job_site_id) union select new.created_by loop
    continue when exists (select 1 from notifications x where x.user_id = u.user_id and x.type = 'plan_ready' and x.link = v_link and x.title = v_title and x.created_at > now() - interval '1 hour');  -- read again: say it once
    perform notify_link(new.company_id, u.user_id, 'plan_ready', v_title, case when new.n > 1 then 'Version ' || new.n || ' is in. Do not work from the old drawings.' else 'The drawings are in the app.' end, v_link);
  end loop;
  return new;
exception when others then raise warning 'plan alert %: %', new.id, sqlerrm; return new;
end $$;
drop trigger if exists trg_plan_ready_alert on public.plan_versions;
create trigger trg_plan_ready_alert after update of status on public.plan_versions for each row execute function public.plan_ready_alert();

-- ---------------------------------------------------------------- 5. a new punch list
create or replace function public.punch_list_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare u record; v_site text;
begin
  if alerts_off(new.company_id) then return new; end if;
  select name into v_site from job_sites where id = new.job_site_id;
  for u in select user_id from site_people(new.company_id, new.job_site_id) loop
    perform notify_link(new.company_id, u.user_id, 'punch_list', 'New punch list: ' || coalesce(v_site, 'job site'), new.title || coalesce('. Due ' || to_char(new.due_on, 'Dy, Mon FMDD'), '') || '.', '/job-sites/' || new.job_site_id || '/punch');
  end loop;
  return new;
exception when others then raise warning 'punch list alert %: %', new.id, sqlerrm; return new;
end $$;
drop trigger if exists trg_punch_list_alert on public.punch_lists;
create trigger trg_punch_list_alert after insert on public.punch_lists for each row execute function public.punch_list_alert();

-- ---------------------------------------------------------------- 6. somebody else changed my hours
create or replace function public.hours_changed_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; v_by text; v_site text; v_new text; v_old text;
begin
  -- edit_time_entry leaves status "edited"; a request that was approved has its own message
  if new.edited_by is null or new.edited_by is distinct from auth.uid() or new.edited_by = new.employee_id or alerts_off(new.company_id)
     or (new.clock_in = old.clock_in and new.clock_out is not distinct from old.clock_out and new.job_site_id = old.job_site_id)
     or exists (select 1 from time_corrections c where c.entry_id = new.id and c.status = 'pending' and c.requested_out = new.clock_out) then return new; end if;
  select timezone into tz from companies where id = new.company_id;
  select coalesce(nullif(full_name, ''), 'The owner') into v_by from profiles where id = new.edited_by;
  select name into v_site from job_sites where id = new.job_site_id;
  v_new := to_char(new.clock_in at time zone tz, 'FMHH12:MI AM') || ' to ' || coalesce(to_char(new.clock_out at time zone tz, 'FMHH12:MI AM'), 'now');
  v_old := to_char(old.clock_in at time zone tz, 'FMHH12:MI AM') || ' to ' || coalesce(to_char(old.clock_out at time zone tz, 'FMHH12:MI AM'), 'not clocked out');
  perform notify_link(new.company_id, new.employee_id, 'hours_changed', 'Your hours were changed, ' || to_char(new.clock_in at time zone tz, 'Dy, Mon FMDD'),
    v_site || ': ' || v_new || case when v_new <> v_old then ' (was ' || v_old || ')' else '' end || '. Changed by ' || v_by || '.' || coalesce(' Note: ' || nullif(btrim(new.owner_note), ''), ''), '/time-entries');
  return new;
exception when others then raise warning 'hours alert %: %', new.id, sqlerrm; return new;
end $$;
drop trigger if exists trg_hours_changed_alert on public.time_entries;
create trigger trg_hours_changed_alert after update of edited_by, clock_in, clock_out, job_site_id on public.time_entries for each row execute function public.hours_changed_alert();

-- ---------------------------------------------------------------- 7. storage below the minimum: once, when it drops under it
create or replace function public.storage_low_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare u record; v_by text;
begin
  if not (new.min_qty > 0 and new.qty < new.min_qty and old.qty >= new.min_qty) or alerts_off(new.company_id) then return new; end if;
  select nullif(full_name, '') into v_by from profiles where id = auth.uid();
  for u in select user_id from company_members where company_id = new.company_id and role = 'owner' and status = 'active' and user_id is distinct from auth.uid() loop
    perform notify_link(new.company_id, u.user_id, 'storage_low', 'Running low: ' || new.name,
      trim_scale(new.qty) || ' ' || new.unit || ' left, your minimum is ' || trim_scale(new.min_qty) || '.' || coalesce(' Last taken by ' || v_by || '.', ''), '/storage');
  end loop;
  return new;
exception when others then raise warning 'storage alert %: %', new.id, sqlerrm; return new;
end $$;
drop trigger if exists trg_storage_low_alert on public.garage_items;
create trigger trg_storage_low_alert after update of qty on public.garage_items for each row execute function public.storage_low_alert();

-- ---------------------------------------------------------------- by email too: hours and inspections, as before
create or replace function public.notification_wants_email(p_type text) returns boolean language sql immutable as $$
  select p_type like 'timesheet\_%' or p_type in ('reminder_sent', 'time_correction', 'inspection_reminder', 'crew_timesheet', 'crew_correction', 'inspection_result', 'hours_changed') $$;

revoke all on function public.notify_link(uuid, uuid, text, text, text, text), public.alerts_off(uuid), public.site_people(uuid, uuid, uuid[]), public.chat_alert(uuid, uuid), public.chat_message_alert(),
  public.run_chat_alerts(), public.chat_read_clears_bell(), public.run_shift_checks(), public.inspection_set_result(uuid, text), public.inspection_result_alert(), public.plan_ready_alert(),
  public.punch_list_alert(), public.hours_changed_alert(), public.storage_low_alert() from public, anon, authenticated;
grant execute on function public.inspection_set_result(uuid, text) to authenticated;

select cron.schedule('chat-alerts', '*/2 * * * *', $$select public.run_chat_alerts();$$);
select cron.schedule('shift-checks', '*/15 * * * *', $$select public.run_shift_checks();$$);
