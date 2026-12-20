-- ============================================================================
-- VoltTrack — 0036 Punch lists
--
-- The owner gets a punch list by email (from the GC, architect or inspector),
-- uploads it to the job site and marks each item on the plan in Plan Reader.
-- Punch items are plan_issues with punch_list_id set, so the crew sees them
-- on the plan, taps Fixed, and the owner sees the progress per list.
-- The uploaded email / PDF lives in the private 'plans' bucket under
-- <company_id>/<job_site_id>/punch/ (company can read, owner can write).
-- ============================================================================

create table if not exists public.punch_lists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_site_id uuid not null references public.job_sites(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  from_name text,
  received_on date,
  due_on date,
  notes text,
  file_path text,
  file_name text,
  file_type text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_punch_lists_site on public.punch_lists(job_site_id, created_at);

alter table public.punch_lists enable row level security;
drop policy if exists punch_lists_select on public.punch_lists;
create policy punch_lists_select on public.punch_lists for select
  using (company_id in (select public.auth_company_ids()));
drop policy if exists punch_lists_owner_all on public.punch_lists;
create policy punch_lists_owner_insert on public.punch_lists for insert
  with check (public.is_company_owner(company_id));
create policy punch_lists_owner_update on public.punch_lists for update
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
create policy punch_lists_owner_delete on public.punch_lists for delete
  using (public.is_company_owner(company_id));
grant select, insert, update, delete on public.punch_lists to authenticated;

alter table public.plan_issues
  add column if not exists punch_list_id uuid references public.punch_lists(id) on delete cascade;
create index if not exists idx_plan_issues_punch on public.plan_issues(punch_list_id);
