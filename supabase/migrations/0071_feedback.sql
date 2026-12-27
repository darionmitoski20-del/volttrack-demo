-- ============================================================================
-- "Send feedback" from the profile menu. Saved here, shown in the admin panel's messages, and emailed to our mailbox
-- by the edge function "notify". Stays when a company is deleted and when the demo is reset.
-- ============================================================================
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  company text, name text, role text, email text, page text,
  category text not null,
  message text not null check (char_length(message) between 1 and 5000),
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists feedback_recent on public.feedback (created_at desc);
alter table public.feedback enable row level security;  -- no policy: written by the function below, read by the administrator
revoke all on public.feedback from anon, authenticated;

create or replace function public.send_feedback(p_category text, p_message text, p_email text default null, p_page text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m record; a client_accounts; v_msg text := trim(coalesce(p_message, '')); v_mail text := lower(nullif(trim(p_email), '')); v_id uuid; v_url text; v_secret text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if v_msg = '' then raise exception 'Please write a message.'; end if;
  if char_length(v_msg) > 5000 then raise exception 'The message is too long.'; end if;
  if p_category not in ('General feedback', 'Something is not working', 'Idea for a feature', 'Question') then raise exception 'Please choose a category.'; end if;
  if v_mail is not null and (v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_mail) > 200) then raise exception 'Please enter a valid email.'; end if;
  if (select count(*) from feedback where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Thanks! You sent a few messages already. Please try again in an hour.';
  end if;

  select cm.company_id, cm.role, c.name as company, p.full_name into m
    from company_members cm join companies c on c.id = cm.company_id join profiles p on p.id = cm.user_id
    where cm.user_id = auth.uid() and cm.status = 'active' order by cm.created_at limit 1;
  if not found then raise exception 'not a member of a company'; end if;
  select * into a from client_accounts where company_id = m.company_id;
  if v_mail is null and m.role = 'owner' then v_mail := a.email; end if;

  insert into feedback (user_id, company_id, company, name, role, email, page, category, message)
  values (auth.uid(), m.company_id, m.company, m.full_name, m.role, v_mail, left(p_page, 200), p_category, v_msg) returning id into v_id;
  perform client_event(a.id, 'admin', 'feedback', '', p_category || ' from ' || coalesce(nullif(m.full_name, ''), 'somebody') || ', ' || m.company, left(v_msg, 600));

  -- The mailbox gets at most 50 a day; the rest is still saved.
  if (select count(*) from feedback where created_at > now() - interval '1 day') <= 50 then
    begin
      select value into v_url from private.app_config where key = 'notify_url';
      select value into v_secret from private.app_config where key = 'notify_secret';
      perform net.http_post(url := v_url, body := jsonb_build_object('action', 'feedback', 'id', v_id, 'secret', v_secret),
        headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000);
    exception when others then raise warning 'feedback % not emailed: %', v_id, sqlerrm;
    end;
  end if;
end $$;
revoke all on function public.send_feedback(text, text, text, text) from public, anon;
grant execute on function public.send_feedback(text, text, text, text) to authenticated;
