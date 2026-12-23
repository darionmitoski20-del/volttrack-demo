-- Early access sign-ups from the VoltTrack website (volttrack-site). Written only by the early-access edge function.
create table if not exists public.site_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  company text,
  phone text,
  crew text,
  plan text,
  source text,
  ip text,
  emailed boolean not null default false
);
create index if not exists site_leads_email_idx on public.site_leads (lower(email), created_at desc);
create index if not exists site_leads_ip_idx on public.site_leads (ip, created_at desc);
alter table public.site_leads enable row level security;
revoke all on public.site_leads from anon, authenticated;
