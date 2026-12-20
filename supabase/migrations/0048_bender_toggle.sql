-- ============================================================================
-- VoltTrack — 0048 owner can turn the Pipe Bender feature on or off
--
-- Off hides Pipe Bender from the employee menu and the /me/bender page.
-- Nothing is deleted: turning it back on shows it again.
-- ============================================================================

alter table public.companies
  add column if not exists bender_enabled boolean not null default true;
