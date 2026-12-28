-- ============================================================================
-- Public demo: every visitor gets a company of his own.
--
-- demo_company_id() is the TEMPLATE. It is rebuilt every morning and no visitor is a member of it any more.
-- The first tap on Owner / Employee copies the whole template (crew included) into a new company, and the visitor
-- can add, change and delete anything there. The next visitor starts from the untouched template again.
-- The copies go away with the nightly reset; at most 60 are kept at the same time (the one not opened longest goes first).
--
-- AI is the only thing with a limit: no plan uploads, and 2 questions per visitor (demo_ai_use).
-- Real client companies are not touched by anything in this file.
-- ============================================================================

create table if not exists public.demo_copies (
  company_id uuid primary key references public.companies(id) on delete cascade,
  user_id uuid not null unique,          -- the visitor
  created_at timestamptz not null default now(),
  opened_at timestamptz not null default now()
);
alter table public.demo_copies enable row level security;
revoke all on public.demo_copies from anon, authenticated;

-- The template, or the copy that demo_join is working on (vt.demo_copy is set only inside demo_join, for one transaction).
create or replace function public.demo_company_id() returns uuid
language sql stable as $$ select coalesce(nullif(current_setting('vt.demo_copy', true), '')::uuid, 'de300000-0000-4000-8000-000000000001'::uuid) $$;

create or replace function public.is_demo_company(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_company = 'de300000-0000-4000-8000-000000000001'::uuid or exists (select 1 from demo_copies where company_id = p_company) $$;
revoke all on function public.is_demo_company(uuid) from public, anon;
grant execute on function public.is_demo_company(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- copy one table of the template
-- Every id of the copy is made from the old id + the new company, so links between the tables stay right.
-- People outside the made-up crew (a visitor from before this change) become the new visitor.
create or replace function public.demo_copy_rows(p_table text, p_copy uuid, p_visitor uuid, p_crew uuid[], p_where text) returns void
language plpgsql security definer set search_path = public as $$
declare v_cols text; v_vals text; tpl constant text := quote_literal('de300000-0000-4000-8000-000000000001');
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
    string_agg(case
      when a.attname = 'company_id' then '$1'
      when a.attname = 'id' or r.ref in ('own') then format('md5(t.%1$I::text || $1::text)::uuid', a.attname)
      when r.ref = 'person' then format('case when t.%1$I is null then null when t.%1$I = any($3) then md5(t.%1$I::text || $1::text)::uuid else $2 end', a.attname)
      when a.atttypid = 'uuid[]'::regtype then format('(select coalesce(array_agg(md5(x::text || $1::text)::uuid), ''{}'') from unnest(t.%1$I) x where x = any($3))', a.attname)
      else format('t.%I', a.attname) end, ', ' order by a.attnum)
  into v_cols, v_vals
  from pg_attribute a
  left join lateral (
    select case when c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) then 'person' else 'own' end as ref
    from pg_constraint c where c.conrelid = a.attrelid and c.contype = 'f' and c.conkey = array[a.attnum] limit 1) r on true
  where a.attrelid = ('public.' || quote_ident(p_table))::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
  execute format('insert into public.%I (%s) select %s from public.%I t where %s', p_table, v_cols, v_vals, p_table, coalesce(p_where, 't.company_id = ' || tpl))
    using p_copy, p_visitor, p_crew;
end $$;
revoke all on function public.demo_copy_rows(text, uuid, uuid, uuid[], text) from public, anon, authenticated;

create or replace function public.demo_copy_delete(p_copy uuid) returns void
language plpgsql security definer set search_path = public as $$
declare people uuid[];
begin
  if not exists (select 1 from demo_copies where company_id = p_copy) or real_company(p_copy) then return; end if;
  select array_agg(m.user_id) into people from company_members m join auth.users u on u.id = m.user_id
    where m.company_id = p_copy and u.raw_user_meta_data ->> 'demo_copy' = p_copy::text;   -- the copied crew, never a real login
  delete from time_entries where company_id = p_copy;   -- these two block the rest
  delete from materials where company_id = p_copy;
  delete from companies where id = p_copy;
  delete from auth.users where id = any(people) and is_anonymous;
end $$;
revoke all on function public.demo_copy_delete(uuid) from public, anon, authenticated;

create or replace function public.demo_copy_make(p_visitor uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare tpl constant uuid := 'de300000-0000-4000-8000-000000000001'; c uuid := gen_random_uuid(); crew uuid[]; old uuid; t text;
begin
  for old in select company_id from demo_copies order by opened_at desc offset 59 for update skip locked loop perform demo_copy_delete(old); end loop;

  select array_agg(m.user_id) into crew from company_members m join profiles p on p.id = m.user_id
    where m.company_id = tpl and p.email like '%@crew.volttrack-demo.example';
  if crew is null then raise exception 'The demo is being rebuilt. Try again in a minute.'; end if;

  perform set_config('vt.quiet', '1', true);  -- nothing here rings a phone
  insert into companies select (jsonb_populate_record(x, jsonb_build_object('id', c, 'created_at', now(), 'updated_at', now()))).* from companies x where x.id = tpl;
  insert into demo_copies (company_id, user_id) values (c, p_visitor);

  -- the crew: made-up people without an email login. is_anonymous, so the nightly wipe takes them too.
  insert into auth.users (instance_id, id, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
    select '00000000-0000-0000-0000-000000000000', md5(p.id::text || c::text)::uuid, 'authenticated', 'authenticated', '{}', jsonb_build_object('full_name', p.full_name, 'demo_copy', c), now(), now(), true
    from profiles p where p.id = any(crew);
  insert into profiles select (jsonb_populate_record(x, jsonb_build_object('id', md5(x.id::text || c::text)))).* from profiles x where x.id = any(crew)
    on conflict (id) do update set full_name = excluded.full_name, email = excluded.email, phone = excluded.phone, avatar_url = excluded.avatar_url;

  foreach t in array array['company_members', 'employee_rates', 'material_categories', 'job_sites', 'job_site_assignments', 'time_entries', 'breaks', 'timesheets', 'materials',
    'bids', 'inspections', 'schedule_sites', 'schedule_crew', 'garage_items', 'garage_moves', 'vehicles', 'vehicle_services', 'vehicle_expenses', 'vehicle_docs', 'vehicle_issues',
    'plan_versions', 'plan_sheets', 'plan_items', 'plan_work', 'punch_lists', 'plan_issues', 'plan_drawings', 'plan_ai_pages', 'plan_symbols', 'panels', 'panel_breakers', 'panel_links', 'chat_channels'] loop
    perform demo_copy_rows(t, c, p_visitor, crew, case
      when t in ('company_members', 'employee_rates', 'schedule_crew') then format('t.company_id = %L and t.user_id = any($3)', tpl)
      when t in ('job_site_assignments', 'time_entries', 'breaks', 'timesheets') then format('t.company_id = %L and t.employee_id = any($3)', tpl) end);
  end loop;
  perform demo_copy_rows('chat_channel_members', c, p_visitor, crew, format('t.user_id = any($3) and t.channel_id in (select id from chat_channels where company_id = %L)', tpl));
  perform demo_copy_rows('chat_messages', c, p_visitor, crew, format('t.sender_id = any($3) and t.channel_id in (select id from chat_channels where company_id = %L)', tpl));
  delete from notifications where company_id = c;
  perform set_config('vt.quiet', '', true);
  return c;
end $$;
revoke all on function public.demo_copy_make(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- one tap on Owner / Employee
create or replace function public.demo_join(p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); c uuid; v_last timestamptz; v_ts record;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Demo access is only for demo sessions'; end if;
  if p_role not in ('owner', 'employee') then raise exception 'Unknown role'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 75));  -- a double tap makes one copy
  select company_id into c from demo_copies where user_id = v_uid;
  if c is null then c := demo_copy_make(v_uid); else update demo_copies set opened_at = now() where company_id = c; end if;
  perform set_config('vt.demo_copy', c::text, true);  -- the helpers below now work on this copy

  update profiles set full_name = case p_role when 'owner' then 'Demo Owner' else 'Demo Employee' end where id = v_uid;
  delete from company_members where user_id = v_uid and company_id <> c;  -- the shared demo from before, or a sample company
  insert into company_members (company_id, user_id, role, status) values (c, v_uid, p_role, 'active')
    on conflict (company_id, user_id) do update set role = excluded.role, status = 'active', updated_at = now();
  insert into chat_channel_members (channel_id, user_id) select id, v_uid from chat_channels where company_id = c and type = 'group' on conflict do nothing;
  perform demo_refresh_shifts();

  if p_role = 'owner' then
    -- hours this visitor sent as Employee are announced to him as Owner
    select week_start, regular_minutes + overtime_minutes as mins, submitted_at into v_ts from timesheets
      where company_id = c and employee_id = v_uid and status = 'submitted' and submitted_at > now() - interval '12 hours' order by submitted_at desc limit 1;
    if found and not exists (select 1 from notifications where user_id = v_uid and type = 'timesheet_submitted' and created_at >= v_ts.submitted_at) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, v_uid, 'timesheet_submitted', 'Demo Employee submitted hours', 'Demo Employee submitted ' || hours_label(v_ts.mins) || ' for ' || week_label(v_ts.week_start) || '. You can approve them now.', v_ts.submitted_at);
    end if;
  else
    insert into job_site_assignments (company_id, job_site_id, employee_id)
      select c, id, v_uid from job_sites where company_id = c and status in ('planned', 'active', 'paused') on conflict (job_site_id, employee_id) do nothing;
    perform set_config('vt.quiet', '1', true);  -- example messages do not ring the phone
    perform demo_fill_employee(v_uid);
    perform set_config('vt.quiet', '', true);
    select created_at into v_last from notifications where company_id = c and type = 'timesheet_reminder' and created_at > now() - interval '12 hours' order by created_at desc limit 1;
    if v_last is not null and not exists (select 1 from notifications where user_id = v_uid and type = 'timesheet_reminder' and created_at >= v_last) then
      insert into notifications (company_id, user_id, type, title, message, created_at)
      values (c, v_uid, 'timesheet_reminder', 'Submit your hours', 'Your hours for this week are not submitted yet. Check them and tap Submit.', v_last);
    end if;
  end if;
  perform demo_inspection_example();
end $$;
revoke all on function public.demo_join(text) from public, anon;
grant execute on function public.demo_join(text) to authenticated;
drop function if exists public.demo_join_base(text);

-- ---------------------------------------------------------------- "is this the demo?" now means the template or any copy
create or replace function public.push_targets(p_user uuid, p_company uuid)
returns table(id uuid, endpoint text, p256dh text, auth text) language sql stable security definer set search_path = public as $$
  select s.id, s.endpoint, s.p256dh, s.auth from push_subscriptions s
  where s.user_id = p_user and (not is_demo_company(p_company) or s.created_at > now() - interval '3 hours') $$;

do $do$
declare f record; v text; n int := 0;
begin
  for f in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('request_timesheet_submission', 'send_hours_reminder', 'remind_inspection', 'run_inspection_reminders', 'delete_company') loop
    v := pg_get_functiondef(f.oid);
    v := replace(v, 'p_company <> demo_company_id()', 'not is_demo_company(p_company)');
    v := replace(v, 'p_company = public.demo_company_id()', 'is_demo_company(p_company)');
    v := replace(v, 'p_company = demo_company_id()', 'is_demo_company(p_company)');
    v := replace(v, 'i.company_id = demo_company_id()', 'is_demo_company(i.company_id)');
    v := replace(v, 'x.company_id is distinct from demo_company_id()', 'not is_demo_company(x.company_id)');
    if v like '%demo\_company\_id()%' then raise exception 'Function % still names the template', f.proname; end if;
    execute v; n := n + 1;
  end loop;
  if n <> 5 then raise exception 'Expected 5 functions, changed %', n; end if;
end $do$;

-- ---------------------------------------------------------------- AI in the demo: 2 questions and 2 photo readings per visitor
-- Signing out gives a new visitor, so there is also a limit per network and day, and the shared daily one stays (demo_ai_take).
create table if not exists public.demo_ai_used (
  who text not null, day date not null default current_date, kind text not null, used int not null default 0,
  primary key (who, day, kind)
);
alter table public.demo_ai_used enable row level security;
revoke all on public.demo_ai_used from anon, authenticated;

create or replace function public.demo_ai_use(p_user uuid, p_net text, p_kind text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := case when p_kind = 'chat' then 'chat' else 'scan' end; n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 76));
  select coalesce(sum(used), 0) into n from demo_ai_used where who = 'user ' || p_user and kind = k;
  if n >= 2 then return 'visitor'; end if;
  if coalesce(p_net, '') <> '' and coalesce((select used from demo_ai_used where who = 'net ' || p_net and day = current_date and kind = k), 0) >= 8 then return 'visitor'; end if;
  if not demo_ai_take('other') then return 'day'; end if;
  insert into demo_ai_used (who, kind, used) select x, k, 1 from unnest(array['user ' || p_user, 'net ' || nullif(p_net, '')]) x where x is not null
    on conflict (who, day, kind) do update set used = demo_ai_used.used + 1;
  delete from demo_ai_used where day < current_date - 7;
  return 'ok';
end $$;
revoke all on function public.demo_ai_use(uuid, text, text) from public, anon, authenticated;
grant execute on function public.demo_ai_use(uuid, text, text) to service_role;

-- For the screen: how many questions this visitor still has.
create or replace function public.demo_ai_left() returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 2 - coalesce((select sum(used) from demo_ai_used where who = 'user ' || auth.uid() and kind = 'chat'), 0))::int $$;
revoke all on function public.demo_ai_left() from public, anon;
grant execute on function public.demo_ai_left() to authenticated;

-- ---------------------------------------------------------------- files
-- No plan uploads in the demo.
drop policy if exists "plans owner write" on storage.objects;
create policy "plans owner write" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'plans'
    and exists (
      select 1 from public.company_members m
      where m.company_id::text = (storage.foldername(name))[1]
        and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active'
        and not public.is_demo_company(m.company_id)
    )
  );
-- Chat files: only the company they belong to (until now anybody who was signed in, a demo visitor too).
drop policy if exists "chat attachments upload" on storage.objects;
create policy "chat attachments upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] in (select c::text from public.auth_company_ids() c));
drop policy if exists "chat attachments read" on storage.objects;
create policy "chat attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] in (select c::text from public.auth_company_ids() c));
