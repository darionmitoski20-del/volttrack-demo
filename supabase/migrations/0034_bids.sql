-- ============================================================================
-- VoltTrack — 0034 Bids (tender management), owner only
--
-- A bid is a job site with status 'bid' plus one row in public.bids. Using a
-- job site lets Plan Reader, AI report and revisions work on a bid unchanged.
-- Employees never see job sites with status 'bid'. When the bid is won the
-- job site becomes 'planned' and everything (plans, counts) is already there.
-- ============================================================================

alter table public.job_sites drop constraint if exists job_sites_status_check;
alter table public.job_sites add constraint job_sites_status_check
  check (status in ('bid', 'planned', 'active', 'paused', 'completed', 'archived'));

drop policy if exists jobsites_select on public.job_sites;
create policy jobsites_select on public.job_sites for select
  using (is_company_owner(company_id) or (is_company_member(company_id) and status <> 'bid'));

create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_site_id uuid not null unique references public.job_sites(id) on delete cascade,
  gc_name text,
  gc_contact text,
  scope text,
  due_at timestamptz,
  walkthrough_at timestamptz,
  status text not null default 'invited'
    check (status in ('invited', 'estimating', 'submitted', 'won', 'lost')),
  amount numeric(12, 2) check (amount is null or amount >= 0),
  notes text,
  source text not null default 'manual' check (source in ('manual', 'email')),
  submitted_at timestamptz,
  decided_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_bids_company on public.bids(company_id, status, due_at);
create trigger trg_bids_updated before update on public.bids
  for each row execute function public.set_updated_at();

alter table public.bids enable row level security;
drop policy if exists bids_owner_all on public.bids;
create policy bids_owner_all on public.bids for all
  using (is_company_owner(company_id)) with check (is_company_owner(company_id));
