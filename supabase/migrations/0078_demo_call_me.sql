-- "Get a call" in the bar on top of the public demo: the visitor leaves a phone number (never required).
-- It goes next to his email in demo_emails, shows on top of the admin panel until it is marked as done,
-- and our mailbox gets an email right away, the same way as "Send feedback" (migration 0071).

alter table public.demo_emails add column if not exists phone text;
alter table public.demo_emails add column if not exists phone_at timestamptz;    -- when he asked for the call
alter table public.demo_emails add column if not exists called_at timestamptz;   -- the administrator called him

create or replace function public.demo_call_me(p_email text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(coalesce(p_email, ''))); d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_phone text; v_net text; v_who text[]; v_old demo_emails; v_id uuid; v_url text; v_secret text;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Only for the demo'; end if;
  if v like '%.example' then return; end if;   -- our own test scripts
  if not demo_email_ok(v) then raise exception 'Enter a valid email.' using errcode = '22023'; end if;
  if char_length(d) = 11 and left(d, 1) = '1' then d := substr(d, 2); end if;
  if d !~ '^[2-9][0-9]{2}[2-9][0-9]{6}$' then raise exception 'Enter a US phone number with the area code.' using errcode = '22023'; end if;
  v_phone := format('(%s) %s-%s', left(d, 3), substr(d, 4, 3), substr(d, 7));

  select * into v_old from demo_emails where email = v;
  if v_old.phone = v_phone and v_old.phone_at > now() - interval '1 day' then return; end if;   -- the same request again

  v_net := nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');
  v_who := array_remove(array['user ' || auth.uid(), 'net ' || v_net], null);
  if exists (select 1 from demo_ai_used where who = any(v_who) and day = current_date and kind = 'call' and used >= case when who like 'user %' then 3 else 10 end) then
    raise exception 'We already have your request. You can also write to contact@volttracking.app.';
  end if;
  insert into demo_ai_used (who, kind, used) select x, 'call', 1 from unnest(v_who) x
    on conflict (who, day, kind) do update set used = demo_ai_used.used + 1;

  insert into demo_emails as e (email, role, phone, phone_at) values (v, 'none', v_phone, now())
    on conflict (email) do update set phone = excluded.phone, phone_at = excluded.phone_at, called_at = null, last_at = now();

  insert into feedback (user_id, company, name, role, email, page, category, message)
    values (auth.uid(), v_phone, v, 'visitor', v, 'Live demo', 'Call request', 'Somebody in the live demo wants a call: ' || v_phone) returning id into v_id;
  if (select count(*) from feedback where created_at > now() - interval '1 day') <= 50 then
    begin
      select value into v_url from private.app_config where key = 'notify_url';
      select value into v_secret from private.app_config where key = 'notify_secret';
      perform net.http_post(url := v_url, body := jsonb_build_object('action', 'feedback', 'id', v_id, 'secret', v_secret),
        headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000);
    exception when others then raise warning 'call request % not emailed: %', v_id, sqlerrm;
    end;
  end if;
end $$;

create or replace function public.admin_demo_emails() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'email', d.email, 'role', d.role, 'visits', d.visits, 'first_at', d.first_at, 'last_at', d.last_at, 'opted_out', d.opted_out_at is not null,
      'phone', d.phone, 'phone_at', d.phone_at, 'called', d.called_at is not null,
      'stage', case
        when exists (select 1 from client_accounts a join client_payments p on p.account_id = a.id where not a.sample and lower(a.email) = d.email) then 'paid'
        when exists (select 1 from client_accounts a where not a.sample and lower(a.email) = d.email) or exists (select 1 from site_leads l where lower(l.email) = d.email) then 'trial'
        else 'demo' end) order by d.last_at desc), '[]') from demo_emails d);
end $$;

create or replace function public.admin_demo_email_called(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if not admin_real() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update demo_emails set called_at = case when p_done then now() end where id = p_id;
end $$;

revoke all on function public.demo_call_me(text, text), public.admin_demo_emails(), public.admin_demo_email_called(uuid, boolean) from public, anon, authenticated;
grant execute on function public.demo_call_me(text, text), public.admin_demo_emails(), public.admin_demo_email_called(uuid, boolean) to authenticated;
