-- VoltTrack DEMO — 0050 chat: links to profiles the app asks for by name, and a
-- membership rule that does not look itself up (that is an endless loop in RLS).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'chat_channel_members_user_id_profiles_fkey') then
    alter table public.chat_channel_members add constraint chat_channel_members_user_id_profiles_fkey
      foreign key (user_id) references public.profiles(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chat_messages_sender_id_profiles_fkey') then
    alter table public.chat_messages add constraint chat_messages_sender_id_profiles_fkey
      foreign key (sender_id) references public.profiles(id) on delete cascade;
  end if;
end $$;

drop policy if exists "Members can view their memberships" on public.chat_channel_members;
create policy "Members can view their memberships" on public.chat_channel_members for select
  using (public.is_chat_member(channel_id));
drop policy if exists "Members can view their channels" on public.chat_channels;
create policy "Members can view their channels" on public.chat_channels for select
  using (public.is_chat_member(id));

notify pgrst, 'reload schema';
