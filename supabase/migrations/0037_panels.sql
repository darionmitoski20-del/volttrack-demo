-- ============================================================================
-- VoltTrack — 0037 Panels and circuits
--
-- Every job site can have panels (LP-2A 208Y/120V 42 spaces, HP-1 480Y/277V…).
-- Each breaker says what it feeds, the room, amps, poles, type, brand and model.
-- Anyone on the company can write them (the crew labels as they go); only the
-- owner deletes a whole panel. panel_links ties a plan device (Plan Reader item
-- uid) to the breaker that feeds it: one device, one breaker.
-- ============================================================================

create table if not exists public.panels (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  system text not null default '208Y/120V 3Ø 4W',
  spaces int not null default 42 check (spaces between 2 and 120 and spaces % 2 = 0),
  main text,
  brand text,
  location text,
  source text not null default 'manual' check (source in ('manual', 'plan')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_panels_site on public.panels(job_site_id, name);

create table if not exists public.panel_breakers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  panel_id uuid not null references public.panels(id) on delete cascade,
  n int not null check (n >= 1),
  poles int not null default 1 check (poles between 1 and 3),
  amps int not null default 20 check (amps between 1 and 4000),
  type text not null default 'Standard',
  description text,
  room text,
  brand text,
  model text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (panel_id, n)
);

create table if not exists public.panel_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  breaker_id uuid not null references public.panel_breakers(id) on delete cascade,
  item_uid text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (job_site_id, item_uid)
);
create index if not exists idx_panel_links_breaker on public.panel_links(breaker_id);

alter table public.panels enable row level security;
alter table public.panel_breakers enable row level security;
alter table public.panel_links enable row level security;

create policy panels_select on public.panels for select using (company_id in (select public.auth_company_ids()));
create policy panels_insert on public.panels for insert with check (company_id in (select public.auth_company_ids()));
create policy panels_update on public.panels for update using (company_id in (select public.auth_company_ids())) with check (company_id in (select public.auth_company_ids()));
create policy panels_delete on public.panels for delete using (public.is_company_owner(company_id));

create policy panel_breakers_all on public.panel_breakers for all
  using (company_id in (select public.auth_company_ids())) with check (company_id in (select public.auth_company_ids()));
create policy panel_links_all on public.panel_links for all
  using (company_id in (select public.auth_company_ids())) with check (company_id in (select public.auth_company_ids()));

grant select, insert, update, delete on public.panels, public.panel_breakers, public.panel_links to authenticated;
