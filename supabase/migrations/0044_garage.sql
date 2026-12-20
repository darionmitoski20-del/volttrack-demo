-- ============================================================================
-- VoltTrack — 0044 Garage (what the owner keeps in the shop / garage)
--
-- The owner adds materials (with AI from a photo, or by hand), every member
-- sees them with photos and search, and an employee can "take" some for a job
-- site: the count goes down and the move is logged for the owner.
--
-- Photos: private bucket 'garage', path {company_id}/{file}. Members read,
-- the owner uploads and deletes.
-- ============================================================================

create table if not exists public.garage_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  unit text not null default 'each',            -- "250 ft roll", "10 ft stick", "box of 25"
  category text not null default 'Other',
  qty numeric(10,2) not null default 0 check (qty >= 0),
  min_qty numeric(10,2) not null default 0,      -- "running low" under this
  location text,                                 -- "Shelf B", "Pipe rack"
  photo_path text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_garage_items_company on public.garage_items(company_id, name);

drop trigger if exists trg_garage_items_updated on public.garage_items;
create trigger trg_garage_items_updated before update on public.garage_items
  for each row execute function public.set_updated_at();

create table if not exists public.garage_moves (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.garage_items(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  change numeric(10,2) not null,                 -- negative = taken out
  kind text not null check (kind in ('take', 'add', 'adjust')),
  job_site_id uuid references public.job_sites(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_garage_moves_item on public.garage_moves(item_id, created_at desc);
create index if not exists idx_garage_moves_company on public.garage_moves(company_id, created_at desc);

alter table public.garage_items enable row level security;
alter table public.garage_moves enable row level security;

drop policy if exists garage_items_select on public.garage_items;
create policy garage_items_select on public.garage_items for select
  using (company_id in (select public.auth_company_ids()));
drop policy if exists garage_items_owner on public.garage_items;
create policy garage_items_owner on public.garage_items for all
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
grant select, insert, update, delete on public.garage_items to authenticated;

drop policy if exists garage_moves_select on public.garage_moves;
create policy garage_moves_select on public.garage_moves for select
  using (public.is_company_owner(company_id) or user_id = auth.uid());
drop policy if exists garage_moves_owner on public.garage_moves;
create policy garage_moves_owner on public.garage_moves for insert
  with check (public.is_company_owner(company_id));
grant select, insert on public.garage_moves to authenticated;

-- An employee (or the owner) takes some out for a job site. Atomic: never below 0.
create or replace function public.garage_take(p_item uuid, p_qty numeric, p_job_site uuid default null, p_note text default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare it record;
begin
  if p_qty is null or p_qty <= 0 then raise exception 'Enter how many you take'; end if;
  select * into it from public.garage_items where id = p_item for update;
  if not found or it.company_id not in (select public.auth_company_ids()) then raise exception 'Item not found'; end if;
  if it.qty < p_qty then raise exception 'Only % left', it.qty; end if;
  update public.garage_items set qty = qty - p_qty where id = p_item;
  insert into public.garage_moves (item_id, company_id, user_id, change, kind, job_site_id, note)
  values (p_item, it.company_id, auth.uid(), -p_qty, 'take', p_job_site, p_note);
  return it.qty - p_qty;
end $$;
revoke all on function public.garage_take(uuid, numeric, uuid, text) from public, anon;
grant execute on function public.garage_take(uuid, numeric, uuid, text) to authenticated;

-- storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('garage', 'garage', false, 10485760)
on conflict (id) do nothing;

drop policy if exists "garage read" on storage.objects;
create policy "garage read" on storage.objects for select to authenticated
  using (bucket_id = 'garage' and ((storage.foldername(name))[1])::uuid in (select public.auth_company_ids()));
drop policy if exists "garage upload" on storage.objects;
create policy "garage upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'garage' and public.is_company_owner(((storage.foldername(name))[1])::uuid));
drop policy if exists "garage delete" on storage.objects;
create policy "garage delete" on storage.objects for delete to authenticated
  using (bucket_id = 'garage' and public.is_company_owner(((storage.foldername(name))[1])::uuid));
