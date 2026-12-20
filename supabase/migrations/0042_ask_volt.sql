-- ============================================================================
-- VoltTrack — 0042 Ask Volt (AI assistant for owner and employees)
--
-- Chats are private: every user sees only their own chats and messages
-- (the owner cannot read employees' chats). The edge function (service role)
-- writes the answers, counts the daily questions / photos and keeps a short
-- memory of each user's earlier chats.
--
-- Photos sent to Ask Volt go to the private bucket 'ask-volt': {user_id}/...
-- ============================================================================

create table if not exists public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_ai_chats_user on public.ai_chats(user_id, company_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '',
  image_path text,
  voice boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_messages_chat on public.ai_messages(chat_id, created_at);

-- questions and photos per user per day (written only by the edge function)
create table if not exists public.ai_usage_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  day date not null,
  questions int not null default 0,
  photos int not null default 0,
  primary key (user_id, company_id, day)
);

-- short summary of the user's earlier chats (written only by the edge function)
create table if not exists public.ai_memory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  summary text not null default '',
  pending int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, company_id)
);

alter table public.ai_chats enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage_daily enable row level security;
alter table public.ai_memory enable row level security;

drop policy if exists ai_chats_own on public.ai_chats;
create policy ai_chats_own on public.ai_chats for select using (user_id = auth.uid());
drop policy if exists ai_chats_own_update on public.ai_chats;
create policy ai_chats_own_update on public.ai_chats for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ai_chats_own_delete on public.ai_chats;
create policy ai_chats_own_delete on public.ai_chats for delete using (user_id = auth.uid());
grant select, update, delete on public.ai_chats to authenticated;

drop policy if exists ai_messages_own on public.ai_messages;
create policy ai_messages_own on public.ai_messages for select using (user_id = auth.uid());
grant select on public.ai_messages to authenticated;

drop policy if exists ai_usage_own on public.ai_usage_daily;
create policy ai_usage_own on public.ai_usage_daily for select using (user_id = auth.uid());
grant select on public.ai_usage_daily to authenticated;

drop policy if exists ai_memory_own on public.ai_memory;
create policy ai_memory_own on public.ai_memory for select using (user_id = auth.uid());
drop policy if exists ai_memory_own_delete on public.ai_memory;
create policy ai_memory_own_delete on public.ai_memory for delete using (user_id = auth.uid());
grant select, delete on public.ai_memory to authenticated;

-- atomic +1 on today's counters; returns the new numbers
create or replace function public.ai_bump_usage(p_user uuid, p_company uuid, p_day date, p_photo boolean)
returns table (questions int, photos int) language sql security definer set search_path = public as $$
  insert into public.ai_usage_daily as u (user_id, company_id, day, questions, photos)
  values (p_user, p_company, p_day, 1, case when p_photo then 1 else 0 end)
  on conflict (user_id, company_id, day) do update
    set questions = u.questions + 1, photos = u.photos + case when p_photo then 1 else 0 end
  returning u.questions, u.photos;
$$;
revoke all on function public.ai_bump_usage(uuid, uuid, date, boolean) from public, anon, authenticated;

-- storage for photos: {user_id}/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('ask-volt', 'ask-volt', false, 10485760)
on conflict (id) do nothing;

drop policy if exists "ask volt own read" on storage.objects;
create policy "ask volt own read" on storage.objects for select to authenticated
  using (bucket_id = 'ask-volt' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ask volt own upload" on storage.objects;
create policy "ask volt own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'ask-volt' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ask volt own delete" on storage.objects;
create policy "ask volt own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'ask-volt' and (storage.foldername(name))[1] = auth.uid()::text);
