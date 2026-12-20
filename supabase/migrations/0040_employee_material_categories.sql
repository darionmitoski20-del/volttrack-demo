-- ============================================================================
-- VoltTrack — 0040 employees can add a material category
--
-- Add Material lets anyone type a new category, but only the owner could
-- create one, so employees got "Could not create category". Employees may now
-- add (not rename or delete) categories of their own company.
-- ============================================================================

drop policy if exists "members can add categories" on public.material_categories;
create policy "members can add categories"
  on public.material_categories for insert
  with check (company_id in (select public.auth_company_ids()));
