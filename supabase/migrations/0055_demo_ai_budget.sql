-- Demo only: every visitor can spend at most 1 US dollar of Ask Volt (an estimate from the tokens used).
create table if not exists public.demo_ai_spend (
  user_id uuid primary key,
  usd numeric not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.demo_ai_spend enable row level security;
revoke all on public.demo_ai_spend from anon, authenticated;

create or replace function public.demo_ai_spent(p_user uuid) returns numeric
language sql security definer set search_path = public as $$
  select coalesce((select usd from public.demo_ai_spend where user_id = p_user), 0)
$$;
create or replace function public.demo_ai_add(p_user uuid, p_usd numeric) returns numeric
language sql security definer set search_path = public as $$
  insert into public.demo_ai_spend (user_id, usd) values (p_user, greatest(p_usd, 0))
  on conflict (user_id) do update set usd = demo_ai_spend.usd + greatest(p_usd, 0), updated_at = now()
  returning usd
$$;
revoke all on function public.demo_ai_spent(uuid), public.demo_ai_add(uuid, numeric) from public, anon, authenticated;
grant execute on function public.demo_ai_spent(uuid), public.demo_ai_add(uuid, numeric) to service_role;
