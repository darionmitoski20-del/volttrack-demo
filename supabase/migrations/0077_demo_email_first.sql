-- The demo asks for the email alone, and shows Owner / Employee after it. The email is saved on that first step,
-- so it is there even when the visitor goes no further: role is 'none' until he picks a side.
-- Two calls for one visit now, so the daily limits are doubled.

create or replace function public.demo_email(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(coalesce(p_email, ''))); v_net text; v_who text[];
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'Only for the demo'; end if;
  if v like '%.example' then return; end if;   -- our own test scripts
  if not demo_email_ok(v) then raise exception 'Enter a valid email.' using errcode = '22023'; end if;
  v_net := nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');

  -- A script must not fill the list: 12 a day for one visitor, 80 a day for one network. Over that nothing is saved and the demo still opens.
  v_who := array_remove(array['user ' || auth.uid(), 'net ' || v_net], null);
  if exists (select 1 from demo_ai_used where who = any(v_who) and day = current_date and kind = 'email' and used >= case when who like 'user %' then 12 else 80 end) then return; end if;
  insert into demo_ai_used (who, kind, used) select x, 'email', 1 from unnest(v_who) x
    on conflict (who, day, kind) do update set used = demo_ai_used.used + 1;

  insert into demo_emails as d (email, role) values (v, case when p_role in ('owner', 'employee') then p_role else 'none' end)
    on conflict (email) do update set role = case when excluded.role = 'none' then d.role else excluded.role end, last_at = now(),
      visits = d.visits + case when d.last_at < now() - interval '30 minutes' then 1 else 0 end;
end $$;
