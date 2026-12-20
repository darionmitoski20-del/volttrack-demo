-- ============================================================================
-- VoltTrack — 0041 Vehicles
--
-- The owner keeps the company's vans: registration / insurance / inspection
-- dates, service history (with odometer), fuel and other costs, document
-- photos (owner only) and problems reported by the van's driver.
--
-- Who sees what:
--   owner  : everything of the company
--   driver : only the van assigned to them (vehicles.driver_id); can add
--            service, fuel and report problems; never sees document photos
--            and never sees the insurance / loan amounts.
--
-- Files go to the private bucket 'vehicle-files':
--   docs/{vehicle_id}/...   registration, insurance, inspection photos (owner only)
--   files/{vehicle_id}/...  service + fuel receipts, odometer and problem photos
--                           (owner and the van's driver)
--
-- Reminders: a daily job writes a notification (the push trigger sends it)
-- to the owners and the driver 30 and 7 days before each date, and when the
-- oil change by date is 30 / 7 days away. A reported problem notifies the owners.
-- ============================================================================

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,                       -- "Van 1"
  make_model text,                          -- "Ford Transit 250"
  year int,
  plate text,
  vin text,
  driver_id uuid references public.profiles(id) on delete set null,
  reg_expires date,
  ins_expires date,
  insp_expires date,
  oil_interval_mi int not null default 5000,
  oil_interval_months int not null default 6,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_vehicles_company on public.vehicles(company_id);
create index if not exists idx_vehicles_driver on public.vehicles(driver_id);

drop trigger if exists trg_vehicles_updated on public.vehicles;
create trigger trg_vehicles_updated before update on public.vehicles
  for each row execute function public.set_updated_at();

-- is the current user the driver of this vehicle?
create or replace function public.is_vehicle_driver(v uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vehicles where id = v and driver_id = auth.uid());
$$;

-- can the current user see / add to this vehicle (owner of its company, or its driver)?
create or replace function public.can_use_vehicle(v uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.vehicles x
    where x.id = v and (x.driver_id = auth.uid() or public.is_company_owner(x.company_id))
  );
$$;

alter table public.vehicles enable row level security;
drop policy if exists vehicles_select on public.vehicles;
create policy vehicles_select on public.vehicles for select
  using (public.is_company_owner(company_id) or driver_id = auth.uid());
drop policy if exists vehicles_insert on public.vehicles;
create policy vehicles_insert on public.vehicles for insert
  with check (public.is_company_owner(company_id));
drop policy if exists vehicles_update on public.vehicles;
create policy vehicles_update on public.vehicles for update
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
drop policy if exists vehicles_delete on public.vehicles;
create policy vehicles_delete on public.vehicles for delete
  using (public.is_company_owner(company_id));
grant select, insert, update, delete on public.vehicles to authenticated;

-- ---------------------------------------------------------------- service history
create table if not exists public.vehicle_services (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  service_date date not null default current_date,
  work text not null,
  is_oil_change boolean not null default false,
  odometer int,
  shop text,
  cost numeric(10,2),
  receipt_path text,
  odometer_path text,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_vehicle_services_vehicle on public.vehicle_services(vehicle_id, service_date desc);

alter table public.vehicle_services enable row level security;
drop policy if exists vehicle_services_select on public.vehicle_services;
create policy vehicle_services_select on public.vehicle_services for select
  using (public.can_use_vehicle(vehicle_id));
drop policy if exists vehicle_services_insert on public.vehicle_services;
create policy vehicle_services_insert on public.vehicle_services for insert
  with check (public.can_use_vehicle(vehicle_id) and company_id in (select public.auth_company_ids()));
drop policy if exists vehicle_services_update on public.vehicle_services;
create policy vehicle_services_update on public.vehicle_services for update
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
drop policy if exists vehicle_services_delete on public.vehicle_services;
create policy vehicle_services_delete on public.vehicle_services for delete
  using (public.is_company_owner(company_id));
grant select, insert, update, delete on public.vehicle_services to authenticated;

-- ---------------------------------------------------------------- costs (fuel, insurance, loan payment, other)
create table if not exists public.vehicle_expenses (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('fuel', 'insurance', 'loan', 'other')),
  expense_date date not null default current_date,
  amount numeric(10,2) not null,
  gallons numeric(8,3),
  vendor text,
  receipt_path text,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_vehicle_expenses_vehicle on public.vehicle_expenses(vehicle_id, expense_date desc);

alter table public.vehicle_expenses enable row level security;
-- the driver sees only fuel; insurance and loan amounts are the owner's business
drop policy if exists vehicle_expenses_select on public.vehicle_expenses;
create policy vehicle_expenses_select on public.vehicle_expenses for select
  using (public.is_company_owner(company_id) or (kind = 'fuel' and public.is_vehicle_driver(vehicle_id)));
drop policy if exists vehicle_expenses_insert on public.vehicle_expenses;
create policy vehicle_expenses_insert on public.vehicle_expenses for insert
  with check (
    company_id in (select public.auth_company_ids())
    and (public.is_company_owner(company_id) or (kind = 'fuel' and public.is_vehicle_driver(vehicle_id)))
  );
drop policy if exists vehicle_expenses_update on public.vehicle_expenses;
create policy vehicle_expenses_update on public.vehicle_expenses for update
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
drop policy if exists vehicle_expenses_delete on public.vehicle_expenses;
create policy vehicle_expenses_delete on public.vehicle_expenses for delete
  using (public.is_company_owner(company_id));
grant select, insert, update, delete on public.vehicle_expenses to authenticated;

-- ---------------------------------------------------------------- document photos (owner only)
create table if not exists public.vehicle_docs (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('registration', 'insurance', 'inspection', 'other')),
  file_path text not null,
  expires date,
  created_at timestamptz not null default now()
);
create index if not exists idx_vehicle_docs_vehicle on public.vehicle_docs(vehicle_id, created_at desc);

alter table public.vehicle_docs enable row level security;
drop policy if exists vehicle_docs_owner on public.vehicle_docs;
create policy vehicle_docs_owner on public.vehicle_docs for all
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
grant select, insert, update, delete on public.vehicle_docs to authenticated;

-- ---------------------------------------------------------------- problems reported by the driver
create table if not exists public.vehicle_issues (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  note text not null,
  photo_path text,
  status text not null default 'open' check (status in ('open', 'fixed')),
  reported_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  fixed_at timestamptz
);
create index if not exists idx_vehicle_issues_vehicle on public.vehicle_issues(vehicle_id, status);

alter table public.vehicle_issues enable row level security;
drop policy if exists vehicle_issues_select on public.vehicle_issues;
create policy vehicle_issues_select on public.vehicle_issues for select
  using (public.can_use_vehicle(vehicle_id));
drop policy if exists vehicle_issues_insert on public.vehicle_issues;
create policy vehicle_issues_insert on public.vehicle_issues for insert
  with check (public.can_use_vehicle(vehicle_id) and company_id in (select public.auth_company_ids()));
drop policy if exists vehicle_issues_update on public.vehicle_issues;
create policy vehicle_issues_update on public.vehicle_issues for update
  using (public.is_company_owner(company_id)) with check (public.is_company_owner(company_id));
drop policy if exists vehicle_issues_delete on public.vehicle_issues;
create policy vehicle_issues_delete on public.vehicle_issues for delete
  using (public.is_company_owner(company_id));
grant select, insert, update, delete on public.vehicle_issues to authenticated;

-- a new problem notifies every owner of the company (push goes out by the notifications trigger)
create or replace function public.notify_vehicle_issue()
returns trigger language plpgsql security definer set search_path = public as $$
declare v record; who text;
begin
  select name, plate into v from public.vehicles where id = new.vehicle_id;
  select full_name into who from public.profiles where id = new.reported_by;
  insert into public.notifications (company_id, user_id, type, title, message)
  select new.company_id, m.user_id, 'vehicle_issue',
         'Problem reported: ' || coalesce(v.name, 'vehicle'),
         coalesce(who || ': ', '') || left(new.note, 200)
  from public.company_members m
  where m.company_id = new.company_id and m.role = 'owner' and m.status = 'active'
    and m.user_id is distinct from new.reported_by;
  return new;
end $$;
drop trigger if exists trg_vehicle_issue_notify on public.vehicle_issues;
create trigger trg_vehicle_issue_notify after insert on public.vehicle_issues
  for each row execute function public.notify_vehicle_issue();

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('vehicle-files', 'vehicle-files', false, 10485760)
on conflict (id) do nothing;

-- docs/{vehicle_id}/... : owner only.  files/{vehicle_id}/... : owner or the van's driver.
drop policy if exists "vehicle files read" on storage.objects;
create policy "vehicle files read" on storage.objects for select to authenticated
  using (
    bucket_id = 'vehicle-files' and exists (
      select 1 from public.vehicles x
      where x.id::text = (storage.foldername(name))[2]
        and (public.is_company_owner(x.company_id)
             or ((storage.foldername(name))[1] = 'files' and x.driver_id = auth.uid()))
    )
  );
drop policy if exists "vehicle files upload" on storage.objects;
create policy "vehicle files upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'vehicle-files' and exists (
      select 1 from public.vehicles x
      where x.id::text = (storage.foldername(name))[2]
        and (public.is_company_owner(x.company_id)
             or ((storage.foldername(name))[1] = 'files' and x.driver_id = auth.uid()))
    )
  );
drop policy if exists "vehicle files delete" on storage.objects;
create policy "vehicle files delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'vehicle-files' and exists (
      select 1 from public.vehicles x
      where x.id::text = (storage.foldername(name))[2] and public.is_company_owner(x.company_id)
    )
  );

-- ---------------------------------------------------------------- daily reminders (30 and 7 days before)
create or replace function public.vehicle_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; due date; d int; label text;
begin
  for r in
    select v.*, (
      select max(s.service_date) from public.vehicle_services s where s.vehicle_id = v.id and s.is_oil_change
    ) as last_oil
    from public.vehicles v
  loop
    for label, due in
      select * from (values
        ('Registration', r.reg_expires),
        ('Insurance', r.ins_expires),
        ('Inspection', r.insp_expires),
        ('Oil change', case when r.last_oil is null then null
                            else (r.last_oil + make_interval(months => r.oil_interval_months))::date end)
      ) t(l, dt)
    loop
      continue when due is null;
      d := due - current_date;
      continue when d not in (30, 7);
      insert into public.notifications (company_id, user_id, type, title, message)
      select r.company_id, u.uid, 'vehicle_due',
             r.name || ': ' || label || ' in ' || d || ' days',
             label || ' due ' || to_char(due, 'Mon DD, YYYY') || coalesce(' · ' || r.plate, '')
      from (
        select m.user_id as uid from public.company_members m
        where m.company_id = r.company_id and m.role = 'owner' and m.status = 'active'
        union
        select r.driver_id where r.driver_id is not null
      ) u;
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.vehicle_reminders() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('vehicle-reminders-daily') where exists (select 1 from cron.job where jobname = 'vehicle-reminders-daily');
    perform cron.schedule('vehicle-reminders-daily', '0 13 * * *', 'select public.vehicle_reminders()');
  end if;
end $$;
