-- Supabase refuses a DELETE without WHERE, so a right password ended in an error.
-- The delete is gone: wrong attempts stay on record and simply stop counting after 15 minutes.
-- true = in. A wrong answer is slow, and in the real version 10 wrong answers close the door for 15 minutes.
create or replace function public.admin_login(p_user text, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v_login jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not clients_demo() and (select count(*) from private.admin_attempts where at > now() - interval '15 minutes') >= 10 then
    raise exception 'Too many wrong passwords. Try again in 15 minutes.';
  end if;
  select value::jsonb into v_login from private.app_config where key = 'admin_login';
  if v_login is not null and lower(trim(p_user)) = v_login ->> 'user' and crypt(coalesce(p_password, ''), v_login ->> 'hash') = v_login ->> 'hash' then
    delete from private.admin_sessions where expires_at < now();
    insert into private.admin_sessions (user_id) values (auth.uid()) on conflict (user_id) do update set expires_at = excluded.expires_at;
    return true;
  end if;
  insert into private.admin_attempts default values;
  perform pg_sleep(0.5);
  return false;
end $$;
