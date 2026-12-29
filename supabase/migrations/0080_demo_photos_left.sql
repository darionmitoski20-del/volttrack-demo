-- For the "Try the AI" card in Storage: how many photo readings this demo visitor still has (demo_ai_use counts them).
create or replace function public.demo_photos_left() returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 2 - coalesce((select sum(used) from demo_ai_used where who = 'user ' || auth.uid() and kind = 'scan'), 0))::int $$;
revoke all on function public.demo_photos_left() from public, anon;
grant execute on function public.demo_photos_left() to authenticated;
