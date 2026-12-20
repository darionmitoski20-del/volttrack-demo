-- ============================================================================
-- VoltTrack — 0039 owner can edit and delete any material of the company
--
-- Until now only the person who added a material could delete it, so the
-- owner's Delete did nothing on items an employee (or another session) added.
-- ============================================================================

drop policy if exists "owner can delete company materials" on public.materials;
create policy "owner can delete company materials"
  on public.materials for delete
  using (public.is_company_owner(company_id));

drop policy if exists "owner can update company materials" on public.materials;
create policy "owner can update company materials"
  on public.materials for update
  using (public.is_company_owner(company_id))
  with check (public.is_company_owner(company_id));
