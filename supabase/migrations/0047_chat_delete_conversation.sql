-- ============================================================================
-- VoltTrack — 0047 delete a whole chat conversation
-- DM: either person can delete it. Group: whoever created it, or the owner.
-- Deleting the channel removes its members, messages and reactions (cascade).
-- ============================================================================

create or replace function public.delete_chat_channel(p_channel_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ch public.chat_channels;
begin
  select * into v_ch from public.chat_channels where id = p_channel_id;
  if not found then raise exception 'conversation not found'; end if;

  if not exists (select 1 from public.chat_channel_members
                 where channel_id = p_channel_id and user_id = auth.uid())
     and not public.is_company_owner(v_ch.company_id) then
    raise exception 'not authorized';
  end if;

  if v_ch.type = 'group'
     and v_ch.created_by is distinct from auth.uid()
     and not public.is_company_owner(v_ch.company_id) then
    raise exception 'Only the person who made this group or the owner can delete it';
  end if;

  delete from public.chat_channels where id = p_channel_id;
end;
$$;

revoke all on function public.delete_chat_channel(uuid) from public, anon;
grant execute on function public.delete_chat_channel(uuid) to authenticated;
